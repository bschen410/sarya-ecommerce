import { Router } from 'express'
import { pool } from '../db.js'
import { HttpError } from '../errors.js'
import { requireRole } from '../middleware/auth.js'
import { parseId } from '../products.js'

export const memberOrdersRouter = Router()

// 會員訂單查詢限會員本人（OMS-F-004、WMBS-F-008、WMBS-N-503）
memberOrdersRouter.use(requireRole('customer'))

const VALID_STATUSES = ['received', 'processing', 'shipping', 'closed', 'cancelled']
const DEFAULT_LIMIT = 20
const MAX_LIMIT = 100

function optionalQuery(query, name) {
  const value = query[name]
  if (value === undefined) return null
  if (typeof value !== 'string' || value.includes('\0')) throw new HttpError(400, `${name} 格式錯誤`)
  return value.trim() || null
}

function parsePositiveInt(query, name, defaultValue, maxValue) {
  const raw = optionalQuery(query, name)
  if (raw === null) return defaultValue
  if (!/^\d+$/.test(raw)) throw new HttpError(400, `${name} 必須為正整數`)
  const num = Number(raw)
  if (!Number.isSafeInteger(num) || num < 1 || (maxValue && num > maxValue)) {
    throw new HttpError(400, maxValue ? `${name} 必須介於 1 到 ${maxValue}` : `${name} 必須為正整數`)
  }
  return num
}

const toNumbers = (row, fields) => ({
  ...row,
  ...Object.fromEntries(fields.map((f) => [f, Number(row[f])])),
})

const round = (amount) => Math.round(amount * 100) / 100

// GET /api/me/orders：會員自己的訂單列表（支援選用 status 篩選與分頁）
memberOrdersRouter.get('/', async (req, res) => {
  const status = optionalQuery(req.query, 'status')
  if (status !== null && !VALID_STATUSES.includes(status)) {
    throw new HttpError(400, '訂單狀態格式錯誤')
  }

  const page = parsePositiveInt(req.query, 'page', 1)
  const limit = parsePositiveInt(req.query, 'limit', DEFAULT_LIMIT, MAX_LIMIT)
  const offset = (page - 1) * limit
  const customerId = req.user.user_id

  const [countResult, listResult] = await Promise.all([
    pool.query(
      `SELECT COUNT(*)::int AS total
         FROM orders o
        WHERE o.customer_id = $1
          AND ($2::text IS NULL OR o.status = $2)`,
      [customerId, status],
    ),
    pool.query(
      `SELECT o.orderid, o.order_time, o.status,
              o.recipient, o.ship_method, o.payment_method,
              o.subtotal, o.discount_amt, o.coin_used, o.shipping_fee, o.tax, o.total,
              (SELECT p.status FROM payment p WHERE p.orderid = o.orderid ORDER BY p.payment_id DESC LIMIT 1) AS payment_status,
              (SELECT COALESCE(SUM(oi.quantity), 0)::int FROM order_item oi WHERE oi.orderid = o.orderid) AS item_count,
              (SELECT COUNT(DISTINCT oi.productid)::int FROM order_item oi WHERE oi.orderid = o.orderid) AS distinct_item_count,
              first_item.product_name AS first_item_name,
              first_item.image AS first_item_image,
              first_item.category AS first_item_category
         FROM orders o
         LEFT JOIN LATERAL (
           SELECT oi.product_name, p.image, p.category
             FROM order_item oi
             JOIN product p ON p.productid = oi.productid
            WHERE oi.orderid = o.orderid
            ORDER BY oi.line_no ASC
            LIMIT 1
         ) first_item ON true
        WHERE o.customer_id = $1
          AND ($2::text IS NULL OR o.status = $2)
        ORDER BY o.order_time DESC, o.orderid DESC
        LIMIT $3 OFFSET $4`,
      [customerId, status, limit, offset],
    ),
  ])

  const total = countResult.rows[0].total
  res.json({
    orders: listResult.rows.map((row) =>
      toNumbers(row, ['subtotal', 'discount_amt', 'shipping_fee', 'tax', 'total']),
    ),
    pagination: {
      page,
      limit,
      total,
      total_pages: total === 0 ? 0 : Math.ceil(total / limit),
    },
  })
})

// GET /api/me/orders/:id：會員單筆訂單完整明細（含明細、付款、出貨、狀態歷程、折扣）
memberOrdersRouter.get('/:id', async (req, res) => {
  const orderid = parseId(req.params.id, '訂單編號')
  if (orderid < 1) throw new HttpError(400, '訂單編號格式錯誤')
  const customerId = req.user.user_id

  const { rows } = await pool.query(
    `SELECT orderid, order_time, status,
            recipient, recv_phone, ship_address, ship_method, payment_method,
            subtotal, discount_amt, coin_used, shipping_fee, tax, total
       FROM orders
      WHERE orderid = $1 AND customer_id = $2`,
    [orderid, customerId],
  )
  // 他人訂單與不存在都回 404，不透露訂單是否存在
  if (!rows.length) throw new HttpError(404, '找不到訂單')

  const [items, discounts, payments, shipments, logs, reviews] = await Promise.all([
    // 拆倉的多列合併顯示；贈品單價為 0，自成一列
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
         FROM order_discount od
         JOIN discount d ON d.code = od.code
        WHERE od.orderid = $1
        ORDER BY d.code`,
      [orderid],
    ),
    pool.query(
      `SELECT payment_id, method, amount, status, txn_no, created_at, paid_at
         FROM payment
        WHERE orderid = $1
        ORDER BY payment_id DESC
        LIMIT 1`,
      [orderid],
    ),
    pool.query(
      `SELECT s.shipment_id, s.storeid, w.name AS store_name,
              s.carrier, s.tracking_no, s.shipped_at, s.delivered_at
         FROM shipment s
         JOIN warehouse w ON w.storeid = s.storeid
        WHERE s.orderid = $1
        ORDER BY s.shipped_at ASC, s.shipment_id ASC`,
      [orderid],
    ),
    pool.query(
      `SELECT log_id, old_status, new_status, changed_at
         FROM order_log
        WHERE orderid = $1
        ORDER BY changed_at ASC, log_id ASC`,
      [orderid],
    ),
    pool.query(
      `SELECT review_id, productid, rating, comment, created_at
         FROM review
        WHERE orderid = $1`,
      [orderid],
    ),
  ])

  const reviewByProduct = new Map(
    reviews.rows.map(({ productid, ...review }) => [productid, review]),
  )
  const order = toNumbers(rows[0], ['subtotal', 'discount_amt', 'shipping_fee', 'tax', 'total'])
  const orderItems = items.rows.map((row) => {
    const review = reviewByProduct.get(row.productid) ?? null
    return {
      ...toNumbers(row, ['unit_price', 'item_subtotal']),
      reviewed: review !== null,
      review,
    }
  })
  const itemsTotal = round(orderItems.reduce((sum, item) => sum + item.item_subtotal, 0))

  res.json({
    ...order,
    items_total: itemsTotal,
    seasonal_discount: round(order.discount_amt - (order.subtotal - itemsTotal)),
    items: orderItems,
    discounts: discounts.rows,
    payment: payments.rows.length ? toNumbers(payments.rows[0], ['amount']) : null,
    shipments: shipments.rows,
    logs: logs.rows,
  })
})
