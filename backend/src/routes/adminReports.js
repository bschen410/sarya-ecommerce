import { Router } from 'express'
import { pool } from '../db.js'
import { HttpError } from '../errors.js'
import { requireRole } from '../middleware/auth.js'
import { MAX_INT } from '../products.js'
import { resolveStoreidFilter } from '../warehouseAuth.js'

export const adminReportsRouter = Router()

const VALID_PERIODS = ['day', 'week', 'month']
const VALID_PRODUCT_SORTS = ['revenue_desc', 'qty_desc']
const DEFAULT_LOW_STOCK_THRESHOLD = 5
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function optionalQuery(query, name) {
  const value = query[name]
  if (value === undefined) return null
  if (typeof value !== 'string' || value.includes('\0')) throw new HttpError(400, `${name} 格式錯誤`)
  return value.trim() || null
}

function optionalPositiveIntQuery(query, name) {
  const raw = optionalQuery(query, name)
  if (raw === null) return null
  if (!/^[1-9]\d*$/.test(raw) || Number(raw) > MAX_INT) {
    throw new HttpError(400, `${name} 必須為正整數`)
  }
  return Number(raw)
}

function optionalNonNegativeIntQuery(query, name) {
  const raw = optionalQuery(query, name)
  if (raw === null) return null
  if (!/^\d+$/.test(raw) || Number(raw) > MAX_INT) {
    throw new HttpError(400, `${name} 必須為非負整數`)
  }
  return Number(raw)
}

function optionalBoolQuery(query, name) {
  const raw = optionalQuery(query, name)
  if (raw === null) return false
  if (raw === 'true') return true
  if (raw === 'false') return false
  throw new HttpError(400, `${name} 必須為 true 或 false`)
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

// GET /api/admin/reports/sales：日、週、月銷售報表（RPS-F-001、WMBS-F-018、WMBS-N-405）
adminReportsRouter.get('/sales', requireRole('sales'), async (req, res) => {
  const period = optionalQuery(req.query, 'period') ?? 'day'
  if (!VALID_PERIODS.includes(period)) {
    throw new HttpError(400, 'period 必須為 day、week 或 month')
  }

  const from = parseDateParam(req.query, 'from')
  const to = parseDateParam(req.query, 'to')
  if (from && to && from > to) {
    throw new HttpError(400, '開始日期不可晚於結束日期')
  }

  const [detailResult, summaryResult] = await Promise.all([
    pool.query(
      `SELECT to_char(date_trunc($1::text, sale_date::timestamp), 'YYYY-MM-DD') AS period_start,
              storeid,
              warehouse_name,
              SUM(order_count)::INT AS order_count,
              ROUND(SUM(total_sales), 2) AS total_sales
         FROM v_sales_report_daily
        WHERE ($2::date IS NULL OR sale_date >= $2::date)
          AND ($3::date IS NULL OR sale_date <= $3::date)
        GROUP BY date_trunc($1::text, sale_date::timestamp), storeid, warehouse_name
        ORDER BY period_start DESC, storeid ASC`,
      [period, from, to],
    ),
    pool.query(
      `SELECT COUNT(*)::INT AS total_orders,
              COALESCE(SUM(total), 0) AS total_sales,
              COALESCE(ROUND(AVG(total), 2), 0) AS avg_order_value
         FROM orders
        WHERE status <> 'cancelled'
          AND ($1::date IS NULL OR (order_time AT TIME ZONE 'Asia/Taipei')::date >= $1::date)
          AND ($2::date IS NULL OR (order_time AT TIME ZONE 'Asia/Taipei')::date <= $2::date)`,
      [from, to],
    ),
  ])

  const summaryRow = summaryResult.rows[0]
  res.json({
    period,
    from,
    to,
    summary: {
      total_orders: Number(summaryRow.total_orders),
      total_sales: Number(summaryRow.total_sales),
      avg_order_value: Number(summaryRow.avg_order_value),
    },
    rows: detailResult.rows.map((row) => ({
      period_start: row.period_start,
      storeid: Number(row.storeid),
      warehouse_name: row.warehouse_name,
      order_count: Number(row.order_count),
      total_sales: Number(row.total_sales),
    })),
  })
})

// GET /api/admin/reports/stock：庫存報表與低庫存警示（RPS-F-002、WMBS-N-503）
adminReportsRouter.get('/stock', requireRole('warehouse'), async (req, res) => {
  const requestedStoreid = optionalPositiveIntQuery(req.query, 'storeid')
  const { isAdmin, storeid: userStoreid, effectiveStoreid } = await resolveStoreidFilter(
    req.user,
    requestedStoreid,
  )

  const threshold =
    optionalNonNegativeIntQuery(req.query, 'low_stock_threshold') ?? DEFAULT_LOW_STOCK_THRESHOLD
  const onlyLowStock = optionalBoolQuery(req.query, 'only_low_stock')
  const category = optionalQuery(req.query, 'category')

  const [stockResult, warehousesResult] = await Promise.all([
    pool.query(
      `WITH RECURSIVE category_tree AS (
         SELECT code FROM category WHERE code = $2::text
         UNION
         SELECT c.code FROM category c JOIN category_tree t ON c.parent_code = t.code
       )
       SELECT i.storeid,
              w.name AS warehouse_name,
              i.productid,
              p.model,
              p.name AS product_name,
              p.brand,
              p.category,
              p.price AS unit_price,
              i.on_hand_qty,
              i.reserved_qty,
              (i.on_hand_qty - i.reserved_qty)::INT AS available_qty,
              ROUND(i.on_hand_qty * p.price, 2) AS stock_value
         FROM inventory i
         JOIN product p ON p.productid = i.productid
         JOIN warehouse w ON w.storeid = i.storeid
        WHERE ($1::int IS NULL OR i.storeid = $1)
          AND ($2::text IS NULL OR p.category IN (SELECT code FROM category_tree))
          AND ($3::boolean = false OR (i.on_hand_qty - i.reserved_qty) <= $4)
        ORDER BY i.storeid ASC, (i.on_hand_qty - i.reserved_qty) ASC, i.productid ASC`,
      [effectiveStoreid, category, onlyLowStock, threshold],
    ),
    pool.query(
      `SELECT storeid, name, status
         FROM warehouse
        WHERE ($1::int IS NULL OR storeid = $1)
        ORDER BY storeid ASC`,
      [isAdmin ? null : userStoreid],
    ),
  ])

  const rows = stockResult.rows.map((row) => {
    const availableQty = Number(row.available_qty)
    return {
      storeid: Number(row.storeid),
      warehouse_name: row.warehouse_name,
      productid: Number(row.productid),
      model: row.model,
      product_name: row.product_name,
      brand: row.brand,
      category: row.category,
      unit_price: Number(row.unit_price),
      on_hand_qty: Number(row.on_hand_qty),
      reserved_qty: Number(row.reserved_qty),
      available_qty: availableQty,
      stock_value: Number(row.stock_value),
      is_low_stock: availableQty <= threshold,
    }
  })

  const lowStockItems = rows.filter((row) => row.is_low_stock)
  const skuSet = new Set()
  let totalOnHand = 0
  let totalReserved = 0
  let totalAvailable = 0
  let totalStockValue = 0

  for (const row of rows) {
    skuSet.add(row.productid)
    totalOnHand += row.on_hand_qty
    totalReserved += row.reserved_qty
    totalAvailable += row.available_qty
    totalStockValue += row.stock_value
  }

  res.json({
    scope: { is_admin: isAdmin, storeid: userStoreid },
    low_stock_threshold: threshold,
    summary: {
      total_sku: skuSet.size,
      total_on_hand: totalOnHand,
      total_reserved: totalReserved,
      total_available: totalAvailable,
      total_stock_value: Number(totalStockValue.toFixed(2)),
      low_stock_count: lowStockItems.length,
    },
    warehouses: warehousesResult.rows.map((w) => ({
      storeid: Number(w.storeid),
      name: w.name,
      status: w.status,
    })),
    rows,
    low_stock_items: lowStockItems,
  })
})

// GET /api/admin/reports/products：商品銷售統計（RPS-F-003、WMBS-N-503）
adminReportsRouter.get('/products', requireRole('sales', 'warehouse'), async (req, res) => {
  const from = parseDateParam(req.query, 'from')
  const to = parseDateParam(req.query, 'to')
  if (from && to && from > to) {
    throw new HttpError(400, '開始日期不可晚於結束日期')
  }

  const category = optionalQuery(req.query, 'category')
  const requestedStoreid = optionalPositiveIntQuery(req.query, 'storeid')
  const sort = optionalQuery(req.query, 'sort') ?? 'revenue_desc'
  if (!VALID_PRODUCT_SORTS.includes(sort)) {
    throw new HttpError(400, 'sort 必須為 revenue_desc 或 qty_desc')
  }

  // 系統管理員與銷售人員可查全倉或指定倉；僅具倉管角色時限制為所屬倉庫
  const hasFullWarehouseAccess =
    req.user.roles.includes('admin') || req.user.roles.includes('sales')
  let effectiveStoreid = requestedStoreid
  if (!hasFullWarehouseAccess) {
    const scope = await resolveStoreidFilter(req.user, requestedStoreid)
    effectiveStoreid = scope.effectiveStoreid
  }

  const orderBy =
    sort === 'qty_desc'
      ? 'total_qty DESC, total_revenue DESC, p.productid ASC'
      : 'total_revenue DESC, total_qty DESC, p.productid ASC'

  const { rows: rawRows } = await pool.query(
    `WITH RECURSIVE category_tree AS (
       SELECT code FROM category WHERE code = $3::text
       UNION
       SELECT c.code FROM category c JOIN category_tree t ON c.parent_code = t.code
     )
     SELECT p.productid,
            p.model,
            p.name AS product_name,
            p.brand,
            p.category,
            COALESCE(SUM(oi.quantity), 0)::INT AS total_qty,
            COALESCE(SUM(oi.quantity) FILTER (WHERE oi.unit_price > 0 OR oi.item_subtotal > 0), 0)::INT AS paid_qty,
            COALESCE(SUM(oi.quantity) FILTER (WHERE oi.unit_price = 0 AND oi.item_subtotal = 0), 0)::INT AS gift_qty,
            COUNT(DISTINCT oi.orderid)::INT AS order_count,
            ROUND(COALESCE(SUM(oi.item_subtotal), 0), 2) AS total_revenue
       FROM order_item oi
       JOIN orders o ON o.orderid = oi.orderid
       JOIN product p ON p.productid = oi.productid
      WHERE o.status <> 'cancelled'
        AND ($1::date IS NULL OR (o.order_time AT TIME ZONE 'Asia/Taipei')::date >= $1::date)
        AND ($2::date IS NULL OR (o.order_time AT TIME ZONE 'Asia/Taipei')::date <= $2::date)
        AND ($3::text IS NULL OR p.category IN (SELECT code FROM category_tree))
        AND ($4::int IS NULL OR COALESCE(oi.ship_storeid, oi.reserved_storeid) = $4)
      GROUP BY p.productid, p.model, p.name, p.brand, p.category
      ORDER BY ${orderBy}`,
    [from, to, category, effectiveStoreid],
  )

  const rows = rawRows.map((row) => ({
    productid: Number(row.productid),
    model: row.model,
    product_name: row.product_name,
    brand: row.brand,
    category: row.category,
    total_qty: Number(row.total_qty),
    paid_qty: Number(row.paid_qty),
    gift_qty: Number(row.gift_qty),
    order_count: Number(row.order_count),
    total_revenue: Number(row.total_revenue),
  }))

  let totalQty = 0
  let totalRevenue = 0
  for (const row of rows) {
    totalQty += row.total_qty
    totalRevenue += row.total_revenue
  }

  res.json({
    from,
    to,
    category,
    storeid: effectiveStoreid,
    sort,
    summary: {
      total_products: rows.length,
      total_qty: totalQty,
      total_revenue: Number(totalRevenue.toFixed(2)),
    },
    rows,
  })
})
