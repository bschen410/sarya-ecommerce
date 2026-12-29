import { Router } from 'express'
import { pool, withTransaction } from '../db.js'
import { HttpError } from '../errors.js'
import { requireRole } from '../middleware/auth.js'
import { parseId } from '../products.js'

export const adminWarehousesRouter = Router()

// 倉庫資料維護限系統管理員（WMS-F-001、WMBS-F-015、BR-020、WMBS-N-503）
adminWarehousesRouter.use(requireRole('admin'))

const VALID_STATUSES = ['active', 'disabled']
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const WAREHOUSE_SELECT = `
  SELECT w.storeid,
         w.name,
         w.address,
         w.phone,
         w.email,
         w.status,
         COALESCE(inv.sku_count, 0)::INT       AS sku_count,
         COALESCE(inv.total_on_hand, 0)::INT   AS total_on_hand,
         COALESCE(inv.total_reserved, 0)::INT  AS total_reserved,
         COALESCE(inv.total_available, 0)::INT AS total_available,
         COALESCE(emp.staff_count, 0)::INT     AS staff_count
    FROM warehouse w
    LEFT JOIN (
      SELECT storeid,
             COUNT(*) FILTER (WHERE on_hand_qty > 0)::INT AS sku_count,
             COALESCE(SUM(on_hand_qty), 0)::INT           AS total_on_hand,
             COALESCE(SUM(reserved_qty), 0)::INT          AS total_reserved,
             COALESCE(SUM(on_hand_qty - reserved_qty), 0)::INT AS total_available
        FROM inventory
       GROUP BY storeid
    ) inv ON inv.storeid = w.storeid
    LEFT JOIN (
      SELECT storeid, COUNT(*)::INT AS staff_count
        FROM employee
       WHERE storeid IS NOT NULL
       GROUP BY storeid
    ) emp ON emp.storeid = w.storeid`

function toWarehouse(row) {
  return {
    storeid: Number(row.storeid),
    name: row.name,
    address: row.address,
    phone: row.phone,
    email: row.email,
    status: row.status,
    sku_count: Number(row.sku_count),
    total_on_hand: Number(row.total_on_hand),
    total_reserved: Number(row.total_reserved),
    total_available: Number(row.total_available),
    staff_count: Number(row.staff_count),
  }
}

function optionalQuery(query, name) {
  const value = query[name]
  if (value === undefined) return null
  if (typeof value !== 'string' || value.includes('\0')) throw new HttpError(400, `${name} 格式錯誤`)
  return value.trim() || null
}

function parseOptionalText(value, label, maxLen) {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string' || value.includes('\0')) throw new HttpError(400, `${label}格式錯誤`)
  const trimmed = value.trim()
  if (!trimmed) return null
  if (maxLen && trimmed.length > maxLen) throw new HttpError(400, `${label}不可超過 ${maxLen} 字元`)
  return trimmed
}

function parseRequiredText(value, label, maxLen) {
  const parsed = parseOptionalText(value, label, maxLen)
  if (!parsed) throw new HttpError(400, `請輸入${label}`)
  return parsed
}

function parseEmail(value) {
  const parsed = parseOptionalText(value, 'Email', 255)
  if (!parsed) return null
  if (!EMAIL_RE.test(parsed)) throw new HttpError(400, 'Email 格式不正確')
  return parsed.toLowerCase()
}

function parseStatus(value, fallback = 'active') {
  if ((value === undefined || value === null || value === '') && fallback !== null) return fallback
  if (typeof value !== 'string' || !VALID_STATUSES.includes(value)) {
    throw new HttpError(400, '倉庫狀態必須是 active 或 disabled')
  }
  return value
}

function parseFullPayload(body = {}) {
  return {
    name: parseRequiredText(body.name, '倉庫名稱', 100),
    address: parseOptionalText(body.address, '地址', 255),
    phone: parseOptionalText(body.phone, '聯絡電話', 30),
    email: parseEmail(body.email),
    status: parseStatus(body.status, 'active'),
  }
}

async function findWarehouseById(client, storeid) {
  const { rows } = await client.query(`${WAREHOUSE_SELECT} WHERE w.storeid = $1`, [storeid])
  return rows.length ? toWarehouse(rows[0]) : null
}

// GET /api/admin/warehouses：倉庫列表（WMS-F-001）
adminWarehousesRouter.get('/', async (req, res) => {
  const keyword = optionalQuery(req.query, 'keyword')
  const terms = keyword
    ?.split(/\s+/)
    .map((term) => `%${term.replace(/[\\%_]/g, '\\$&')}%`)
  const status = optionalQuery(req.query, 'status')
  if (status !== null && !VALID_STATUSES.includes(status)) {
    throw new HttpError(400, 'status 必須是 active 或 disabled')
  }

  const { rows } = await pool.query(
    `${WAREHOUSE_SELECT}
      WHERE ($1::text[] IS NULL OR concat_ws(' ', w.name, w.address, w.phone, w.email) ILIKE ALL ($1::text[]))
        AND ($2::text IS NULL OR w.status = $2)
      ORDER BY w.storeid ASC`,
    [terms ?? null, status],
  )

  res.json({ warehouses: rows.map(toWarehouse) })
})

// GET /api/admin/warehouses/:id：單一倉庫
adminWarehousesRouter.get('/:id', async (req, res) => {
  const storeid = parseId(req.params.id, '倉庫編號')
  const warehouse = await findWarehouseById(pool, storeid)
  if (!warehouse) throw new HttpError(404, '找不到倉庫')
  res.json(warehouse)
})

// POST /api/admin/warehouses：新增倉庫（WMS-F-001）
adminWarehousesRouter.post('/', async (req, res) => {
  const data = parseFullPayload(req.body)
  const { rows } = await pool.query(
    `INSERT INTO warehouse (name, address, phone, email, status)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING storeid`,
    [data.name, data.address, data.phone, data.email, data.status],
  )
  const created = await findWarehouseById(pool, rows[0].storeid)
  res.status(201).json(created)
})

// PUT /api/admin/warehouses/:id：修改倉庫資料（WMS-F-001）
adminWarehousesRouter.put('/:id', async (req, res) => {
  const storeid = parseId(req.params.id, '倉庫編號')
  const data = parseFullPayload(req.body)
  const { rowCount } = await pool.query(
    `UPDATE warehouse
        SET name = $1, address = $2, phone = $3, email = $4, status = $5
      WHERE storeid = $6`,
    [data.name, data.address, data.phone, data.email, data.status, storeid],
  )
  if (!rowCount) throw new HttpError(404, '找不到倉庫')
  res.json(await findWarehouseById(pool, storeid))
})

// PATCH /api/admin/warehouses/:id：局部更新倉庫（含停用／啟用）
adminWarehousesRouter.patch('/:id', async (req, res) => {
  const storeid = parseId(req.params.id, '倉庫編號')
  const body = req.body ?? {}

  const updates = []
  const values = []
  const add = (col, val) => {
    values.push(val)
    updates.push(`${col} = $${values.length}`)
  }

  if ('name' in body) add('name', parseRequiredText(body.name, '倉庫名稱', 100))
  if ('address' in body) add('address', parseOptionalText(body.address, '地址', 255))
  if ('phone' in body) add('phone', parseOptionalText(body.phone, '聯絡電話', 30))
  if ('email' in body) add('email', parseEmail(body.email))
  if ('status' in body) add('status', parseStatus(body.status, null))

  if (!updates.length) throw new HttpError(400, '請提供要更新的欄位')

  values.push(storeid)
  const { rowCount } = await pool.query(
    `UPDATE warehouse SET ${updates.join(', ')} WHERE storeid = $${values.length}`,
    values,
  )
  if (!rowCount) throw new HttpError(404, '找不到倉庫')
  res.json(await findWarehouseById(pool, storeid))
})

// DELETE /api/admin/warehouses/:id：BR-020 有庫存、交易或關聯紀錄的倉庫不可刪除，回 409
adminWarehousesRouter.delete('/:id', async (req, res) => {
  const storeid = parseId(req.params.id, '倉庫編號')

  const outcome = await withTransaction(async (client) => {
    const existing = await client.query(
      'SELECT storeid FROM warehouse WHERE storeid = $1 FOR UPDATE',
      [storeid],
    )
    if (!existing.rows.length) throw new HttpError(404, '找不到倉庫')

    const { rows } = await client.query(
      `SELECT (
         EXISTS (SELECT 1 FROM inventory     WHERE storeid = $1) OR
         EXISTS (SELECT 1 FROM wh_log        WHERE storeid = $1) OR
         EXISTS (SELECT 1 FROM order_item    WHERE reserved_storeid = $1 OR ship_storeid = $1) OR
         EXISTS (SELECT 1 FROM shipment      WHERE storeid = $1) OR
         EXISTS (SELECT 1 FROM serial_number WHERE storeid = $1) OR
         EXISTS (SELECT 1 FROM stocktake     WHERE storeid = $1) OR
         EXISTS (SELECT 1 FROM storage_bin   WHERE storeid = $1) OR
         EXISTS (SELECT 1 FROM employee      WHERE storeid = $1)
       ) AS has_records`,
      [storeid],
    )

    if (rows[0].has_records) {
      return { blocked: true }
    }

    await client.query('DELETE FROM warehouse WHERE storeid = $1', [storeid])
    return { blocked: false }
  })

  if (outcome.blocked) {
    return res.status(409).json({
      code: 'BR-020',
      message: '此倉庫已有庫存、交易或關聯紀錄，不可刪除，請改為停用',
    })
  }

  res.json({ action: 'deleted', message: '倉庫已刪除', storeid })
})
