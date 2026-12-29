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

export const adminStorageBinsRouter = Router()

// 儲位維護與庫存儲位綁定限倉管人員與系統管理員（WMS-F-002、WMBS-N-503）
adminStorageBinsRouter.use(requireRole('warehouse'))

const MAX_PART_LEN = 10

function optionalQuery(query, name) {
  const value = query[name]
  if (value === undefined) return null
  if (typeof value !== 'string' || value.includes('\0')) {
    throw new HttpError(400, `${name} 格式錯誤`)
  }
  return value.trim() || null
}

function optionalIntQuery(query, name) {
  const raw = optionalQuery(query, name)
  if (raw === null) return null
  if (!/^\d+$/.test(raw) || Number(raw) > MAX_INT) {
    throw new HttpError(400, `${name} 格式錯誤`)
  }
  return Number(raw)
}

function parsePart(value, label) {
  if (typeof value !== 'string' || value.includes('\0')) {
    throw new HttpError(400, `${label}格式錯誤`)
  }
  const trimmed = value.trim()
  if (!trimmed) throw new HttpError(400, `請輸入${label}`)
  if (trimmed.length > MAX_PART_LEN) {
    throw new HttpError(400, `${label}不可超過 ${MAX_PART_LEN} 字元`)
  }
  return trimmed
}

function formatBinCode(zone, rowNo, level) {
  return `${zone}-${rowNo}-${level}`
}

function toBinRow(row) {
  return {
    bin_id: Number(row.bin_id),
    storeid: Number(row.storeid),
    warehouse_name: row.warehouse_name,
    warehouse_status: row.warehouse_status,
    zone: row.zone,
    row_no: row.row_no,
    level: row.level,
    code: formatBinCode(row.zone, row.row_no, row.level),
    assigned_count: Number(row.assigned_count ?? 0),
  }
}

const BIN_SELECT = `
  SELECT sb.bin_id,
         sb.storeid,
         w.name AS warehouse_name,
         w.status AS warehouse_status,
         sb.zone,
         sb.row_no,
         sb.level,
         COUNT(i.productid)::INT AS assigned_count
    FROM storage_bin sb
    JOIN warehouse w ON w.storeid = sb.storeid
    LEFT JOIN inventory i ON i.bin_id = sb.bin_id`

async function findBinById(client, binId) {
  const { rows } = await client.query(
    `${BIN_SELECT}
      WHERE sb.bin_id = $1
      GROUP BY sb.bin_id, w.name, w.status`,
    [binId],
  )
  return rows.length ? toBinRow(rows[0]) : null
}

// GET /api/admin/storage-bins：儲位列表查詢（WMS-F-002）
adminStorageBinsRouter.get('/', async (req, res) => {
  const requestedStoreid = optionalIntQuery(req.query, 'storeid')
  const { isAdmin, storeid: userStoreid, effectiveStoreid } = await resolveStoreidFilter(
    req.user,
    requestedStoreid,
  )

  const keyword = optionalQuery(req.query, 'keyword')
  const terms = keyword
    ?.split(/\s+/)
    .map((term) => `%${term.replace(/[\\%_]/g, '\\$&')}%`)

  const [binsResult, warehousesResult] = await Promise.all([
    pool.query(
      `${BIN_SELECT}
        WHERE ($1::int IS NULL OR sb.storeid = $1)
          AND ($2::text[] IS NULL OR concat_ws(' ', sb.zone, sb.row_no, sb.level, sb.zone || '-' || sb.row_no || '-' || sb.level, w.name) ILIKE ALL ($2::text[]))
        GROUP BY sb.bin_id, w.name, w.status
        ORDER BY sb.storeid ASC, sb.zone ASC, sb.row_no ASC, sb.level ASC, sb.bin_id ASC`,
      [effectiveStoreid, terms ?? null],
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
    warehouses: warehousesResult.rows.map((w) => ({
      storeid: Number(w.storeid),
      name: w.name,
      status: w.status,
    })),
    bins: binsResult.rows.map(toBinRow),
  })
})

// POST /api/admin/storage-bins：新增儲位（WMS-F-002）
adminStorageBinsRouter.post('/', async (req, res) => {
  const body = req.body ?? {}
  const scope = await getWarehouseScope(req.user)

  let targetStoreid
  if (body.storeid === undefined || body.storeid === null || body.storeid === '') {
    if (scope.isAdmin) {
      throw new HttpError(400, '請選擇所屬倉庫')
    }
    targetStoreid = scope.storeid
  } else {
    targetStoreid = parseId(body.storeid, '倉庫編號')
    await assertWarehouseAccess(req.user, targetStoreid)
  }

  const zone = parsePart(body.zone, '區域')
  const rowNo = parsePart(body.row_no, '排號')
  const level = parsePart(body.level, '層號')

  const whRes = await pool.query('SELECT storeid FROM warehouse WHERE storeid = $1', [
    targetStoreid,
  ])
  if (!whRes.rows.length) {
    throw new HttpError(404, '找不到倉庫')
  }

  let binId
  try {
    const { rows } = await pool.query(
      `INSERT INTO storage_bin (storeid, zone, row_no, level)
       VALUES ($1, $2, $3, $4)
       RETURNING bin_id`,
      [targetStoreid, zone, rowNo, level],
    )
    binId = rows[0].bin_id
  } catch (err) {
    if (err?.code === '23505') {
      throw new HttpError(409, '該倉庫已存在相同儲位編碼')
    }
    throw err
  }

  const created = await findBinById(pool, binId)
  res.status(201).json(created)
})

// PATCH /api/admin/storage-bins/inventory-bin：商品庫存綁定／解除儲位（WMS-F-002）
adminStorageBinsRouter.patch('/inventory-bin', async (req, res) => {
  const body = req.body ?? {}
  const scope = await getWarehouseScope(req.user)

  let targetStoreid
  if (body.storeid === undefined || body.storeid === null || body.storeid === '') {
    if (scope.isAdmin) {
      throw new HttpError(400, '請指定倉庫編號')
    }
    targetStoreid = scope.storeid
  } else {
    targetStoreid = parseId(body.storeid, '倉庫編號')
    await assertWarehouseAccess(req.user, targetStoreid)
  }

  const productid = parseId(body.productid, '商品編號')

  if (!('bin_id' in body)) {
    throw new HttpError(400, '請提供 bin_id（正整數或 null）')
  }

  let binId = null
  if (body.bin_id !== null && body.bin_id !== '') {
    binId = parseId(body.bin_id, '儲位編號')
  }

  const result = await withTransaction(async (client) => {
    const invRes = await client.query(
      `SELECT productid, storeid
         FROM inventory
        WHERE productid = $1 AND storeid = $2
        FOR UPDATE`,
      [productid, targetStoreid],
    )
    if (!invRes.rows.length) {
      throw new HttpError(404, '找不到該倉庫的商品庫存紀錄')
    }

    let binCode = null
    if (binId !== null) {
      const binRes = await client.query(
        'SELECT bin_id, storeid, zone, row_no, level FROM storage_bin WHERE bin_id = $1',
        [binId],
      )
      if (!binRes.rows.length) {
        throw new HttpError(404, '找不到指定的儲位')
      }
      if (Number(binRes.rows[0].storeid) !== targetStoreid) {
        throw new HttpError(409, '不可將商品綁定至其他倉庫的儲位')
      }
      binCode = formatBinCode(binRes.rows[0].zone, binRes.rows[0].row_no, binRes.rows[0].level)
    }

    await client.query(
      'UPDATE inventory SET bin_id = $1 WHERE productid = $2 AND storeid = $3',
      [binId, productid, targetStoreid],
    )

    return {
      productid,
      storeid: targetStoreid,
      bin_id: binId,
      bin_code: binCode,
    }
  })

  res.json(result)
})

// PATCH /api/admin/storage-bins/:id：修改儲位編碼（WMS-F-002）
adminStorageBinsRouter.patch('/:id', async (req, res) => {
  const binId = parseId(req.params.id, '儲位編號')
  const body = req.body ?? {}

  const existingRes = await pool.query(
    'SELECT bin_id, storeid, zone, row_no, level FROM storage_bin WHERE bin_id = $1',
    [binId],
  )
  if (!existingRes.rows.length) {
    throw new HttpError(404, '找不到儲位')
  }
  const existing = existingRes.rows[0]
  await assertWarehouseAccess(req.user, existing.storeid)

  const hasZone = 'zone' in body
  const hasRowNo = 'row_no' in body
  const hasLevel = 'level' in body
  if (!hasZone && !hasRowNo && !hasLevel) {
    throw new HttpError(400, '請提供要更新的儲位欄位')
  }

  const nextZone = hasZone ? parsePart(body.zone, '區域') : existing.zone
  const nextRowNo = hasRowNo ? parsePart(body.row_no, '排號') : existing.row_no
  const nextLevel = hasLevel ? parsePart(body.level, '層號') : existing.level

  try {
    await pool.query(
      `UPDATE storage_bin
          SET zone = $1, row_no = $2, level = $3
        WHERE bin_id = $4`,
      [nextZone, nextRowNo, nextLevel, binId],
    )
  } catch (err) {
    if (err?.code === '23505') {
      throw new HttpError(409, '該倉庫已存在相同儲位編碼')
    }
    throw err
  }

  res.json(await findBinById(pool, binId))
})

// DELETE /api/admin/storage-bins/:id：刪除儲位（WMS-F-002；已綁定庫存回 409）
adminStorageBinsRouter.delete('/:id', async (req, res) => {
  const binId = parseId(req.params.id, '儲位編號')

  await withTransaction(async (client) => {
    const existingRes = await client.query(
      'SELECT bin_id, storeid FROM storage_bin WHERE bin_id = $1 FOR UPDATE',
      [binId],
    )
    if (!existingRes.rows.length) {
      throw new HttpError(404, '找不到儲位')
    }

    await assertWarehouseAccess(req.user, existingRes.rows[0].storeid, client)

    const countRes = await client.query(
      'SELECT COUNT(*)::INT AS cnt FROM inventory WHERE bin_id = $1',
      [binId],
    )
    const assignedCount = Number(countRes.rows[0].cnt)
    if (assignedCount > 0) {
      throw new HttpError(409, `此儲位目前綁定 ${assignedCount} 筆商品庫存，請先解除綁定後再刪除`)
    }

    await client.query('DELETE FROM storage_bin WHERE bin_id = $1', [binId])
  })

  res.json({ action: 'deleted', message: '儲位已刪除', bin_id: binId })
})
