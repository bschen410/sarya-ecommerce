import { Router } from 'express'
import { findIssue, getCart, lockCart } from '../cart.js'
import { pool, withTransaction } from '../db.js'
import { HttpError } from '../errors.js'
import { requireRole } from '../middleware/auth.js'
import { FINAL_PRICE, MAX_QTY } from '../pricing.js'
import { MAX_INT, PRODUCT_COLUMNS, PRODUCT_FROM, toProduct } from '../products.js'

// 線上估價（組裝電腦）：SCS-F-006、SCS-F-007、SCS-F-008、WMBS-F-004、WMBS-N-104
export const quotationRouter = Router()

// 電腦組裝 8 大零件類別（對應 category.code；包含下層分類，例如 storage -> ssd / hdd）
const PART_CATEGORIES = [
  { code: 'cpu', fallbackName: 'CPU 處理器' },
  { code: 'motherboard', fallbackName: '主機板' },
  { code: 'memory', fallbackName: '記憶體' },
  { code: 'gpu', fallbackName: '顯示卡' },
  { code: 'storage', fallbackName: '儲存裝置' },
  { code: 'psu', fallbackName: '電源供應器' },
  { code: 'case', fallbackName: '機殼' },
  { code: 'cooler', fallbackName: '散熱器' },
]

const PART_CODES = PART_CATEGORIES.map((c) => c.code)

// GET /api/quotation/parts（公開）：回傳 8 大零件類別及各類別上架商品（含特價、可售數量、簡要規格）
quotationRouter.get('/parts', async (_req, res) => {
  const [catResult, prodResult] = await Promise.all([
    pool.query('SELECT code, name FROM category WHERE code = ANY($1::text[])', [PART_CODES]),
    pool.query(
      `WITH RECURSIVE part_tree AS (
         SELECT code, code AS root_code
           FROM category
          WHERE code = ANY($1::text[])
         UNION ALL
         SELECT c.code, t.root_code
           FROM category c
           JOIN part_tree t ON c.parent_code = t.code
       )
       SELECT t.root_code, ${PRODUCT_COLUMNS}
       ${PRODUCT_FROM}
         JOIN part_tree t ON t.code = p.category
        WHERE p.status = 'on_shelf'
        ORDER BY ${FINAL_PRICE} ASC, p.productid ASC`,
      [PART_CODES],
    ),
  ])

  const productIds = prodResult.rows.map((row) => row.productid)
  const specsByProduct = new Map()
  if (productIds.length > 0) {
    const { rows: specRows } = await pool.query(
      `SELECT ps.productid, f.field_id, f.name, ps.value, f.unit
         FROM product_spec ps
         JOIN spec_field f ON f.field_id = ps.field_id
        WHERE ps.productid = ANY($1::int[])
        ORDER BY f.field_id`,
      [productIds],
    )
    for (const { productid, ...spec } of specRows) {
      if (!specsByProduct.has(productid)) specsByProduct.set(productid, [])
      specsByProduct.get(productid).push(spec)
    }
  }

  const categoryNames = new Map(catResult.rows.map((row) => [row.code, row.name]))
  const productsByRoot = new Map(PART_CODES.map((code) => [code, []]))

  for (const { root_code, ...row } of prodResult.rows) {
    productsByRoot.get(root_code)?.push({
      ...toProduct(row),
      specs: specsByProduct.get(row.productid) ?? [],
    })
  }

  res.json({
    categories: PART_CATEGORIES.map(({ code, fallbackName }) => ({
      code,
      name: categoryNames.get(code) ?? fallbackName,
      products: productsByRoot.get(code) ?? [],
    })),
  })
})

function parseBatchItems(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new HttpError(400, '請至少選擇一項零件')
  }
  const merged = new Map()
  for (const item of rawItems) {
    const { productid, quantity } = item ?? {}
    if (!Number.isInteger(productid) || productid < 1 || productid > MAX_INT) {
      throw new HttpError(400, '商品編號格式錯誤')
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_INT) {
      throw new HttpError(400, '數量必須是正整數')
    }
    const nextQty = (merged.get(productid) ?? 0) + quantity
    if (nextQty > MAX_INT) throw new HttpError(400, '數量超出上限')
    merged.set(productid, nextQty)
  }
  return [...merged.entries()].map(([productid, quantity]) => ({ productid, quantity }))
}

// POST /api/quotation/to-cart（限會員）：估價單批次加入購物車（SCS-F-008）
// 在單一交易內鎖定購物車並檢查全部商品，任一商品不符條件則全部 rollback 回 409。
quotationRouter.post('/to-cart', requireRole('customer'), async (req, res) => {
  const items = parseBatchItems(req.body?.items)
  const productIds = items.map((i) => i.productid)

  await withTransaction(async (client) => {
    const cartId = await lockCart(client, req.user.user_id)

    const [{ rows: existingRows }, { rows: productRows }] = await Promise.all([
      client.query(
        'SELECT productid, quantity FROM cart_item WHERE cart_id = $1 AND productid = ANY($2::int[])',
        [cartId, productIds],
      ),
      client.query(
        `SELECT p.productid, p.name, p.status, ${MAX_QTY} AS max_qty
         ${PRODUCT_FROM}
          WHERE p.productid = ANY($1::int[])`,
        [productIds],
      ),
    ])

    const existingQty = new Map(existingRows.map((row) => [row.productid, row.quantity]))
    const productMap = new Map(productRows.map((row) => [row.productid, row]))

    const updates = []
    for (const { productid, quantity } of items) {
      const product = productMap.get(productid)
      if (!product) throw new HttpError(404, `找不到商品（編號 ${productid}）`)

      const total = (existingQty.get(productid) ?? 0) + quantity
      const issue = findIssue({ status: product.status, max_qty: product.max_qty, quantity: total })
      if (issue === 'off_shelf') {
        throw new HttpError(409, `「${product.name}」已下架，無法加入購物車`)
      }
      if (issue === 'out_of_stock') {
        throw new HttpError(409, `「${product.name}」目前缺貨，無法加入購物車`)
      }
      if (issue === 'insufficient_stock') {
        throw new HttpError(409, `「${product.name}」超過可售數量，請減少數量`)
      }
      updates.push({ productid, total })
    }

    for (const { productid, total } of updates) {
      await client.query(
        `INSERT INTO cart_item (cart_id, productid, quantity) VALUES ($1, $2, $3)
         ON CONFLICT (cart_id, productid) DO UPDATE SET quantity = EXCLUDED.quantity`,
        [cartId, productid, total],
      )
    }
  })

  res.json(await getCart(req.user.user_id))
})
