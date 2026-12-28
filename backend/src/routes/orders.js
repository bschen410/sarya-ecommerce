import { randomInt, randomUUID } from 'node:crypto'
import { Router } from 'express'
import { lockCart } from '../cart.js'
import { parseCheckout, quote } from '../checkout.js'
import { pool, withTransaction } from '../db.js'
import { HttpError } from '../errors.js'
import { reserveStock } from '../inventory.js'
import { requireRole } from '../middleware/auth.js'
import { MAX_INT, parseId } from '../products.js'

export const ordersRouter = Router()
ordersRouter.use(requireRole('customer'))

function parseOrder(body = {}) {
  const { address_id, payment_method, expected_total } = body
  if (!Number.isInteger(address_id) || address_id < 1 || address_id > MAX_INT) throw new HttpError(400, '請選擇收件地址')
  if (!['credit_card', 'atm'].includes(payment_method)) throw new HttpError(400, '請選擇付款方式')
  if (!Number.isFinite(expected_total)) throw new HttpError(400, '缺少試算總額')
  return { ...parseCheckout(body), address_id, payment_method, expected_total }
}

// 模擬付款（PLS-F-001、PLS-F-004）：信用卡直接視為已付款；ATM 產生虛擬帳號等待轉帳。
// 卡號等資料只在前端檢查格式，不會送到後端。
const PAYMENTS = {
  credit_card: () => ({ status: 'paid', txn_no: `CC-${randomUUID()}` }),
  atm: () => ({ status: 'pending', txn_no: `988${String(randomInt(1e13)).padStart(13, '0')}` }),
}

// 將一項商品依出貨倉庫拆成多列 order_item（每列只有一個 reserved_storeid）。
// 先放購買的數量再放贈品；贈品另成一列，單價與小計為 0
function toOrderItems(line, parts) {
  const items = []
  let paid = line.quantity
  for (const { storeid, quantity } of parts) {
    const bought = Math.min(paid, quantity)
    if (bought) items.push({ storeid, quantity: bought, unit_price: line.price, item_subtotal: line.final_price * bought })
    if (quantity > bought) items.push({ storeid, quantity: quantity - bought, unit_price: 0, item_subtotal: 0 })
    paid -= bought
  }
  return items.map((item) => ({ ...item, productid: line.productid, name: line.name, code: line.promotion?.code ?? null }))
}

async function createOrder(client, customerId, input) {
  // 1. 鎖定購物車與會員：連點兩次時第二次會等第一次完成，接著因購物車已沒有商品而失敗；沙幣也不會重複使用
  const cartId = await lockCart(client, customerId)
  await client.query('SELECT 1 FROM customer WHERE customer_id = $1 FOR UPDATE', [customerId])

  const { rows: addresses } = await client.query(
    'SELECT recipient, recv_phone, zip_code, detail FROM customer_address WHERE address_id = $1 AND customer_id = $2',
    [input.address_id, customerId],
  )
  if (!addresses.length) throw new HttpError(404, '找不到收件地址')
  const [address] = addresses

  // 2. 重新計算金額，與會員看到的不同（改價、活動結束、其他分頁改了數量）就請會員重新確認
  const amounts = await quote(client, customerId, input)
  if (amounts.total !== input.expected_total) throw new HttpError(409, '訂單金額已變更，請重新確認後再送出')

  // 3. 預扣庫存，贈品也要預扣
  const allocation = await reserveStock(
    client,
    amounts.items.map((line) => ({ productid: line.productid, quantity: line.quantity + line.gift_quantity })),
  )

  // 4. 訂單、明細、折扣、狀態紀錄與付款
  const { rows } = await client.query(
    `INSERT INTO orders (customer_id, recipient, recv_phone, ship_address, ship_method, payment_method,
                         subtotal, discount_amt, coin_used, shipping_fee, tax, total)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     RETURNING orderid`,
    [
      customerId, address.recipient, address.recv_phone, `${address.zip_code} ${address.detail}`,
      input.ship_method, input.payment_method,
      amounts.subtotal, amounts.discount_amt, amounts.coin_used, amounts.shipping_fee, amounts.tax, amounts.total,
    ],
  )
  const { orderid } = rows[0]

  const items = amounts.items.flatMap((line) => toOrderItems(line, allocation.get(line.productid)))
  for (const [index, item] of items.entries()) {
    await client.query(
      `INSERT INTO order_item (orderid, line_no, productid, discount_code, reserved_storeid,
                               product_name, unit_price, quantity, item_subtotal)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [orderid, index + 1, item.productid, item.code, item.storeid, item.name, item.unit_price, item.quantity, item.item_subtotal],
    )
  }
  await client.query(
    'INSERT INTO order_discount (orderid, code) SELECT $1, unnest($2::text[])',
    [orderid, amounts.discounts.map((d) => d.code)],
  )
  await client.query("INSERT INTO order_log (orderid, new_status) VALUES ($1, 'received')", [orderid]) // OMS-F-003

  const payment = PAYMENTS[input.payment_method]()
  await client.query(
    `INSERT INTO payment (orderid, method, amount, txn_no, status, paid_at)
     VALUES ($1, $2, $3, $4, $5, CASE WHEN $6::boolean THEN now() END)`,
    [orderid, input.payment_method, amounts.total, payment.txn_no, payment.status, payment.status === 'paid'],
  )

  // 5. 沙幣（BR-018）
  if (amounts.coin_used) {
    await client.query('UPDATE customer SET sand_coin = sand_coin - $2 WHERE customer_id = $1', [customerId, amounts.coin_used])
    await client.query(
      "INSERT INTO coin_log (customer_id, orderid, points, type) VALUES ($1, $2, $3, 'redeem')",
      [customerId, orderid, -amounts.coin_used],
    )
  }

  // 6. 只移除已購買的商品
  await client.query('DELETE FROM cart_item WHERE cart_id = $1 AND productid = ANY ($2::int[])', [cartId, input.productids])
  return orderid
}

async function getOrder(customerId, orderid) {
  const { rows } = await pool.query(
    `SELECT orderid, order_time, status, recipient, recv_phone, ship_address, ship_method, payment_method,
            subtotal, discount_amt, coin_used, shipping_fee, tax, total
       FROM orders WHERE orderid = $1 AND customer_id = $2`,
    [orderid, customerId],
  )
  if (!rows.length) throw new HttpError(404, '找不到訂單') // 別人的訂單也回 404，不透露是否存在

  const [items, discounts, payments] = await Promise.all([
    // 拆倉的多列合併顯示；贈品單價為 0，會自成一列
    pool.query(
      `SELECT oi.productid, oi.product_name, p.image, p.category, oi.unit_price, oi.discount_code,
              SUM(oi.quantity)::int AS quantity, SUM(oi.item_subtotal) AS item_subtotal
         FROM order_item oi
         JOIN product p ON p.productid = oi.productid
        WHERE oi.orderid = $1
        GROUP BY oi.productid, oi.product_name, p.image, p.category, oi.unit_price, oi.discount_code
        ORDER BY MIN(oi.line_no)`,
      [orderid],
    ),
    pool.query(
      `SELECT d.code, d.type, d.description
         FROM order_discount od JOIN discount d ON d.code = od.code
        WHERE od.orderid = $1 ORDER BY d.code`,
      [orderid],
    ),
    pool.query(
      `SELECT method, amount, status, txn_no, created_at, paid_at
         FROM payment WHERE orderid = $1 ORDER BY payment_id DESC LIMIT 1`,
      [orderid],
    ),
  ])

  const numbers = (row, fields) => ({ ...row, ...Object.fromEntries(fields.map((f) => [f, Number(row[f])])) })
  const order = numbers(rows[0], ['subtotal', 'discount_amt', 'shipping_fee', 'tax', 'total'])
  const orderItems = items.rows.map((row) => numbers(row, ['unit_price', 'item_subtotal']))
  const round = (amount) => Math.round(amount * 100) / 100 // 消除浮點誤差
  const itemsTotal = round(orderItems.reduce((sum, item) => sum + item.item_subtotal, 0))
  return {
    ...order,
    items_total: itemsTotal, // 特價後小計，欄位與試算相同
    seasonal_discount: round(order.discount_amt - (order.subtotal - itemsTotal)),
    items: orderItems,
    discounts: discounts.rows,
    payment: payments.rows.length ? numbers(payments.rows[0], ['amount']) : null,
  }
}

// POST /api/orders：建立訂單（OMS-F-001、WMBS-F-007）。
// 欄位同試算，另加 { address_id, payment_method, expected_total }；任何一步失敗就全部 rollback
ordersRouter.post('/', async (req, res) => {
  const input = parseOrder(req.body)
  const customerId = req.user.user_id
  const orderid = await withTransaction((client) => createOrder(client, customerId, input))
  res.status(201).json(await getOrder(customerId, orderid))
})

// GET /api/orders/:id：自己的訂單
ordersRouter.get('/:id', async (req, res) => {
  res.json(await getOrder(req.user.user_id, parseId(req.params.id, '訂單編號')))
})
