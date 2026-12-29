import { Router } from 'express'
import { findIssue, getCart, lockCart } from '../cart.js'
import { pool, withTransaction } from '../db.js'
import { HttpError } from '../errors.js'
import { requireRole } from '../middleware/auth.js'
import { MAX_QTY } from '../pricing.js'
import { MAX_INT, parseId, PRODUCT_FROM } from '../products.js'

// 購物車（SCS-F-001、SCS-F-002）。每支 API 都以 req.user.user_id 找購物車，只能存取自己的（WMBS-N-503）。
// 新增、修改、移除後都回傳整台購物車，前端不必再查一次。
export const cartRouter = Router()
cartRouter.use(requireRole('customer'))

function parseQuantity(value) {
  if (!Number.isInteger(value) || value < 1 || value > MAX_INT) throw new HttpError(400, '數量必須是正整數')
  return value
}

// 這裡只檢查、不保留庫存，下單時才預扣（OMS-F-001）
async function checkPurchasable(client, productid, quantity) {
  const { rows } = await client.query(
    `SELECT p.status, ${MAX_QTY} AS max_qty ${PRODUCT_FROM} WHERE p.productid = $1`,
    [productid],
  )
  if (!rows.length) throw new HttpError(404, '找不到商品')
  const issue = findIssue({ ...rows[0], quantity })
  if (issue === 'off_shelf') throw new HttpError(409, '商品已下架，無法購買')
  if (issue) throw new HttpError(409, '超過可售數量，請減少購買數量')
}

// GET /api/cart：購物車內容，價格、活動與庫存都是最新的
cartRouter.get('/', async (req, res) => {
  res.json(await getCart(req.user.user_id))
})

// POST /api/cart/items { productid, quantity }：加入商品，已在購物車內則累加數量
cartRouter.post('/items', async (req, res) => {
  const { productid } = req.body ?? {}
  if (!Number.isInteger(productid) || productid < 1 || productid > MAX_INT) throw new HttpError(400, '商品編號格式錯誤')
  const quantity = parseQuantity(req.body.quantity)

  await withTransaction(async (client) => {
    const cartId = await lockCart(client, req.user.user_id)
    const { rows } = await client.query('SELECT quantity FROM cart_item WHERE cart_id = $1 AND productid = $2', [cartId, productid])
    const total = (rows[0]?.quantity ?? 0) + quantity
    await checkPurchasable(client, productid, total)
    await client.query(
      `INSERT INTO cart_item (cart_id, productid, quantity) VALUES ($1, $2, $3)
       ON CONFLICT (cart_id, productid) DO UPDATE SET quantity = EXCLUDED.quantity`,
      [cartId, productid, total],
    )
  })
  res.json(await getCart(req.user.user_id))
})

// PATCH /api/cart/items/:productid { quantity }：改成指定數量
cartRouter.patch('/items/:productid', async (req, res) => {
  const productid = parseId(req.params.productid, '商品編號')
  const quantity = parseQuantity(req.body?.quantity)

  await withTransaction(async (client) => {
    const cartId = await lockCart(client, req.user.user_id)
    const { rowCount } = await client.query(
      'UPDATE cart_item SET quantity = $3 WHERE cart_id = $1 AND productid = $2',
      [cartId, productid, quantity],
    )
    if (!rowCount) throw new HttpError(404, '購物車內沒有這項商品')
    await checkPurchasable(client, productid, quantity) // 不通過時整個交易 rollback
  })
  res.json(await getCart(req.user.user_id))
})

// DELETE /api/cart/items/:productid：移除商品；已經不在購物車內也視為成功
cartRouter.delete('/items/:productid', async (req, res) => {
  const productid = parseId(req.params.productid, '商品編號')
  await pool.query(
    `DELETE FROM cart_item ci USING cart c
      WHERE c.cart_id = ci.cart_id AND c.customer_id = $1 AND ci.productid = $2`,
    [req.user.user_id, productid],
  )
  res.json(await getCart(req.user.user_id))
})
