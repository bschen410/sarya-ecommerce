import { Router } from 'express'
import { pool } from '../db.js'
import { HttpError } from '../errors.js'
import { requireRole } from '../middleware/auth.js'
import { MAX_INT, parseId } from '../products.js'
import { getWarehouseScope, resolveStoreidFilter } from '../warehouseAuth.js'

export const adminInventoryRouter = Router()

// 庫存與異動查詢限倉管人員與系統管理員（WMS-F-003、WMS-F-008、WMBS-F-015、WMBS-N-503）
adminInventoryRouter.use(requireRole('warehouse'))

const DEFAULT_LOW_STOCK_THRESHOLD = 5
const VALID_LOG_TYPES = ['inbound', 'outbound', 'adjustment']
const VALID_SOURCE_TYPES = ['purchase', 'order', 'stocktake']
const VALID_WAREHOUSE_STATUSES = ['active', 'disabled']

function optionalQuery(query, name) {
  const value = query[name]
  if (value === undefined) return null
  if (typeof value !== 'string' || value.includes('\0')) throw new HttpError(400, `${name} 格式錯誤`)
  return value.trim() || null
}

function optionalIntQuery(query, name) {
  const raw = optionalQuery(query, name)
  if (raw === null) return null
  if (!/^\d+$/.test(raw) || Number(raw) > MAX_INT) throw new HttpError(400, `${name} 格式錯誤`)
  return Number(raw)
}

function optionalBoolQuery(query, name) {
  const raw = optionalQuery(query, name)
  if (raw === null) return false
  if (raw === 'true') return true
  if (raw === 'false') return false
  throw new HttpError(400, `${name} 必須是 true 或 false`)
}

function formatBinCode(zone, rowNo, level) {
  if (!zone && !rowNo && !level) return null
  return `${zone}-${rowNo}-${level}`
}

function toInventoryRow(row) {
  return {
    productid: Number(row.productid),
    model: row.model,
    product_name: row.product_name,
    brand: row.brand,
    category: row.category,
    product_status: row.product_status,
    sn_required: Boolean(row.sn_required),
    storeid: Number(row.storeid),
    warehouse_name: row.warehouse_name,
    warehouse_status: row.warehouse_status,
    on_hand_qty: Number(row.on_hand_qty),
    reserved_qty: Number(row.reserved_qty),
    available_qty: Number(row.available_qty),
    bin_id: row.bin_id === null ? null : Number(row.bin_id),
    bin_code: formatBinCode(row.zone, row.row_no, row.level),
  }
}

function toLogRow(row) {
  return {
    log_id: Number(row.log_id),
    storeid: Number(row.storeid),
    warehouse_name: row.warehouse_name,
    productid: Number(row.productid),
    model: row.model,
    product_name: row.product_name,
    employee_id: Number(row.employee_id),
    employee_name: row.employee_name,
    type: row.type,
    quantity: Number(row.quantity),
    qty_after: Number(row.qty_after),
    source_type: row.source_type,
    source_id: row.source_id === null ? null : Number(row.source_id),
    logged_at: row.logged_at,
  }
}

// GET /api/admin/inventory：各倉庫庫存查詢（WMS-F-003、WMBS-F-015）
adminInventoryRouter.get('/', async (req, res) => {
  const requestedStoreid = optionalIntQuery(req.query, 'storeid')
  const { isAdmin, storeid: userStoreid, effectiveStoreid } = await resolveStoreidFilter(
    req.user,
    requestedStoreid,
  )

  const keyword = optionalQuery(req.query, 'keyword')
  const terms = keyword
    ?.split(/\s+/)
    .map((term) => `%${term.replace(/[\\%_]/g, '\\$&')}%`)
  const category = optionalQuery(req.query, 'category')
  const lowStock = optionalBoolQuery(req.query, 'low_stock')
  const outOfStock = optionalBoolQuery(req.query, 'out_of_stock')
  const threshold = optionalIntQuery(req.query, 'low_stock_threshold') ?? DEFAULT_LOW_STOCK_THRESHOLD
  const warehouseStatus = optionalQuery(req.query, 'warehouse_status')
  if (warehouseStatus !== null && !VALID_WAREHOUSE_STATUSES.includes(warehouseStatus)) {
    throw new HttpError(400, 'warehouse_status 必須是 active 或 disabled')
  }

  const [inventoryResult, warehousesResult] = await Promise.all([
    pool.query(
      `WITH RECURSIVE category_tree AS (
         SELECT code FROM category WHERE code = $3::text
         UNION
         SELECT c.code FROM category c JOIN category_tree t ON c.parent_code = t.code
       )
       SELECT i.productid,
              p.model,
              p.name AS product_name,
              p.brand,
              p.category,
              p.status AS product_status,
              p.sn_required,
              i.storeid,
              w.name AS warehouse_name,
              w.status AS warehouse_status,
              i.on_hand_qty,
              i.reserved_qty,
              (i.on_hand_qty - i.reserved_qty)::INT AS available_qty,
              i.bin_id,
              sb.zone,
              sb.row_no,
              sb.level
         FROM inventory i
         JOIN product p ON p.productid = i.productid
         JOIN warehouse w ON w.storeid = i.storeid
         LEFT JOIN storage_bin sb ON sb.bin_id = i.bin_id
        WHERE ($1::int IS NULL OR i.storeid = $1)
          AND ($2::text[] IS NULL OR concat_ws(' ', p.name, p.brand, p.model) ILIKE ALL ($2::text[]))
          AND ($3::text IS NULL OR p.category IN (SELECT code FROM category_tree))
          AND ($4::boolean = false OR (i.on_hand_qty - i.reserved_qty) <= $5)
          AND ($6::boolean = false OR (i.on_hand_qty - i.reserved_qty) = 0)
          AND ($7::text IS NULL OR w.status = $7)
        ORDER BY i.storeid ASC, (i.on_hand_qty - i.reserved_qty) ASC, i.productid ASC`,
      [effectiveStoreid, terms ?? null, category, lowStock, threshold, outOfStock, warehouseStatus],
    ),
    pool.query(
      `SELECT storeid, name, status
         FROM warehouse
        WHERE ($1::int IS NULL OR storeid = $1)
        ORDER BY storeid ASC`,
      [isAdmin ? null : userStoreid],
    ),
  ])

  const items = inventoryResult.rows.map(toInventoryRow)
  const summary = items.reduce(
    (acc, item) => {
      acc.total_records += 1
      acc.total_on_hand += item.on_hand_qty
      acc.total_reserved += item.reserved_qty
      acc.total_available += item.available_qty
      if (item.available_qty === 0) acc.out_of_stock_count += 1
      else if (item.available_qty <= threshold) acc.low_stock_count += 1
      return acc
    },
    {
      total_records: 0,
      total_on_hand: 0,
      total_reserved: 0,
      total_available: 0,
      low_stock_count: 0,
      out_of_stock_count: 0,
      low_stock_threshold: threshold,
    },
  )

  res.json({
    scope: { is_admin: isAdmin, storeid: userStoreid },
    warehouses: warehousesResult.rows.map((w) => ({
      storeid: Number(w.storeid),
      name: w.name,
      status: w.status,
    })),
    summary,
    items,
  })
})

// GET /api/admin/inventory/logs：庫存異動歷史查詢（WMS-F-008）
adminInventoryRouter.get('/logs', async (req, res) => {
  const requestedStoreid = optionalIntQuery(req.query, 'storeid')
  const { isAdmin, storeid: userStoreid, effectiveStoreid } = await resolveStoreidFilter(
    req.user,
    requestedStoreid,
  )

  const productid = optionalIntQuery(req.query, 'productid')
  const type = optionalQuery(req.query, 'type')
  if (type !== null && !VALID_LOG_TYPES.includes(type)) {
    throw new HttpError(400, 'type 必須是 inbound、outbound 或 adjustment')
  }
  const sourceType = optionalQuery(req.query, 'source_type')
  if (sourceType !== null && !VALID_SOURCE_TYPES.includes(sourceType)) {
    throw new HttpError(400, 'source_type 必須是 purchase、order 或 stocktake')
  }

  const limitRaw = optionalIntQuery(req.query, 'limit')
  const limit = limitRaw === null ? 100 : Math.min(Math.max(limitRaw, 1), 500)

  const { rows } = await pool.query(
    `SELECT l.log_id,
            l.storeid,
            w.name AS warehouse_name,
            l.productid,
            p.model,
            p.name AS product_name,
            l.employee_id,
            u.name AS employee_name,
            l.type,
            l.quantity,
            l.qty_after,
            l.source_type,
            l.source_id,
            l.logged_at
       FROM wh_log l
       JOIN warehouse w ON w.storeid = l.storeid
       JOIN product p ON p.productid = l.productid
       JOIN users u ON u.user_id = l.employee_id
      WHERE ($1::int IS NULL OR l.storeid = $1)
        AND ($2::int IS NULL OR l.productid = $2)
        AND ($3::text IS NULL OR l.type = $3)
        AND ($4::text IS NULL OR l.source_type = $4)
      ORDER BY l.logged_at DESC, l.log_id DESC
      LIMIT $5`,
    [effectiveStoreid, productid, type, sourceType, limit],
  )

  res.json({
    scope: { is_admin: isAdmin, storeid: userStoreid },
    logs: rows.map(toLogRow),
  })
})

// GET /api/admin/inventory/products/:productid：單一商品各倉庫庫存分布與異動明細（WMS-F-003、WMS-F-008）
adminInventoryRouter.get('/products/:productid', async (req, res) => {
  const productid = parseId(req.params.productid, '商品編號')
  const { isAdmin, storeid: userStoreid } = await getWarehouseScope(req.user)

  const productRes = await pool.query(
    `SELECT productid, model, name, brand, category, status, sn_required
       FROM product
      WHERE productid = $1`,
    [productid],
  )
  if (!productRes.rows.length) throw new HttpError(404, '找不到商品')

  const [distRes, logsRes] = await Promise.all([
    pool.query(
      `SELECT w.storeid,
              w.name AS warehouse_name,
              w.status AS warehouse_status,
              COALESCE(i.on_hand_qty, 0)::INT AS on_hand_qty,
              COALESCE(i.reserved_qty, 0)::INT AS reserved_qty,
              COALESCE(i.on_hand_qty - i.reserved_qty, 0)::INT AS available_qty,
              i.bin_id,
              sb.zone,
              sb.row_no,
              sb.level
         FROM warehouse w
         LEFT JOIN inventory i ON i.storeid = w.storeid AND i.productid = $1
         LEFT JOIN storage_bin sb ON sb.bin_id = i.bin_id
        WHERE ($2::int IS NULL OR w.storeid = $2)
        ORDER BY w.storeid ASC`,
      [productid, isAdmin ? null : userStoreid],
    ),
    pool.query(
      `SELECT l.log_id,
              l.storeid,
              w.name AS warehouse_name,
              l.productid,
              p.model,
              p.name AS product_name,
              l.employee_id,
              u.name AS employee_name,
              l.type,
              l.quantity,
              l.qty_after,
              l.source_type,
              l.source_id,
              l.logged_at
         FROM wh_log l
         JOIN warehouse w ON w.storeid = l.storeid
         JOIN product p ON p.productid = l.productid
         JOIN users u ON u.user_id = l.employee_id
        WHERE l.productid = $1
          AND ($2::int IS NULL OR l.storeid = $2)
        ORDER BY l.logged_at DESC, l.log_id DESC
        LIMIT 50`,
      [productid, isAdmin ? null : userStoreid],
    ),
  ])

  const warehouses = distRes.rows.map((row) => ({
    storeid: Number(row.storeid),
    warehouse_name: row.warehouse_name,
    warehouse_status: row.warehouse_status,
    on_hand_qty: Number(row.on_hand_qty),
    reserved_qty: Number(row.reserved_qty),
    available_qty: Number(row.available_qty),
    bin_id: row.bin_id === null ? null : Number(row.bin_id),
    bin_code: formatBinCode(row.zone, row.row_no, row.level),
  }))

  const totals = warehouses.reduce(
    (acc, wh) => {
      acc.on_hand_qty += wh.on_hand_qty
      acc.reserved_qty += wh.reserved_qty
      acc.available_qty += wh.available_qty
      return acc
    },
    { on_hand_qty: 0, reserved_qty: 0, available_qty: 0 },
  )

  const p = productRes.rows[0]
  res.json({
    product: {
      productid: Number(p.productid),
      model: p.model,
      name: p.name,
      brand: p.brand,
      category: p.category,
      status: p.status,
      sn_required: Boolean(p.sn_required),
    },
    scope: { is_admin: isAdmin, storeid: userStoreid },
    totals,
    warehouses,
    recent_logs: logsRes.rows.map(toLogRow),
  })
})
