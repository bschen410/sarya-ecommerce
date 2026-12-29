import { Router } from 'express'
import { pool, withTransaction } from '../db.js'
import { HttpError } from '../errors.js'
import { requireRole } from '../middleware/auth.js'
import { parseId } from '../products.js'

export const adminOrdersRouter = Router()

// 後台訂單查詢與狀態更新限銷售人員與系統管理員（OMS-F-002、OMS-F-006、WMBS-N-503）
adminOrdersRouter.use(requireRole('sales'))

const VALID_STATUSES = ['received', 'processing', 'shipping', 'closed', 'cancelled']
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function optionalQuery(query, name) {
  const value = query[name]
  if (value === undefined) return null
  if (typeof value !== 'string' || value.includes('\0')) throw new HttpError(400, `${name} 格式錯誤`)
  return value.trim() || null
}

function parseDateParam(query, name) {
  const value = optionalQuery(query, name)
  if (value === null) return null
  if (!DATE_RE.test(value)) throw new HttpError(400, `${name} 日期格式必須為 YYYY-MM-DD`)
  const [y, m, d] = value.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() + 1 !== m || dt.getUTCDate() !== d) {
    throw new HttpError(400, `${name} 不是合法日期`)
  }
  return value
}

const toNumbers = (row, fields) => ({
  ...row,
  ...Object.fromEntries(fields.map((f) => [f, Number(row[f])])),
})

async function getAdminOrder(client, orderid) {
  const { rows } = await client.query(
    `SELECT o.orderid, o.customer_id, o.order_time, o.status,
            o.recipient, o.recv_phone, o.ship_address, o.ship_method, o.payment_method,
            o.subtotal, o.discount_amt, o.coin_used, o.shipping_fee, o.tax, o.total,
            (SELECT COALESCE(SUM(cl.points), 0)::int
               FROM coin_log cl
              WHERE cl.orderid = o.orderid AND cl.type = 'earn') AS earned_coins,
            u.name AS customer_name, u.loginid AS customer_loginid, u.email AS customer_email
       FROM orders o
       JOIN users u ON u.user_id = o.customer_id
      WHERE o.orderid = $1`,
    [orderid],
  )
  if (!rows.length) throw new HttpError(404, '找不到訂單')

  const [items, discounts, payments, logs] = await Promise.all([
    client.query(
      `SELECT oi.line_no, oi.productid, oi.product_name, p.image, p.category,
              oi.unit_price, oi.quantity, oi.item_subtotal, oi.discount_code,
              oi.reserved_storeid, rw.name AS reserved_store_name,
              oi.ship_storeid, sw.name AS ship_store_name
         FROM order_item oi
         JOIN product p ON p.productid = oi.productid
         JOIN warehouse rw ON rw.storeid = oi.reserved_storeid
         LEFT JOIN warehouse sw ON sw.storeid = oi.ship_storeid
        WHERE oi.orderid = $1
        ORDER BY oi.line_no`,
      [orderid],
    ),
    client.query(
      `SELECT d.code, d.type, d.description
         FROM order_discount od
         JOIN discount d ON d.code = od.code
        WHERE od.orderid = $1
        ORDER BY d.code`,
      [orderid],
    ),
    client.query(
      `SELECT payment_id, method, amount, status, txn_no, created_at, paid_at
         FROM payment
        WHERE orderid = $1
        ORDER BY payment_id DESC
        LIMIT 1`,
      [orderid],
    ),
    client.query(
      `SELECT l.log_id, l.old_status, l.new_status, l.changed_at,
              l.employee_id, u.name AS employee_name
         FROM order_log l
         LEFT JOIN users u ON u.user_id = l.employee_id
        WHERE l.orderid = $1
        ORDER BY l.changed_at ASC, l.log_id ASC`,
      [orderid],
    ),
  ])

  const order = toNumbers(rows[0], ['subtotal', 'discount_amt', 'coin_used', 'shipping_fee', 'tax', 'total', 'earned_coins'])
  return {
    ...order,
    items: items.rows.map((r) => toNumbers(r, ['unit_price', 'item_subtotal'])),
    discounts: discounts.rows,
    payment: payments.rows.length ? toNumbers(payments.rows[0], ['amount']) : null,
    logs: logs.rows,
  }
}

// GET /api/admin/orders：依狀態、日期區間、會員篩選（OMS-F-002）
adminOrdersRouter.get('/', async (req, res) => {
  const status = optionalQuery(req.query, 'status')
  if (status !== null && !VALID_STATUSES.includes(status)) {
    throw new HttpError(400, '訂單狀態格式錯誤')
  }

  const from = parseDateParam(req.query, 'from')
  const to = parseDateParam(req.query, 'to')
  if (from && to && from > to) {
    throw new HttpError(400, '開始日期不可晚於結束日期')
  }

  const customerRaw = optionalQuery(req.query, 'customer')
  const customerPattern = customerRaw ? `%${customerRaw.replace(/[\\%_]/g, '\\$&')}%` : null
  const exactId = customerRaw && /^\d+$/.test(customerRaw) ? Number(customerRaw) : null

  const { rows } = await pool.query(
    `SELECT o.orderid, o.customer_id, o.order_time, o.status,
            o.recipient, o.recv_phone, o.ship_method, o.payment_method,
            o.subtotal, o.discount_amt, o.coin_used, o.shipping_fee, o.tax, o.total,
            u.name AS customer_name, u.loginid AS customer_loginid, u.email AS customer_email,
            (SELECT p.status FROM payment p WHERE p.orderid = o.orderid ORDER BY p.payment_id DESC LIMIT 1) AS payment_status,
            (SELECT COALESCE(SUM(oi.quantity), 0)::int FROM order_item oi WHERE oi.orderid = o.orderid) AS item_count
       FROM orders o
       JOIN users u ON u.user_id = o.customer_id
      WHERE ($1::text IS NULL OR o.status = $1)
        AND ($2::date IS NULL OR (o.order_time AT TIME ZONE 'Asia/Taipei')::date >= $2::date)
        AND ($3::date IS NULL OR (o.order_time AT TIME ZONE 'Asia/Taipei')::date <= $3::date)
        AND (
          $4::text IS NULL
          OR concat_ws(' ', u.name, u.loginid, u.email, o.recipient) ILIKE $4
          OR ($5::int IS NOT NULL AND (o.orderid = $5 OR o.customer_id = $5))
        )
      ORDER BY o.order_time DESC, o.orderid DESC`,
    [status, from, to, customerPattern, exactId],
  )

  res.json({
    orders: rows.map((row) => toNumbers(row, ['subtotal', 'discount_amt', 'shipping_fee', 'tax', 'total'])),
  })
})

// GET /api/admin/orders/:id：後台單筆訂單明細（含倉庫分配與狀態歷程）
adminOrdersRouter.get('/:id', async (req, res) => {
  const id = parseId(req.params.id, '訂單編號')
  res.json(await getAdminOrder(pool, id))
})

// PATCH /api/admin/orders/:id/status：更新訂單狀態並寫 order_log（OMS-F-006、OMS-F-003、BR-010）
adminOrdersRouter.patch('/:id/status', async (req, res) => {
  const id = parseId(req.params.id, '訂單編號')
  const nextStatus = req.body?.status
  if (typeof nextStatus !== 'string' || !VALID_STATUSES.includes(nextStatus)) {
    throw new HttpError(400, '請提供合法的訂單狀態')
  }

  const employeeId = req.user.user_id

  await withTransaction(async (client) => {
    const { rows } = await client.query(
      'SELECT orderid, customer_id, status, coin_used, total FROM orders WHERE orderid = $1 FOR UPDATE',
      [id],
    )
    if (!rows.length) throw new HttpError(404, '找不到訂單')
    const order = rows[0]

    if (order.status === nextStatus) {
      throw new HttpError(400, '訂單已經是此狀態')
    }

    if (nextStatus === 'cancelled') {
      const { rows: shippedRows } = await client.query(
        'SELECT 1 FROM order_item WHERE orderid = $1 AND ship_storeid IS NOT NULL LIMIT 1',
        [id],
      )
      if (shippedRows.length) {
        throw new HttpError(409, '訂單已有部分商品出貨，無法取消')
      }
    }

    // 狀態合法性交由資料庫 trigger orders_status_transition 強制檢查（BR-010 -> P0001 -> 409）
    await client.query('UPDATE orders SET status = $2 WHERE orderid = $1', [id, nextStatus])

    // 訂單結案（shipping -> closed）自動回饋實付金額 1% 沙幣（無條件捨去，BR-018、DPS-F-005）
    // 鎖定順序：orders -> customer，避免重複回饋或 deadlock
    if (order.status === 'shipping' && nextStatus === 'closed') {
      const earnedCoins = Math.floor(Number(order.total) / 100)
      if (earnedCoins > 0) {
        await client.query('SELECT 1 FROM customer WHERE customer_id = $1 FOR UPDATE', [order.customer_id])
        await client.query(
          'UPDATE customer SET sand_coin = sand_coin + $2 WHERE customer_id = $1',
          [order.customer_id, earnedCoins],
        )
        await client.query(
          "INSERT INTO coin_log (customer_id, orderid, points, type) VALUES ($1, $2, $3, 'earn')",
          [order.customer_id, id, earnedCoins],
        )
      }
    }

    // 若取消訂單（received / processing -> cancelled）：釋放預扣庫存並退還沙幣（OMS-F-005）
    // 鎖定順序比照下單：customer -> inventory (productid, storeid)
    if (nextStatus === 'cancelled') {
      if (order.coin_used > 0) {
        await client.query('SELECT 1 FROM customer WHERE customer_id = $1 FOR UPDATE', [order.customer_id])
        await client.query(
          'UPDATE customer SET sand_coin = sand_coin + $2 WHERE customer_id = $1',
          [order.customer_id, order.coin_used],
        )
        await client.query(
          "INSERT INTO coin_log (customer_id, orderid, points, type) VALUES ($1, $2, $3, 'refund')",
          [order.customer_id, id, order.coin_used],
        )
      }

      const { rows: unshipped } = await client.query(
        `SELECT productid, reserved_storeid AS storeid, SUM(quantity)::int AS quantity
           FROM order_item
          WHERE orderid = $1 AND ship_storeid IS NULL
          GROUP BY productid, reserved_storeid
          ORDER BY productid, reserved_storeid`,
        [id],
      )
      for (const item of unshipped) {
        await client.query(
          'SELECT 1 FROM inventory WHERE productid = $1 AND storeid = $2 FOR UPDATE',
          [item.productid, item.storeid],
        )
        await client.query(
          'UPDATE inventory SET reserved_qty = reserved_qty - $3 WHERE productid = $1 AND storeid = $2',
          [item.productid, item.storeid, item.quantity],
        )
      }

      await client.query(
        "UPDATE payment SET status = 'refunded' WHERE orderid = $1 AND status = 'paid'",
        [id],
      )
    }

    await client.query(
      'INSERT INTO order_log (orderid, employee_id, old_status, new_status) VALUES ($1, $2, $3, $4)',
      [id, employeeId, order.status, nextStatus],
    )
  })

  res.json(await getAdminOrder(pool, id))
})
