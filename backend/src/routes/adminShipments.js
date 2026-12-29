import { Router } from 'express'
import { pool, withTransaction } from '../db.js'
import { HttpError } from '../errors.js'
import { requireRole } from '../middleware/auth.js'
import { MAX_INT } from '../products.js'
import { assertWarehouseAccess, getWarehouseScope, resolveStoreidFilter } from '../warehouseAuth.js'

export const adminShipmentsRouter = Router()

// 揀貨單與出貨作業限倉管人員與系統管理員（WMS-F-005、WMS-F-007、PLS-F-005、WMBS-F-016、WMBS-N-503）
adminShipmentsRouter.use(requireRole('warehouse'))

function optionalQuery(query, name) {
  const value = query[name]
  if (value === undefined) return null
  if (typeof value !== 'string' || value.includes('\0')) throw new HttpError(400, `${name} 格式錯誤`)
  return value.trim() || null
}

function optionalIntQuery(query, name) {
  const raw = optionalQuery(query, name)
  if (raw === null) return null
  if (!/^\d+$/.test(raw) || Number(raw) > MAX_INT || Number(raw) < 1) {
    throw new HttpError(400, `${name} 格式錯誤`)
  }
  return Number(raw)
}

function parsePositiveInt(value, label) {
  const num = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value.trim()) : NaN
  if (!Number.isInteger(num) || num < 1 || num > MAX_INT) {
    throw new HttpError(400, `${label}格式錯誤`)
  }
  return num
}

function parseRequiredString(value, label, maxLen) {
  if (typeof value !== 'string' || value.includes('\0')) {
    throw new HttpError(400, `請填寫${label}`)
  }
  const trimmed = value.trim()
  if (!trimmed) throw new HttpError(400, `請填寫${label}`)
  if (trimmed.length > maxLen) throw new HttpError(400, `${label}長度不可超過 ${maxLen} 字`)
  return trimmed
}

function formatBinCode(zone, rowNo, level) {
  if (!zone && !rowNo && !level) return null
  return `${zone}-${rowNo}-${level}`
}

function parseSerialInputs(rawSerials) {
  if (rawSerials === undefined || rawSerials === null) return new Map()
  if (!Array.isArray(rawSerials)) {
    throw new HttpError(400, '序號資料格式錯誤')
  }

  const byLine = new Map()
  const seen = new Set()

  for (const entry of rawSerials) {
    if (!entry || typeof entry !== 'object') {
      throw new HttpError(400, '序號資料格式錯誤')
    }
    const lineNo = parsePositiveInt(entry.line_no, '明細項次')
    if (!Array.isArray(entry.sns)) {
      throw new HttpError(400, `第 ${lineNo} 項的序號必須為陣列`)
    }
    if (byLine.has(lineNo)) {
      throw new HttpError(400, `第 ${lineNo} 項的序號重複提交`)
    }
    const cleaned = []
    for (const rawSn of entry.sns) {
      if (typeof rawSn !== 'string' || rawSn.includes('\0')) {
        throw new HttpError(400, `第 ${lineNo} 項包含無效序號`)
      }
      const sn = rawSn.trim()
      if (!sn) {
        throw new HttpError(400, `第 ${lineNo} 項包含空白序號`)
      }
      if (sn.length > 100) {
        throw new HttpError(400, `序號長度不可超過 100 字`)
      }
      if (seen.has(sn)) {
        throw new HttpError(400, `序號「${sn}」重複填寫`)
      }
      seen.add(sn)
      cleaned.push(sn)
    }
    byLine.set(lineNo, cleaned)
  }

  return byLine
}

async function fetchScopedWarehouses(isAdmin, userStoreid) {
  const { rows } = await pool.query(
    `SELECT storeid, name, status
       FROM warehouse
      WHERE ($1::int IS NULL OR storeid = $1)
      ORDER BY storeid ASC`,
    [isAdmin ? null : userStoreid],
  )
  return rows.map((w) => ({
    storeid: Number(w.storeid),
    name: w.name,
    status: w.status,
  }))
}

// GET /api/admin/shipments/picking-lists：依 processing 訂單產生揀貨單（WMS-F-005、WMBS-F-016）
adminShipmentsRouter.get('/picking-lists', async (req, res) => {
  const requestedStoreid = optionalIntQuery(req.query, 'storeid')
  const orderid = optionalIntQuery(req.query, 'orderid')
  const { isAdmin, storeid: userStoreid, effectiveStoreid } = await resolveStoreidFilter(
    req.user,
    requestedStoreid,
  )

  const [rowsResult, warehouses] = await Promise.all([
    pool.query(
      `SELECT o.orderid,
              o.order_time,
              o.status,
              o.recipient,
              o.recv_phone,
              o.ship_address,
              o.ship_method,
              u.name AS customer_name,
              oi.line_no,
              oi.productid,
              p.model,
              oi.product_name,
              oi.quantity,
              p.sn_required,
              oi.reserved_storeid AS storeid,
              w.name AS warehouse_name,
              i.bin_id,
              sb.zone,
              sb.row_no,
              sb.level,
              (SELECT COUNT(*)::int FROM order_item oi_all WHERE oi_all.orderid = o.orderid) AS total_item_count,
              (SELECT COUNT(*)::int
                 FROM order_item oi_other
                WHERE oi_other.orderid = o.orderid
                  AND oi_other.ship_storeid IS NULL
                  AND oi_other.reserved_storeid <> oi.reserved_storeid) AS remaining_other_warehouse_items
         FROM orders o
         JOIN order_item oi ON oi.orderid = o.orderid
         JOIN product p ON p.productid = oi.productid
         JOIN warehouse w ON w.storeid = oi.reserved_storeid
         JOIN users u ON u.user_id = o.customer_id
         LEFT JOIN inventory i ON i.productid = oi.productid AND i.storeid = oi.reserved_storeid
         LEFT JOIN storage_bin sb ON sb.bin_id = i.bin_id
        WHERE o.status = 'processing'
          AND oi.ship_storeid IS NULL
          AND ($1::int IS NULL OR oi.reserved_storeid = $1)
          AND ($2::int IS NULL OR o.orderid = $2)
        ORDER BY o.order_time ASC, o.orderid ASC, oi.reserved_storeid ASC, oi.line_no ASC`,
      [effectiveStoreid, orderid],
    ),
    fetchScopedWarehouses(isAdmin, userStoreid),
  ])

  const rows = rowsResult.rows

  // 一次查詢所有 sn_required 明細在對應倉庫的可用在庫序號
  const snPairs = []
  const snPairKeys = new Set()
  for (const row of rows) {
    if (!row.sn_required) continue
    const key = `${row.productid}:${row.storeid}`
    if (snPairKeys.has(key)) continue
    snPairKeys.add(key)
    snPairs.push({ productid: Number(row.productid), storeid: Number(row.storeid) })
  }

  const serialsByKey = new Map()
  if (snPairs.length) {
    const productIds = snPairs.map((p) => p.productid)
    const storeIds = snPairs.map((p) => p.storeid)
    const serialRes = await pool.query(
      `SELECT s.productid, s.storeid, s.sn
         FROM serial_number s
         JOIN unnest($1::int[], $2::int[]) AS pairs(productid, storeid)
           ON s.productid = pairs.productid AND s.storeid = pairs.storeid
        WHERE s.status = 'in_stock'
        ORDER BY s.productid ASC, s.storeid ASC, s.sn ASC`,
      [productIds, storeIds],
    )
    for (const s of serialRes.rows) {
      const key = `${s.productid}:${s.storeid}`
      if (!serialsByKey.has(key)) serialsByKey.set(key, [])
      serialsByKey.get(key).push(s.sn)
    }
  }

  // 依 (orderid, storeid) 分組為揀貨單
  const groupMap = new Map()
  for (const row of rows) {
    const key = `${row.orderid}:${row.storeid}`
    const binCode = formatBinCode(row.zone, row.row_no, row.level)
    if (!groupMap.has(key)) {
      const otherCount = Number(row.remaining_other_warehouse_items)
      groupMap.set(key, {
        orderid: Number(row.orderid),
        order_time: row.order_time,
        status: row.status,
        customer_name: row.customer_name,
        recipient: row.recipient,
        recv_phone: row.recv_phone,
        ship_address: row.ship_address,
        ship_method: row.ship_method,
        storeid: Number(row.storeid),
        warehouse_name: row.warehouse_name,
        total_item_count: Number(row.total_item_count),
        remaining_other_warehouse_items: otherCount,
        is_split_order: otherCount > 0,
        items: [],
      })
    }

    const snKey = `${row.productid}:${row.storeid}`
    groupMap.get(key).items.push({
      line_no: Number(row.line_no),
      productid: Number(row.productid),
      model: row.model,
      product_name: row.product_name,
      quantity: Number(row.quantity),
      sn_required: Boolean(row.sn_required),
      bin_id: row.bin_id === null ? null : Number(row.bin_id),
      bin_code: binCode,
      storage_bin: binCode,
      available_serials: row.sn_required ? (serialsByKey.get(snKey) ?? []) : [],
    })
  }

  res.json({
    scope: { is_admin: isAdmin, storeid: userStoreid },
    warehouses,
    picking_lists: Array.from(groupMap.values()),
  })
})

// GET /api/admin/shipments：已出貨紀錄列表（依倉庫範圍過濾）
adminShipmentsRouter.get('/', async (req, res) => {
  const requestedStoreid = optionalIntQuery(req.query, 'storeid')
  const orderid = optionalIntQuery(req.query, 'orderid')
  const limitRaw = optionalIntQuery(req.query, 'limit')
  const limit = limitRaw === null ? 100 : Math.min(limitRaw, 500)

  const { isAdmin, storeid: userStoreid, effectiveStoreid } = await resolveStoreidFilter(
    req.user,
    requestedStoreid,
  )

  const [shipmentsRes, warehouses] = await Promise.all([
    pool.query(
      `SELECT sh.shipment_id,
              sh.orderid,
              sh.storeid,
              w.name AS warehouse_name,
              sh.carrier,
              sh.tracking_no,
              sh.employee_id,
              u.name AS employee_name,
              sh.shipped_at,
              sh.delivered_at,
              o.status AS order_status,
              o.recipient,
              o.ship_method,
              (SELECT COALESCE(SUM(oi.quantity), 0)::int
                 FROM order_item oi
                WHERE oi.orderid = sh.orderid AND oi.ship_storeid = sh.storeid) AS item_count
         FROM shipment sh
         JOIN warehouse w ON w.storeid = sh.storeid
         JOIN users u ON u.user_id = sh.employee_id
         JOIN orders o ON o.orderid = sh.orderid
        WHERE ($1::int IS NULL OR sh.storeid = $1)
          AND ($2::int IS NULL OR sh.orderid = $2)
        ORDER BY sh.shipped_at DESC, sh.shipment_id DESC
        LIMIT $3`,
      [effectiveStoreid, orderid, limit],
    ),
    fetchScopedWarehouses(isAdmin, userStoreid),
  ])

  const shipments = shipmentsRes.rows.map((row) => ({
    shipment_id: Number(row.shipment_id),
    orderid: Number(row.orderid),
    storeid: Number(row.storeid),
    warehouse_name: row.warehouse_name,
    carrier: row.carrier,
    tracking_no: row.tracking_no,
    employee_id: Number(row.employee_id),
    employee_name: row.employee_name,
    shipped_at: row.shipped_at,
    delivered_at: row.delivered_at,
    order_status: row.order_status,
    recipient: row.recipient,
    ship_method: row.ship_method,
    item_count: Number(row.item_count),
    items: [],
  }))

  // 一次載入出貨明細與對應的已售出序號
  if (shipments.length) {
    const orderIds = shipments.map((s) => s.orderid)
    const storeIds = shipments.map((s) => s.storeid)
    const [itemsRes, serialsRes] = await Promise.all([
      pool.query(
        `SELECT oi.orderid, oi.ship_storeid AS storeid, oi.line_no, oi.productid, oi.product_name, oi.quantity
           FROM order_item oi
           JOIN unnest($1::int[], $2::int[]) AS pairs(orderid, storeid)
             ON oi.orderid = pairs.orderid AND oi.ship_storeid = pairs.storeid
          ORDER BY oi.orderid ASC, oi.ship_storeid ASC, oi.line_no ASC`,
        [orderIds, storeIds],
      ),
      pool.query(
        `SELECT sn.orderid, sn.line_no, sn.sn
           FROM serial_number sn
          WHERE sn.orderid = ANY($1::int[]) AND sn.status = 'sold'
          ORDER BY sn.orderid ASC, sn.line_no ASC, sn.sn ASC`,
        [[...new Set(orderIds)]],
      ),
    ])

    const snsByOrderLine = new Map()
    for (const s of serialsRes.rows) {
      const key = `${s.orderid}:${s.line_no}`
      if (!snsByOrderLine.has(key)) snsByOrderLine.set(key, [])
      snsByOrderLine.get(key).push(s.sn)
    }

    const shipmentByKey = new Map(shipments.map((s) => [`${s.orderid}:${s.storeid}`, s]))
    for (const item of itemsRes.rows) {
      const target = shipmentByKey.get(`${item.orderid}:${item.storeid}`)
      if (!target) continue
      target.items.push({
        line_no: Number(item.line_no),
        productid: Number(item.productid),
        product_name: item.product_name,
        quantity: Number(item.quantity),
        serials: snsByOrderLine.get(`${item.orderid}:${item.line_no}`) ?? [],
      })
    }
  }

  res.json({
    scope: { is_admin: isAdmin, storeid: userStoreid },
    warehouses,
    shipments,
  })
})

// POST /api/admin/shipments：確認出貨（同一交易內完成預扣轉實扣、wh_log、序號 sold、shipment、狀態更新）
adminShipmentsRouter.post('/', async (req, res) => {
  const orderid = parsePositiveInt(req.body?.orderid, '訂單編號')
  const carrier = parseRequiredString(req.body?.carrier, '物流商', 50)
  const trackingNo = parseRequiredString(req.body?.tracking_no, '追蹤單號', 50)
  const serialInputs = parseSerialInputs(req.body?.serials)

  const scope = await getWarehouseScope(req.user)
  let storeid
  if (req.body?.storeid === undefined || req.body?.storeid === null || req.body?.storeid === '') {
    if (scope.isAdmin) {
      throw new HttpError(400, '請指定出貨倉庫')
    }
    storeid = scope.storeid
  } else {
    storeid = parsePositiveInt(req.body.storeid, '倉庫編號')
    await assertWarehouseAccess(req.user, storeid)
  }

  const employeeId = req.user.user_id

  const result = await withTransaction(async (client) => {
    // 1. 鎖定 orders，避免併發狀態變更或雙重出貨
    const orderRes = await client.query(
      'SELECT orderid, status FROM orders WHERE orderid = $1 FOR UPDATE',
      [orderid],
    )
    if (!orderRes.rows.length) {
      throw new HttpError(404, '找不到訂單')
    }
    const order = orderRes.rows[0]
    if (order.status !== 'processing') {
      throw new HttpError(409, '只有處理中（processing）的訂單可以出貨')
    }

    // 2. 取得此倉庫負責且尚未出貨的明細
    const itemsRes = await client.query(
      `SELECT oi.line_no, oi.productid, oi.product_name, oi.quantity, p.sn_required
         FROM order_item oi
         JOIN product p ON p.productid = oi.productid
        WHERE oi.orderid = $1
          AND oi.reserved_storeid = $2
          AND oi.ship_storeid IS NULL
        ORDER BY oi.line_no ASC`,
      [orderid, storeid],
    )
    const items = itemsRes.rows.map((row) => ({
      line_no: Number(row.line_no),
      productid: Number(row.productid),
      product_name: row.product_name,
      quantity: Number(row.quantity),
      sn_required: Boolean(row.sn_required),
    }))

    if (!items.length) {
      const existingShipment = await client.query(
        'SELECT 1 FROM shipment WHERE orderid = $1 AND storeid = $2',
        [orderid, storeid],
      )
      if (existingShipment.rows.length) {
        throw new HttpError(409, '此倉庫已完成該訂單的出貨作業')
      }
      throw new HttpError(409, '此倉庫在此訂單沒有待出貨明細')
    }

    // 3. 驗證序號輸入（僅允許本倉庫未出貨明細）
    const lineNosSet = new Set(items.map((item) => item.line_no))
    for (const lineNo of serialInputs.keys()) {
      if (!lineNosSet.has(lineNo)) {
        throw new HttpError(400, `第 ${lineNo} 項不屬於此倉庫的待出貨明細`)
      }
    }

    const snAssignments = [] // { line_no, productid, sns }
    const allSubmittedSns = []
    for (const item of items) {
      const provided = serialInputs.get(item.line_no) ?? []
      if (item.sn_required) {
        if (provided.length !== item.quantity) {
          throw new HttpError(
            400,
            `商品「${item.product_name}」（第 ${item.line_no} 項）需要 ${item.quantity} 組序號，目前提供 ${provided.length} 組`,
          )
        }
        snAssignments.push({
          line_no: item.line_no,
          productid: item.productid,
          product_name: item.product_name,
          sns: provided,
        })
        allSubmittedSns.push(...provided)
      } else if (provided.length > 0) {
        throw new HttpError(400, `商品「${item.product_name}」（第 ${item.line_no} 項）不需要填寫序號`)
      }
    }

    // 4. 鎖定並驗證所有序號皆存在、屬於對應商品、in_stock 且在該倉庫（BR-017）
    if (allSubmittedSns.length) {
      const sortedSns = [...allSubmittedSns].sort()
      const serialRowsRes = await client.query(
        `SELECT productid, sn, storeid, status
           FROM serial_number
          WHERE sn = ANY($1::text[])
          ORDER BY sn ASC
          FOR UPDATE`,
        [sortedSns],
      )
      const serialMap = new Map(serialRowsRes.rows.map((r) => [r.sn, r]))

      for (const assignment of snAssignments) {
        for (const sn of assignment.sns) {
          const found = serialMap.get(sn)
          if (!found) {
            throw new HttpError(409, `找不到序號「${sn}」`)
          }
          if (Number(found.productid) !== assignment.productid) {
            throw new HttpError(409, `序號「${sn}」不屬於商品「${assignment.product_name}」`)
          }
          if (found.status !== 'in_stock') {
            throw new HttpError(409, `序號「${sn}」已售出，無法重複出貨`)
          }
          if (Number(found.storeid) !== storeid) {
            throw new HttpError(409, `序號「${sn}」不在目前出貨倉庫`)
          }
        }
      }
    }

    // 5. 彙整本倉庫需扣減的各商品數量，依 (productid, storeid) 順序鎖定 inventory（避免 deadlock）
    const qtyByProduct = new Map()
    for (const item of items) {
      qtyByProduct.set(item.productid, (qtyByProduct.get(item.productid) ?? 0) + item.quantity)
    }
    const sortedProductIds = Array.from(qtyByProduct.keys()).sort((a, b) => a - b)

    const invLockRes = await client.query(
      `SELECT productid, storeid, on_hand_qty, reserved_qty
         FROM inventory
        WHERE storeid = $1 AND productid = ANY($2::int[])
        ORDER BY productid ASC, storeid ASC
        FOR UPDATE`,
      [storeid, sortedProductIds],
    )
    const invMap = new Map(invLockRes.rows.map((r) => [Number(r.productid), r]))

    for (const productid of sortedProductIds) {
      const qty = qtyByProduct.get(productid)
      const inv = invMap.get(productid)
      if (!inv || Number(inv.on_hand_qty) < qty || Number(inv.reserved_qty) < qty) {
        throw new HttpError(409, `商品 #${productid} 在倉庫 #${storeid} 的庫存或預扣數量不足，無法出貨`)
      }

      const updateInvRes = await client.query(
        `UPDATE inventory
            SET on_hand_qty = on_hand_qty - $3,
                reserved_qty = reserved_qty - $3
          WHERE productid = $1
            AND storeid = $2
            AND on_hand_qty >= $3
            AND reserved_qty >= $3
         RETURNING on_hand_qty`,
        [productid, storeid, qty],
      )
      if (updateInvRes.rowCount !== 1) {
        throw new HttpError(409, `商品 #${productid} 扣減庫存失敗，請重新確認庫存`)
      }
      const qtyAfter = Number(updateInvRes.rows[0].on_hand_qty)

      // BR-013：每次 on_hand_qty 變動皆須寫入 wh_log
      await client.query(
        `INSERT INTO wh_log (storeid, productid, employee_id, type, quantity, qty_after, source_type, source_id)
         VALUES ($1, $2, $3, 'outbound', $4, $5, 'order', $6)`,
        [storeid, productid, employeeId, -qty, qtyAfter, orderid],
      )
    }

    // 6. 將對應序號改為 sold（BR-017）
    for (const assignment of snAssignments) {
      const updateSnRes = await client.query(
        `UPDATE serial_number
            SET status = 'sold',
                storeid = NULL,
                orderid = $1,
                line_no = $2
          WHERE productid = $3
            AND sn = ANY($4::text[])
            AND status = 'in_stock'
            AND storeid = $5`,
        [orderid, assignment.line_no, assignment.productid, assignment.sns, storeid],
      )
      if (updateSnRes.rowCount !== assignment.sns.length) {
        throw new HttpError(409, `更新商品「${assignment.product_name}」序號狀態失敗`)
      }
    }

    // 7. 更新 order_item.ship_storeid
    const updateItemRes = await client.query(
      `UPDATE order_item
          SET ship_storeid = $2
        WHERE orderid = $1
          AND reserved_storeid = $2
          AND ship_storeid IS NULL`,
      [orderid, storeid],
    )
    if (updateItemRes.rowCount !== items.length) {
      throw new HttpError(409, '更新訂單明細出貨倉庫失敗，請重試')
    }

    // 8. 建立 shipment 紀錄；處理 (orderid, storeid) 與 (carrier, tracking_no) 唯一約束
    let shipmentRow
    try {
      const shipmentRes = await client.query(
        `INSERT INTO shipment (orderid, storeid, carrier, tracking_no, employee_id)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING shipment_id, orderid, storeid, carrier, tracking_no, employee_id, shipped_at, delivered_at`,
        [orderid, storeid, carrier, trackingNo, employeeId],
      )
      shipmentRow = shipmentRes.rows[0]
    } catch (err) {
      if (err.code === '23505') {
        if (err.constraint?.includes('carrier')) {
          throw new HttpError(409, '物流商與追蹤單號已存在，請確認後重試')
        }
        throw new HttpError(409, '此倉庫已完成該訂單的出貨作業')
      }
      throw err
    }

    // 9. 檢查整張訂單是否所有明細都已出貨；是則轉為 shipping 並寫入 order_log（BR-010）
    const remainingRes = await client.query(
      'SELECT COUNT(*)::int AS remaining FROM order_item WHERE orderid = $1 AND ship_storeid IS NULL',
      [orderid],
    )
    const remainingUnshipped = Number(remainingRes.rows[0].remaining)
    let orderStatus = order.status

    if (remainingUnshipped === 0) {
      await client.query("UPDATE orders SET status = 'shipping' WHERE orderid = $1", [orderid])
      await client.query(
        "INSERT INTO order_log (orderid, employee_id, old_status, new_status) VALUES ($1, $2, 'processing', 'shipping')",
        [orderid, employeeId],
      )
      orderStatus = 'shipping'
    }

    return {
      shipment: {
        shipment_id: Number(shipmentRow.shipment_id),
        orderid: Number(shipmentRow.orderid),
        storeid: Number(shipmentRow.storeid),
        carrier: shipmentRow.carrier,
        tracking_no: shipmentRow.tracking_no,
        employee_id: Number(shipmentRow.employee_id),
        shipped_at: shipmentRow.shipped_at,
        delivered_at: shipmentRow.delivered_at,
      },
      order_status: orderStatus,
      remaining_unshipped_items: remainingUnshipped,
      shipped_line_nos: items.map((item) => item.line_no),
    }
  })

  res.status(201).json(result)
})
