import { Router } from 'express'
import { pool, withTransaction } from '../db.js'
import { HttpError } from '../errors.js'
import { requireRole } from '../middleware/auth.js'
import { MAX_INT } from '../products.js'
import {
  assertWarehouseAccess,
  getWarehouseScope,
  resolveStoreidFilter,
} from '../warehouseAuth.js'

export const adminInboundRouter = Router()

// 進貨入庫與序號追蹤限倉管人員與系統管理員（WMS-F-004、WMS-F-007、WMS-F-009、BR-013）
adminInboundRouter.use(requireRole('warehouse'))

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
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    value = Number(value.trim())
  }
  if (!Number.isInteger(value) || value <= 0 || value > MAX_INT) {
    throw new HttpError(400, `${label}必須為正整數`)
  }
  return value
}

function parseOptionalPositiveInt(value, label) {
  if (value === undefined || value === null || value === '') return null
  return parsePositiveInt(value, label)
}

function parseSerialNumbers(raw, snRequired, quantity) {
  if (raw === undefined || raw === null) {
    if (snRequired) {
      throw new HttpError(400, '此商品需追蹤序號，請提供與進貨數量相符的序號清單')
    }
    return []
  }
  if (!Array.isArray(raw)) {
    throw new HttpError(400, 'serial_numbers 必須為陣列')
  }

  const normalized = []
  const seen = new Set()
  for (const item of raw) {
    if (typeof item !== 'string' || item.includes('\0')) {
      throw new HttpError(400, '序號格式錯誤，必須為文字')
    }
    const sn = item.trim()
    if (!sn) {
      throw new HttpError(400, '序號不可為空白')
    }
    if (sn.length > 100) {
      throw new HttpError(400, `序號長度不可超過 100 字元：${sn.slice(0, 20)}...`)
    }
    if (seen.has(sn)) {
      throw new HttpError(400, `序號清單內有重複序號：${sn}`)
    }
    seen.add(sn)
    normalized.push(sn)
  }

  if (!snRequired) {
    if (normalized.length > 0) {
      throw new HttpError(400, '此商品不需登錄序號')
    }
    return []
  }

  if (normalized.length !== quantity) {
    throw new HttpError(
      400,
      `需序號商品的序號數量（${normalized.length}）必須與進貨數量（${quantity}）完全相符`,
    )
  }

  return normalized
}

function toInboundLogRow(row) {
  return {
    log_id: Number(row.log_id),
    storeid: Number(row.storeid),
    warehouse_name: row.warehouse_name,
    productid: Number(row.productid),
    model: row.model,
    product_name: row.product_name,
    brand: row.brand,
    sn_required: Boolean(row.sn_required),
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

// GET /api/admin/inbound/meta：進貨表單所需的倉庫與商品選項
adminInboundRouter.get('/meta', async (req, res) => {
  const { isAdmin, storeid: userStoreid } = await getWarehouseScope(req.user)

  const [warehousesRes, productsRes] = await Promise.all([
    pool.query(
      `SELECT storeid, name, status
         FROM warehouse
        WHERE ($1::int IS NULL OR storeid = $1)
        ORDER BY storeid ASC`,
      [isAdmin ? null : userStoreid],
    ),
    pool.query(
      `SELECT productid, model, name, brand, category, status, sn_required
         FROM product
        ORDER BY productid ASC`,
    ),
  ])

  res.json({
    scope: { is_admin: isAdmin, storeid: userStoreid },
    warehouses: warehousesRes.rows.map((w) => ({
      storeid: Number(w.storeid),
      name: w.name,
      status: w.status,
    })),
    products: productsRes.rows.map((p) => ({
      productid: Number(p.productid),
      model: p.model,
      name: p.name,
      brand: p.brand,
      category: p.category,
      status: p.status,
      sn_required: Boolean(p.sn_required),
    })),
  })
})

// GET /api/admin/inbound：近期進貨入庫紀錄（wh_log: inbound / purchase）
adminInboundRouter.get('/', async (req, res) => {
  const requestedStoreid = optionalIntQuery(req.query, 'storeid')
  const { isAdmin, storeid: userStoreid, effectiveStoreid } = await resolveStoreidFilter(
    req.user,
    requestedStoreid,
  )

  const productid = optionalIntQuery(req.query, 'productid')
  const keyword = optionalQuery(req.query, 'keyword')
  const terms = keyword
    ?.split(/\s+/)
    .map((term) => `%${term.replace(/[\\%_]/g, '\\$&')}%`)
  const limitRaw = optionalIntQuery(req.query, 'limit')
  const limit = limitRaw === null ? 50 : Math.min(Math.max(limitRaw, 1), 200)

  const [recordsRes, warehousesRes] = await Promise.all([
    pool.query(
      `SELECT l.log_id,
              l.storeid,
              w.name AS warehouse_name,
              l.productid,
              p.model,
              p.name AS product_name,
              p.brand,
              p.sn_required,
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
        WHERE l.type = 'inbound'
          AND l.source_type = 'purchase'
          AND ($1::int IS NULL OR l.storeid = $1)
          AND ($2::int IS NULL OR l.productid = $2)
          AND ($3::text[] IS NULL OR concat_ws(' ', p.name, p.brand, p.model) ILIKE ALL ($3::text[]))
        ORDER BY l.logged_at DESC, l.log_id DESC
        LIMIT $4`,
      [effectiveStoreid, productid, terms ?? null, limit],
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
    records: recordsRes.rows.map(toInboundLogRow),
  })
})

// POST /api/admin/inbound：登錄進貨入庫、自動建 inventory、寫 wh_log、登錄序號（WMS-F-009, WMS-F-004, BR-013）
adminInboundRouter.post('/', async (req, res) => {
  const storeid = parsePositiveInt(req.body?.storeid, '倉庫編號')
  const productid = parsePositiveInt(req.body?.productid, '商品編號')
  const quantity = parsePositiveInt(req.body?.quantity, '進貨數量')
  const sourceId = parseOptionalPositiveInt(req.body?.source_id, '進貨單號')

  const result = await withTransaction(async (client) => {
    // 倉管只能操作所屬倉庫，管理員可跨倉
    await assertWarehouseAccess(req.user, storeid, client)

    const whRes = await client.query(
      'SELECT storeid, name, status FROM warehouse WHERE storeid = $1',
      [storeid],
    )
    if (!whRes.rows.length) throw new HttpError(404, '找不到指定倉庫')
    const warehouse = whRes.rows[0]
    if (warehouse.status !== 'active') {
      throw new HttpError(409, '已停用的倉庫不可辦理進貨入庫')
    }

    const prodRes = await client.query(
      'SELECT productid, model, name, brand, sn_required, status FROM product WHERE productid = $1',
      [productid],
    )
    if (!prodRes.rows.length) throw new HttpError(404, '找不到指定商品')
    const product = prodRes.rows[0]

    const serialNumbers = parseSerialNumbers(
      req.body?.serial_numbers,
      Boolean(product.sn_required),
      quantity,
    )

    // 鎖定 inventory 依 (productid, storeid) 順序；若尚無該列則先建立再鎖定
    await client.query(
      `INSERT INTO inventory (productid, storeid, on_hand_qty, reserved_qty)
       VALUES ($1, $2, 0, 0)
       ON CONFLICT (productid, storeid) DO NOTHING`,
      [productid, storeid],
    )
    await client.query(
      `SELECT on_hand_qty, reserved_qty
         FROM inventory
        WHERE productid = $1 AND storeid = $2
        FOR UPDATE`,
      [productid, storeid],
    )

    // 檢查序號全域唯一性（BR-001）
    if (serialNumbers.length > 0) {
      const dupRes = await client.query(
        'SELECT sn FROM serial_number WHERE sn = ANY($1::text[])',
        [serialNumbers],
      )
      if (dupRes.rows.length > 0) {
        const dupList = dupRes.rows.map((r) => r.sn).join('、')
        throw new HttpError(409, `序號已存在，不可重複登錄：${dupList}`)
      }
    }

    const invUpdate = await client.query(
      `UPDATE inventory
          SET on_hand_qty = on_hand_qty + $3
        WHERE productid = $1 AND storeid = $2
        RETURNING productid, storeid, on_hand_qty, reserved_qty`,
      [productid, storeid, quantity],
    )
    const inv = invUpdate.rows[0]

    const logRes = await client.query(
      `INSERT INTO wh_log (storeid, productid, employee_id, type, quantity, qty_after, source_type, source_id)
       VALUES ($1, $2, $3, 'inbound', $4, $5, 'purchase', $6)
       RETURNING log_id, storeid, productid, employee_id, type, quantity, qty_after, source_type, source_id, logged_at`,
      [storeid, productid, req.user.user_id, quantity, inv.on_hand_qty, sourceId],
    )
    const log = logRes.rows[0]

    if (serialNumbers.length > 0) {
      try {
        await client.query(
          `INSERT INTO serial_number (productid, sn, storeid, orderid, line_no, status)
           SELECT $1, sn, $2, NULL, NULL, 'in_stock'
             FROM unnest($3::text[]) AS sn`,
          [productid, storeid, serialNumbers],
        )
      } catch (err) {
        if (err.code === '23505') {
          throw new HttpError(409, '部分序號已被同時登錄，請重新確認後再試')
        }
        throw err
      }
    }

    return {
      log: {
        log_id: Number(log.log_id),
        storeid: Number(log.storeid),
        warehouse_name: warehouse.name,
        productid: Number(log.productid),
        model: product.model,
        product_name: product.name,
        brand: product.brand,
        sn_required: Boolean(product.sn_required),
        employee_id: Number(log.employee_id),
        employee_name: req.user.name,
        type: log.type,
        quantity: Number(log.quantity),
        qty_after: Number(log.qty_after),
        source_type: log.source_type,
        source_id: log.source_id === null ? null : Number(log.source_id),
        logged_at: log.logged_at,
      },
      inventory: {
        productid: Number(inv.productid),
        storeid: Number(inv.storeid),
        on_hand_qty: Number(inv.on_hand_qty),
        reserved_qty: Number(inv.reserved_qty),
        available_qty: Number(inv.on_hand_qty) - Number(inv.reserved_qty),
      },
      serial_numbers: serialNumbers,
    }
  })

  res.status(201).json(result)
})

// GET /api/admin/inbound/serials/:sn：依序號查詢進銷紀錄（WMS-F-007）
adminInboundRouter.get('/serials/:sn', async (req, res) => {
  const rawSn = req.params.sn
  if (typeof rawSn !== 'string' || rawSn.includes('\0')) {
    throw new HttpError(400, '序號格式錯誤')
  }
  const sn = rawSn.trim()
  if (!sn || sn.length > 100) {
    throw new HttpError(400, '序號格式錯誤')
  }

  const scope = await getWarehouseScope(req.user)

  const snRes = await pool.query(
    `SELECT s.productid,
            s.sn,
            s.storeid,
            s.orderid,
            s.line_no,
            s.status,
            p.model,
            p.name AS product_name,
            p.brand,
            p.category,
            p.sn_required,
            w.name AS warehouse_name,
            o.order_time,
            o.status AS order_status,
            oi.reserved_storeid,
            oi.ship_storeid,
            sw.name AS ship_warehouse_name,
            oi.unit_price,
            oi.quantity AS order_item_qty,
            oi.item_subtotal,
            sh.carrier,
            sh.tracking_no,
            sh.shipped_at
       FROM serial_number s
       JOIN product p ON p.productid = s.productid
       LEFT JOIN warehouse w ON w.storeid = s.storeid
       LEFT JOIN orders o ON o.orderid = s.orderid
       LEFT JOIN order_item oi ON oi.orderid = s.orderid AND oi.line_no = s.line_no
       LEFT JOIN warehouse sw ON sw.storeid = oi.ship_storeid
       LEFT JOIN shipment sh ON sh.orderid = s.orderid AND sh.storeid = oi.ship_storeid
      WHERE s.sn = $1`,
    [sn],
  )

  if (!snRes.rows.length) {
    throw new HttpError(404, '找不到此序號')
  }

  const row = snRes.rows[0]

  // 倉管人員只能查詢所屬倉庫的序號（在庫看 storeid，售出看出貨/預扣倉）
  if (!scope.isAdmin) {
    if (row.status === 'in_stock' && Number(row.storeid) !== scope.storeid) {
      throw new HttpError(403, '倉管人員僅能查詢所屬倉庫的序號紀錄')
    }
    if (
      row.status === 'sold' &&
      Number(row.ship_storeid) !== scope.storeid &&
      Number(row.reserved_storeid) !== scope.storeid
    ) {
      throw new HttpError(403, '倉管人員僅能查詢所屬倉庫的序號紀錄')
    }
  }

  const logsRes = await pool.query(
    `SELECT l.log_id,
            l.storeid,
            w.name AS warehouse_name,
            l.productid,
            p.model,
            p.name AS product_name,
            p.brand,
            p.sn_required,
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
    [row.productid, scope.isAdmin ? null : scope.storeid],
  )

  res.json({
    serial: {
      sn: row.sn,
      productid: Number(row.productid),
      model: row.model,
      product_name: row.product_name,
      brand: row.brand,
      category: row.category,
      sn_required: Boolean(row.sn_required),
      status: row.status,
      storeid: row.storeid === null ? null : Number(row.storeid),
      warehouse_name: row.warehouse_name ?? null,
      orderid: row.orderid === null ? null : Number(row.orderid),
      line_no: row.line_no === null ? null : Number(row.line_no),
    },
    order: row.orderid
      ? {
          orderid: Number(row.orderid),
          line_no: Number(row.line_no),
          order_time: row.order_time,
          status: row.order_status,
          ship_storeid: row.ship_storeid === null ? null : Number(row.ship_storeid),
          ship_warehouse_name: row.ship_warehouse_name ?? null,
          unit_price: row.unit_price === null ? null : Number(row.unit_price),
          quantity: row.order_item_qty === null ? null : Number(row.order_item_qty),
          item_subtotal: row.item_subtotal === null ? null : Number(row.item_subtotal),
          carrier: row.carrier ?? null,
          tracking_no: row.tracking_no ?? null,
          shipped_at: row.shipped_at ?? null,
        }
      : null,
    logs: logsRes.rows.map(toInboundLogRow),
  })
})
