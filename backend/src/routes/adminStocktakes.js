import { Router } from 'express'
import { pool, withTransaction } from '../db.js'
import { HttpError } from '../errors.js'
import { requireRole } from '../middleware/auth.js'
import { MAX_INT, parseId } from '../products.js'
import {
  assertWarehouseAccess,
  getWarehouseScope,
  resolveStoreidFilter,
} from '../warehouseAuth.js'

export const adminStocktakesRouter = Router()

// 盤點單查詢與建立限倉管人員與系統管理員（WMS-F-006、WMBS-F-017、WMBS-N-503）
adminStocktakesRouter.use(requireRole('warehouse'))

const VALID_STATUSES = ['pending', 'approved', 'rejected']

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

function parsePositiveInt(value, label) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0 || value > MAX_INT) {
    throw new HttpError(400, `${label}必須為正整數`)
  }
  return value
}

function parseNonNegativeInt(value, label) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > MAX_INT) {
    throw new HttpError(400, `${label}必須為 0 以上的整數`)
  }
  return value
}

function parseOptionalDate(value) {
  if (value === undefined || value === null || value === '') return null
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new HttpError(400, '盤點日期格式須為 YYYY-MM-DD')
  }
  const dt = new Date(`${value}T00:00:00Z`)
  if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== value) {
    throw new HttpError(400, '盤點日期不合法')
  }
  return value
}

function toSummaryRow(row) {
  return {
    stocktake_id: Number(row.stocktake_id),
    storeid: Number(row.storeid),
    warehouse_name: row.warehouse_name,
    employee_id: Number(row.employee_id),
    employee_name: row.employee_name,
    stocktake_date: row.stocktake_date,
    status: row.status,
    reviewed_by: row.reviewed_by === null ? null : Number(row.reviewed_by),
    reviewer_name: row.reviewer_name ?? null,
    reviewed_at: row.reviewed_at ?? null,
    item_count: Number(row.item_count),
    diff_item_count: Number(row.diff_item_count),
    total_diff: Number(row.total_diff),
  }
}

function toItemRow(row) {
  const bookQty = Number(row.book_qty)
  const actualQty = Number(row.actual_qty)
  return {
    productid: Number(row.productid),
    model: row.model,
    product_name: row.product_name,
    brand: row.brand,
    sn_required: Boolean(row.sn_required),
    book_qty: bookQty,
    actual_qty: actualQty,
    diff: actualQty - bookQty,
    current_on_hand_qty: Number(row.current_on_hand_qty ?? 0),
    current_reserved_qty: Number(row.current_reserved_qty ?? 0),
  }
}

async function fetchStocktakeDetail(stocktakeId, client = pool) {
  const headerRes = await client.query(
    `SELECT s.stocktake_id,
            s.storeid,
            w.name AS warehouse_name,
            s.employee_id,
            emp.name AS employee_name,
            s.stocktake_date::text AS stocktake_date,
            s.status,
            s.reviewed_by,
            rev.name AS reviewer_name,
            s.reviewed_at
       FROM stocktake s
       JOIN warehouse w ON w.storeid = s.storeid
       JOIN users emp ON emp.user_id = s.employee_id
       LEFT JOIN users rev ON rev.user_id = s.reviewed_by
      WHERE s.stocktake_id = $1`,
    [stocktakeId],
  )
  if (!headerRes.rows.length) return null

  const header = headerRes.rows[0]
  const itemsRes = await client.query(
    `SELECT si.productid,
            p.model,
            p.name AS product_name,
            p.brand,
            p.sn_required,
            si.book_qty,
            si.actual_qty,
            COALESCE(i.on_hand_qty, 0)::INT AS current_on_hand_qty,
            COALESCE(i.reserved_qty, 0)::INT AS current_reserved_qty
       FROM stocktake_item si
       JOIN product p ON p.productid = si.productid
       LEFT JOIN inventory i ON i.storeid = $2 AND i.productid = si.productid
      WHERE si.stocktake_id = $1
      ORDER BY si.productid ASC`,
    [stocktakeId, header.storeid],
  )

  const items = itemsRes.rows.map(toItemRow)
  const diffItemCount = items.filter((item) => item.diff !== 0).length
  const totalDiff = items.reduce((sum, item) => sum + item.diff, 0)

  return {
    stocktake_id: Number(header.stocktake_id),
    storeid: Number(header.storeid),
    warehouse_name: header.warehouse_name,
    employee_id: Number(header.employee_id),
    employee_name: header.employee_name,
    stocktake_date: header.stocktake_date,
    status: header.status,
    reviewed_by: header.reviewed_by === null ? null : Number(header.reviewed_by),
    reviewer_name: header.reviewer_name ?? null,
    reviewed_at: header.reviewed_at ?? null,
    item_count: items.length,
    diff_item_count: diffItemCount,
    total_diff: totalDiff,
    items,
  }
}

// GET /api/admin/stocktakes：查詢盤點單列表（WMS-F-006、WMBS-F-017）
adminStocktakesRouter.get('/', async (req, res) => {
  const requestedStoreid = optionalIntQuery(req.query, 'storeid')
  const { isAdmin, storeid: userStoreid, effectiveStoreid } = await resolveStoreidFilter(
    req.user,
    requestedStoreid,
  )

  const status = optionalQuery(req.query, 'status')
  if (status !== null && !VALID_STATUSES.includes(status)) {
    throw new HttpError(400, 'status 必須是 pending、approved 或 rejected')
  }

  const [listRes, warehousesRes] = await Promise.all([
    pool.query(
      `SELECT s.stocktake_id,
              s.storeid,
              w.name AS warehouse_name,
              s.employee_id,
              emp.name AS employee_name,
              s.stocktake_date::text AS stocktake_date,
              s.status,
              s.reviewed_by,
              rev.name AS reviewer_name,
              s.reviewed_at,
              COUNT(si.productid)::INT AS item_count,
              COALESCE(SUM(CASE WHEN si.actual_qty <> si.book_qty THEN 1 ELSE 0 END), 0)::INT AS diff_item_count,
              COALESCE(SUM(si.actual_qty - si.book_qty), 0)::INT AS total_diff
         FROM stocktake s
         JOIN warehouse w ON w.storeid = s.storeid
         JOIN users emp ON emp.user_id = s.employee_id
         LEFT JOIN users rev ON rev.user_id = s.reviewed_by
         LEFT JOIN stocktake_item si ON si.stocktake_id = s.stocktake_id
        WHERE ($1::int IS NULL OR s.storeid = $1)
          AND ($2::text IS NULL OR s.status = $2)
        GROUP BY s.stocktake_id, w.name, emp.name, rev.name
        ORDER BY s.stocktake_id DESC`,
      [effectiveStoreid, status],
    ),
    pool.query(
      `SELECT storeid, name, status
         FROM warehouse
        WHERE ($1::int IS NULL OR storeid = $1)
        ORDER BY storeid ASC`,
      [isAdmin ? null : userStoreid],
    ),
  ])

  res.json({
    scope: { is_admin: isAdmin, storeid: userStoreid },
    warehouses: warehousesRes.rows.map((w) => ({
      storeid: Number(w.storeid),
      name: w.name,
      status: w.status,
    })),
    stocktakes: listRes.rows.map(toSummaryRow),
  })
})

// GET /api/admin/stocktakes/:id：查詢單筆盤點單明細（WMS-F-006、WMBS-F-017）
adminStocktakesRouter.get('/:id', async (req, res) => {
  const stocktakeId = parseId(req.params.id, '盤點單編號')
  const detail = await fetchStocktakeDetail(stocktakeId)
  if (!detail) throw new HttpError(404, '找不到盤點單')
  await assertWarehouseAccess(req.user, detail.storeid)
  res.json(detail)
})

// POST /api/admin/stocktakes：建立盤點單（WMS-F-006、WMBS-F-017）
adminStocktakesRouter.post('/', async (req, res) => {
  const body = req.body ?? {}
  const scope = await getWarehouseScope(req.user)

  let storeid
  if (body.storeid !== undefined && body.storeid !== null && body.storeid !== '') {
    storeid = parsePositiveInt(body.storeid, '倉庫編號')
    if (!scope.isAdmin && storeid !== scope.storeid) {
      throw new HttpError(403, '倉管人員僅能建立所屬倉庫的盤點單')
    }
  } else if (!scope.isAdmin) {
    storeid = scope.storeid
  } else {
    throw new HttpError(400, '請選擇盤點倉庫')
  }

  const stocktakeDate = parseOptionalDate(body.stocktake_date)

  if (!Array.isArray(body.items) || body.items.length === 0) {
    throw new HttpError(400, '盤點商品明細不可為空')
  }

  const seen = new Set()
  const items = body.items.map((raw, idx) => {
    const productid = parsePositiveInt(raw?.productid, `第 ${idx + 1} 筆商品編號`)
    const actualQty = parseNonNegativeInt(raw?.actual_qty, `第 ${idx + 1} 筆實盤數量`)
    if (seen.has(productid)) {
      throw new HttpError(400, `商品編號 #${productid} 重複出現於盤點明細中`)
    }
    seen.add(productid)
    return { productid, actual_qty: actualQty }
  })

  const productIds = items.map((item) => item.productid)

  const created = await withTransaction(async (client) => {
    const whRes = await client.query('SELECT storeid FROM warehouse WHERE storeid = $1', [storeid])
    if (!whRes.rows.length) throw new HttpError(404, '找不到指定的倉庫')

    const productRes = await client.query(
      'SELECT productid FROM product WHERE productid = ANY($1::int[])',
      [productIds],
    )
    if (productRes.rows.length !== productIds.length) {
      const existing = new Set(productRes.rows.map((r) => Number(r.productid)))
      const missing = productIds.filter((id) => !existing.has(id))
      throw new HttpError(404, `找不到商品編號：${missing.join(', ')}`)
    }

    const invRes = await client.query(
      `SELECT productid, on_hand_qty
         FROM inventory
        WHERE storeid = $1 AND productid = ANY($2::int[])`,
      [storeid, productIds],
    )
    const bookQtyMap = new Map(invRes.rows.map((r) => [Number(r.productid), Number(r.on_hand_qty)]))

    const insertRes = stocktakeDate
      ? await client.query(
          `INSERT INTO stocktake (storeid, employee_id, stocktake_date, status)
           VALUES ($1, $2, $3, 'pending')
           RETURNING stocktake_id`,
          [storeid, req.user.user_id, stocktakeDate],
        )
      : await client.query(
          `INSERT INTO stocktake (storeid, employee_id, status)
           VALUES ($1, $2, 'pending')
           RETURNING stocktake_id`,
          [storeid, req.user.user_id],
        )

    const stocktakeId = Number(insertRes.rows[0].stocktake_id)

    for (const item of items) {
      const bookQty = bookQtyMap.get(item.productid) ?? 0
      await client.query(
        `INSERT INTO stocktake_item (stocktake_id, productid, book_qty, actual_qty)
         VALUES ($1, $2, $3, $4)`,
        [stocktakeId, item.productid, bookQty, item.actual_qty],
      )
    }

    return fetchStocktakeDetail(stocktakeId, client)
  })

  res.status(201).json(created)
})

// POST /api/admin/stocktakes/:id/approve：管理員核准盤點單並調整庫存（WMS-F-006、WMBS-F-017、BR-012、BR-013）
adminStocktakesRouter.post('/:id/approve', requireRole('admin'), async (req, res) => {
  const stocktakeId = parseId(req.params.id, '盤點單編號')

  const updated = await withTransaction(async (client) => {
    const stRes = await client.query(
      'SELECT stocktake_id, storeid, status FROM stocktake WHERE stocktake_id = $1 FOR UPDATE',
      [stocktakeId],
    )
    if (!stRes.rows.length) throw new HttpError(404, '找不到盤點單')
    const stocktake = stRes.rows[0]

    if (stocktake.status !== 'pending') {
      throw new HttpError(409, '僅有待審核的盤點單可以核准')
    }

    const itemsRes = await client.query(
      `SELECT si.productid, si.book_qty, si.actual_qty, p.name AS product_name
         FROM stocktake_item si
         JOIN product p ON p.productid = si.productid
        WHERE si.stocktake_id = $1
        ORDER BY si.productid ASC`,
      [stocktakeId],
    )

    const deltaItems = itemsRes.rows
      .map((r) => ({
        productid: Number(r.productid),
        product_name: r.product_name,
        delta: Number(r.actual_qty) - Number(r.book_qty),
      }))
      .filter((r) => r.delta !== 0)
    const deltaProductIds = deltaItems.map((r) => r.productid)
    const storeid = Number(stocktake.storeid)

    // 先確保 inventory 列存在（避免併發進貨/核准時 INSERT 觸發 23505），再依 (productid, storeid) 鎖定
    const invMap = new Map()
    if (deltaProductIds.length) {
      await client.query(
        `INSERT INTO inventory (productid, storeid, on_hand_qty, reserved_qty)
         SELECT pid, $1, 0, 0 FROM unnest($2::int[]) AS pid
         ON CONFLICT (productid, storeid) DO NOTHING`,
        [storeid, deltaProductIds],
      )

      const invRes = await client.query(
        `SELECT productid, storeid, on_hand_qty, reserved_qty
           FROM inventory
          WHERE storeid = $1 AND productid = ANY($2::int[])
          ORDER BY productid ASC, storeid ASC
          FOR UPDATE`,
        [storeid, deltaProductIds],
      )
      for (const row of invRes.rows) {
        invMap.set(Number(row.productid), {
          on_hand_qty: Number(row.on_hand_qty),
          reserved_qty: Number(row.reserved_qty),
        })
      }
    }

    for (const item of deltaItems) {
      const { productid, product_name: productName, delta } = item
      const existing = invMap.get(productid)
      const currentOnHand = existing.on_hand_qty
      const currentReserved = existing.reserved_qty
      const newOnHand = currentOnHand + delta

      if (newOnHand < 0) {
        throw new HttpError(
          409,
          `商品「${productName}」調整後現有數量（${newOnHand}）不可為負數，請重新盤點`,
        )
      }
      if (newOnHand < currentReserved) {
        throw new HttpError(
          409,
          `商品「${productName}」調整後現有數量（${newOnHand}）無法低於已預扣數量（${currentReserved}）`,
        )
      }

      await client.query(
        'UPDATE inventory SET on_hand_qty = $1 WHERE storeid = $2 AND productid = $3',
        [newOnHand, storeid, productid],
      )

      // BR-013：寫入庫存異動紀錄 wh_log
      await client.query(
        `INSERT INTO wh_log (storeid, productid, employee_id, type, quantity, qty_after, source_type, source_id)
         VALUES ($1, $2, $3, 'adjustment', $4, $5, 'stocktake', $6)`,
        [storeid, productid, req.user.user_id, delta, newOnHand, stocktakeId],
      )
    }

    await client.query(
      `UPDATE stocktake
          SET status = 'approved', reviewed_by = $1, reviewed_at = now()
        WHERE stocktake_id = $2`,
      [req.user.user_id, stocktakeId],
    )

    return fetchStocktakeDetail(stocktakeId, client)
  })

  res.json(updated)
})

// POST /api/admin/stocktakes/:id/reject：管理員駁回盤點單（不調整庫存）
adminStocktakesRouter.post('/:id/reject', requireRole('admin'), async (req, res) => {
  const stocktakeId = parseId(req.params.id, '盤點單編號')

  const updated = await withTransaction(async (client) => {
    const stRes = await client.query(
      'SELECT stocktake_id, status FROM stocktake WHERE stocktake_id = $1 FOR UPDATE',
      [stocktakeId],
    )
    if (!stRes.rows.length) throw new HttpError(404, '找不到盤點單')
    if (stRes.rows[0].status !== 'pending') {
      throw new HttpError(409, '僅有待審核的盤點單可以駁回')
    }

    await client.query(
      `UPDATE stocktake
          SET status = 'rejected', reviewed_by = $1, reviewed_at = now()
        WHERE stocktake_id = $2`,
      [req.user.user_id, stocktakeId],
    )

    return fetchStocktakeDetail(stocktakeId, client)
  })

  res.json(updated)
})
