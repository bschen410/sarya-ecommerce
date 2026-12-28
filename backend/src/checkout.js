// 結帳金額計算（DPS-F-004、PLS-F-003、BR-005、BR-006、BR-009、BR-018）。
// 試算（POST /api/checkout/preview）與下單（POST /api/orders）都用 quote()，兩邊金額才會一致。
import { findIssue } from './cart.js'
import { HttpError } from './errors.js'
import { FINAL_PRICE } from './pricing.js'
import { MAX_INT, PRODUCT_COLUMNS, PRODUCT_FROM, toProduct } from './products.js'

export const SHIPPING_FEES = { home_delivery: 100, store_pickup: 60 } // SRS 未定義，團隊暫定
const TAX_RATE = 0.05

// 解析試算與下單共用的欄位，格式錯誤回 400。商品數量與價格一律讀資料庫，不接受前端傳入
export function parseCheckout(body = {}) {
  const { productids, ship_method, coin_used = 0, discount_code = '' } = body
  const isId = (id) => Number.isInteger(id) && id > 0 && id <= MAX_INT
  if (!Array.isArray(productids) || !productids.length || !productids.every(isId)) {
    throw new HttpError(400, '請選擇要結帳的商品')
  }
  if (!Object.hasOwn(SHIPPING_FEES, ship_method)) throw new HttpError(400, '請選擇配送方式')
  if (!Number.isInteger(coin_used) || coin_used < 0 || coin_used > MAX_INT) throw new HttpError(400, '沙幣必須是 0 以上的整數')
  if (typeof discount_code !== 'string' || discount_code.includes('\0')) throw new HttpError(400, '折扣碼格式錯誤')
  return { productids: [...new Set(productids)], ship_method, coin_used, discount_code: discount_code.trim().toUpperCase() }
}

// 純計算，不碰資料庫。金額先換成「分」以整數計算，避免浮點誤差；稅額與季節折扣四捨五入到元。
//   lines：[{ price, final_price, quantity }]；discounts：進行中的免運與季節折扣
export function calculate({ lines, discounts, ship_method, coin_used }) {
  const cents = (amount) => Math.round(Number(amount) * 100)
  const roundToDollar = (value) => Math.round(value / 100) * 100
  const sum = (field) => lines.reduce((total, line) => total + cents(line[field]) * line.quantity, 0)
  const reached = (amount) => (discount) => amount >= cents(discount.threshold ?? 0)

  const subtotal = sum('price') // 原價小計
  const itemsTotal = sum('final_price') // 特價後小計

  // 所有達到門檻的季節折扣依序連乘；門檻一律以特價後小計判斷
  const seasonal = discounts.filter((d) => d.type === 'seasonal').filter(reached(itemsTotal))
  let goods = itemsTotal // 折扣後商品金額
  for (const { rate } of seasonal) goods -= roundToDollar((goods * (100 - cents(rate))) / 100)

  // 滿額免運看折扣後商品金額（BR-009）；沙幣不影響免運與稅額
  const freeShipping = discounts.filter((d) => d.type === 'shipping').filter(reached(goods))
  const feeOf = (method) => (freeShipping.length ? 0 : cents(SHIPPING_FEES[method]))
  const tax = roundToDollar(goods * TAX_RATE)
  const total = goods - coin_used * 100 + feeOf(ship_method) + tax

  return {
    subtotal: subtotal / 100,
    items_total: itemsTotal / 100,
    seasonal_discount: (itemsTotal - goods) / 100,
    discount_amt: (subtotal - goods) / 100,
    goods_total: goods / 100,
    coin_used,
    shipping_fee: feeOf(ship_method) / 100,
    shipping_fees: Object.fromEntries(Object.keys(SHIPPING_FEES).map((method) => [method, feeOf(method) / 100])),
    tax: tax / 100,
    total: total / 100,
    applied: [...seasonal, ...freeShipping],
  }
}

// 讀取購物車中選取的商品與最新價格；有任何一項不能購買就回 409
async function findLines(db, customerId, productids) {
  const { rows } = await db.query(
    `SELECT ${PRODUCT_COLUMNS}, ${FINAL_PRICE} AS final_price, p.status, ci.quantity
     ${PRODUCT_FROM}
       JOIN cart_item ci ON ci.productid = p.productid
       JOIN cart c ON c.cart_id = ci.cart_id
      WHERE c.customer_id = $1 AND p.productid = ANY ($2::int[])
      ORDER BY ci.added_at, ci.productid`,
    [customerId, productids],
  )
  if (rows.length !== productids.length) throw new HttpError(409, '購物車內容已變更，請回購物車重新確認')
  for (const row of rows) {
    const issue = findIssue(row)
    if (issue) throw new HttpError(409, `「${row.name}」${issue === 'off_shelf' ? '已下架' : '庫存不足'}，請回購物車調整`)
  }
  return rows.map(({ status, ...row }) => ({
    ...toProduct(row),
    final_price: Number(row.final_price),
    gift_quantity: row.promo_method === 'bogo' ? row.quantity : 0, // 買 N 送 N
  }))
}

// 符合條件的折扣都會自動套用，折扣碼不會多折一次；沒有套用到就說明原因
async function checkCode(db, code, applied) {
  if (applied.some((d) => d.code.toUpperCase() === code)) return
  const { rows } = await db.query(
    `SELECT type, threshold, start_date > CURRENT_DATE AS upcoming, end_date < CURRENT_DATE AS expired
       FROM discount WHERE upper(code) = $1`,
    [code],
  )
  if (!rows.length) throw new HttpError(409, '折扣碼不存在')
  const { type, threshold, upcoming, expired } = rows[0]
  if (upcoming) throw new HttpError(409, '折扣碼的活動尚未開始')
  if (expired) throw new HttpError(409, '折扣碼已過期')
  if (type === 'special') throw new HttpError(409, '選取的商品不適用此折扣碼')
  throw new HttpError(409, `未達折扣門檻 NT$${Number(threshold).toLocaleString('en-US')}`)
}

// 計算會員選取商品的應付金額。db 可以是 pool（試算）或交易中的 client（下單）
export async function quote(db, customerId, { productids, ship_method, coin_used, discount_code }) {
  const lines = await findLines(db, customerId, productids)
  const { rows: discounts } = await db.query(
    `SELECT code, type, description, threshold, rate
       FROM discount
      WHERE type IN ('shipping', 'seasonal') AND CURRENT_DATE BETWEEN start_date AND end_date
      ORDER BY code`,
  )
  const { applied, ...amounts } = calculate({ lines, discounts, ship_method, coin_used })

  // 套用的所有折扣：商品特價、季節折扣、免運（寫入 order_discount）
  const specials = new Map(lines.filter((l) => l.promotion).map(({ promotion: p }) => [p.code, { ...p, type: 'special' }]))
  const allApplied = [...specials.values(), ...applied].map(({ code, type, description }) => ({ code, type, description }))
  if (discount_code) await checkCode(db, discount_code, allApplied)

  const { rows } = await db.query('SELECT sand_coin FROM customer WHERE customer_id = $1', [customerId])
  const balance = rows[0].sand_coin
  const maxCoin = Math.min(balance, Math.floor(amounts.goods_total))
  if (coin_used > balance) throw new HttpError(409, '沙幣餘額不足') // BR-018
  if (coin_used > maxCoin) throw new HttpError(409, '沙幣折抵不可超過折扣後的商品金額')

  return { items: lines, ...amounts, discounts: allApplied, coin_balance: balance, max_coin: maxCoin }
}
