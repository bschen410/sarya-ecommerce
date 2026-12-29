import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { app } from '../src/app.js'
import { pool } from '../src/db.js'
import { signToken } from '../src/middleware/auth.js'

const adminToken = () => signToken(1)
const salesToken = () => signToken(2)
const whTpeToken = () => signToken(3) // 台北物流中心 (storeid = 1)
const whTxgToken = () => signToken(4) // 台中物流中心 (storeid = 2)
const customerToken = () => signToken(6)

const auth = (req, token) => req.set('Authorization', `Bearer ${token}`)

let snProductId
let stdProductId
const createdOrderIds = []
const createdProductIds = []

async function createTestOrder({ status = 'processing', items }) {
  const subtotal = items.reduce((sum, item) => sum + item.unit_price * item.quantity, 0)
  const tax = Math.round(subtotal * 0.05)
  const total = subtotal + tax

  const orderRes = await pool.query(
    `INSERT INTO orders
       (customer_id, recipient, recv_phone, ship_address, ship_method, payment_method,
        subtotal, discount_amt, coin_used, shipping_fee, tax, total, status)
     VALUES (6, '測試收件人', '0912345678', '台北市中正區測試路 1 號', 'home_delivery', 'credit_card',
             $1, 0, 0, 0, $2, $3, $4)
     RETURNING orderid`,
    [subtotal, tax, total, status],
  )
  const orderid = orderRes.rows[0].orderid
  createdOrderIds.push(orderid)

  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    await pool.query(
      `INSERT INTO order_item
         (orderid, line_no, productid, reserved_storeid, ship_storeid, product_name, unit_price, quantity, item_subtotal)
       VALUES ($1, $2, $3, $4, NULL, $5, $6, $7, $8)`,
      [
        orderid,
        i + 1,
        item.productid,
        item.storeid,
        item.name,
        item.unit_price,
        item.quantity,
        item.unit_price * item.quantity,
      ],
    )
  }

  return orderid
}

beforeAll(async () => {
  const snProdRes = await pool.query(
    `INSERT INTO product (model, name, brand, category, price, warranty_months, sn_required, status)
     VALUES ('TEST-SHIP-SN-001', '測試序號顯示卡', 'ASUS', 'gpu', 10000, 36, true, 'on_shelf')
     RETURNING productid`,
  )
  snProductId = snProdRes.rows[0].productid
  createdProductIds.push(snProductId)

  const stdProdRes = await pool.query(
    `INSERT INTO product (model, name, brand, category, price, warranty_months, sn_required, status)
     VALUES ('TEST-SHIP-STD-001', '測試一般SSD', 'WD', 'ssd', 2000, 60, false, 'on_shelf')
     RETURNING productid`,
  )
  stdProductId = stdProdRes.rows[0].productid
  createdProductIds.push(stdProductId)

  // 取得兩個倉庫各自的既有儲位（若無則不指定）
  const binTpe = (await pool.query('SELECT bin_id FROM storage_bin WHERE storeid = 1 LIMIT 1')).rows[0]?.bin_id ?? null
  const binTxg = (await pool.query('SELECT bin_id FROM storage_bin WHERE storeid = 2 LIMIT 1')).rows[0]?.bin_id ?? null

  // 建立庫存（足夠支撐所有測試）
  await pool.query(
    `INSERT INTO inventory (productid, storeid, on_hand_qty, reserved_qty, bin_id)
     VALUES
       ($1, 1, 5, 5, $3),
       ($1, 2, 3, 2, $4),
       ($2, 1, 10, 6, $3),
       ($2, 2, 6, 4, $4)`,
    [snProductId, stdProductId, binTpe, binTxg],
  )

  // 建立序號：store 1 有 5 組，store 2 有 3 組
  await pool.query(
    `INSERT INTO serial_number (productid, sn, storeid, status)
     VALUES
       ($1, 'SHIP-SN-TPE-01', 1, 'in_stock'),
       ($1, 'SHIP-SN-TPE-02', 1, 'in_stock'),
       ($1, 'SHIP-SN-TPE-03', 1, 'in_stock'),
       ($1, 'SHIP-SN-TPE-04', 1, 'in_stock'),
       ($1, 'SHIP-SN-TPE-05', 1, 'in_stock'),
       ($1, 'SHIP-SN-TXG-01', 2, 'in_stock'),
       ($1, 'SHIP-SN-TXG-02', 2, 'in_stock'),
       ($1, 'SHIP-SN-TXG-03', 2, 'in_stock')`,
    [snProductId],
  )
})

afterAll(async () => {
  if (createdOrderIds.length) {
    await pool.query('DELETE FROM serial_number WHERE orderid = ANY($1::int[])', [createdOrderIds])
    await pool.query('DELETE FROM wh_log WHERE source_type = \'order\' AND source_id = ANY($1::int[])', [createdOrderIds])
    await pool.query('DELETE FROM shipment WHERE orderid = ANY($1::int[])', [createdOrderIds])
    await pool.query('DELETE FROM order_log WHERE orderid = ANY($1::int[])', [createdOrderIds])
    await pool.query('DELETE FROM order_item WHERE orderid = ANY($1::int[])', [createdOrderIds])
    await pool.query('DELETE FROM orders WHERE orderid = ANY($1::int[])', [createdOrderIds])
  }
  if (createdProductIds.length) {
    await pool.query('DELETE FROM serial_number WHERE productid = ANY($1::int[])', [createdProductIds])
    await pool.query('DELETE FROM wh_log WHERE productid = ANY($1::int[])', [createdProductIds])
    await pool.query('DELETE FROM inventory WHERE productid = ANY($1::int[])', [createdProductIds])
    await pool.query('DELETE FROM product WHERE productid = ANY($1::int[])', [createdProductIds])
  }
  await pool.end()
})

describe('揀貨單與出貨權限控管（WMBS-N-503）', () => {
  it('未登入回 401，非倉管/管理員回 403', async () => {
    expect((await request(app).get('/api/admin/shipments/picking-lists')).status).toBe(401)
    expect((await auth(request(app).get('/api/admin/shipments/picking-lists'), customerToken())).status).toBe(403)
    expect((await auth(request(app).get('/api/admin/shipments/picking-lists'), salesToken())).status).toBe(403)
    expect((await auth(request(app).get('/api/admin/shipments'), salesToken())).status).toBe(403)
    expect(
      (
        await auth(
          request(app).post('/api/admin/shipments').send({ orderid: 1, carrier: '黑貓', tracking_no: 'T-1' }),
          salesToken(),
        )
      ).status,
    ).toBe(403)
  })

  it('倉管人員跨倉查詢揀貨單、出貨紀錄或跨倉出貨回 403', async () => {
    expect(
      (await auth(request(app).get('/api/admin/shipments/picking-lists').query({ storeid: 2 }), whTpeToken())).status,
    ).toBe(403)
    expect(
      (await auth(request(app).get('/api/admin/shipments').query({ storeid: 2 }), whTpeToken())).status,
    ).toBe(403)
    expect(
      (
        await auth(
          request(app).post('/api/admin/shipments').send({
            orderid: 1,
            storeid: 2,
            carrier: '黑貓宅急便',
            tracking_no: 'CROSS-WH-001',
          }),
          whTpeToken(),
        )
      ).status,
    ).toBe(403)
  })
})

describe('揀貨單產生與單倉出貨流程（WMS-F-005、WMS-F-007、PLS-F-005、BR-013、BR-017）', () => {
  it('產生揀貨單含儲位、序號提示與可用序號，並完成含序號商品的出貨', async () => {
    const orderid = await createTestOrder({
      status: 'processing',
      items: [
        { productid: snProductId, storeid: 1, name: '測試序號顯示卡', unit_price: 10000, quantity: 2 },
        { productid: stdProductId, storeid: 1, name: '測試一般SSD', unit_price: 2000, quantity: 1 },
      ],
    })

    // 倉管查台北倉揀貨單
    const pickRes = await auth(
      request(app).get('/api/admin/shipments/picking-lists').query({ orderid }),
      whTpeToken(),
    )
    expect(pickRes.status).toBe(200)
    expect(pickRes.body.scope).toEqual({ is_admin: false, storeid: 1 })
    expect(pickRes.body.picking_lists).toHaveLength(1)

    const list = pickRes.body.picking_lists[0]
    expect(list.orderid).toBe(orderid)
    expect(list.storeid).toBe(1)
    expect(list.is_split_order).toBe(false)
    expect(list.items).toHaveLength(2)

    const snItem = list.items.find((i) => i.productid === snProductId)
    expect(snItem.sn_required).toBe(true)
    expect(snItem.quantity).toBe(2)
    expect(snItem.available_serials).toContain('SHIP-SN-TPE-01')
    expect(snItem.storage_bin).toBeTruthy()

    const stdItem = list.items.find((i) => i.productid === stdProductId)
    expect(stdItem.sn_required).toBe(false)
    expect(stdItem.available_serials).toEqual([])

    // 執行出貨（倉管可省略 storeid，自動帶入所屬倉庫）
    const invBefore = await pool.query(
      'SELECT productid, on_hand_qty, reserved_qty FROM inventory WHERE storeid = 1 AND productid = ANY($1::int[]) ORDER BY productid',
      [[snProductId, stdProductId]],
    )
    const invBeforeMap = new Map(invBefore.rows.map((r) => [Number(r.productid), r]))

    const shipRes = await auth(
      request(app).post('/api/admin/shipments').send({
        orderid,
        carrier: '黑貓宅急便',
        tracking_no: 'TCAT-TEST-001',
        serials: [{ line_no: 1, sns: ['SHIP-SN-TPE-01', 'SHIP-SN-TPE-02'] }],
      }),
      whTpeToken(),
    )
    expect(shipRes.status).toBe(201)
    expect(shipRes.body.order_status).toBe('shipping')
    expect(shipRes.body.remaining_unshipped_items).toBe(0)
    expect(shipRes.body.shipment).toMatchObject({
      orderid,
      storeid: 1,
      carrier: '黑貓宅急便',
      tracking_no: 'TCAT-TEST-001',
      employee_id: 3,
    })

    // 驗證 inventory 同步扣減 on_hand 與 reserved
    const invAfter = await pool.query(
      'SELECT productid, on_hand_qty, reserved_qty FROM inventory WHERE storeid = 1 AND productid = ANY($1::int[]) ORDER BY productid',
      [[snProductId, stdProductId]],
    )
    for (const row of invAfter.rows) {
      const pid = Number(row.productid)
      const delta = pid === snProductId ? 2 : 1
      expect(Number(row.on_hand_qty)).toBe(Number(invBeforeMap.get(pid).on_hand_qty) - delta)
      expect(Number(row.reserved_qty)).toBe(Number(invBeforeMap.get(pid).reserved_qty) - delta)
    }

    // 驗證 wh_log 寫入（BR-013）
    const logsRes = await pool.query(
      "SELECT productid, type, quantity, qty_after, source_type, source_id FROM wh_log WHERE source_type = 'order' AND source_id = $1 ORDER BY productid",
      [orderid],
    )
    expect(logsRes.rows).toHaveLength(2)
    expect(logsRes.rows.find((l) => Number(l.productid) === snProductId)).toMatchObject({
      type: 'outbound',
      quantity: -2,
      source_type: 'order',
      source_id: orderid,
    })
    expect(logsRes.rows.find((l) => Number(l.productid) === stdProductId)).toMatchObject({
      type: 'outbound',
      quantity: -1,
      source_type: 'order',
      source_id: orderid,
    })

    // 驗證 serial_number 更新為 sold（BR-017）
    const snAfter = await pool.query(
      "SELECT sn, status, storeid, orderid, line_no FROM serial_number WHERE sn = ANY($1::text[]) ORDER BY sn",
      [['SHIP-SN-TPE-01', 'SHIP-SN-TPE-02']],
    )
    expect(snAfter.rows).toEqual([
      { sn: 'SHIP-SN-TPE-01', status: 'sold', storeid: null, orderid, line_no: 1 },
      { sn: 'SHIP-SN-TPE-02', status: 'sold', storeid: null, orderid, line_no: 1 },
    ])

    // 驗證 order_item.ship_storeid 與 order_log（BR-010）
    const oiAfter = await pool.query('SELECT line_no, ship_storeid FROM order_item WHERE orderid = $1 ORDER BY line_no', [orderid])
    expect(oiAfter.rows).toEqual([
      { line_no: 1, ship_storeid: 1 },
      { line_no: 2, ship_storeid: 1 },
    ])
    const ologAfter = await pool.query('SELECT old_status, new_status, employee_id FROM order_log WHERE orderid = $1', [orderid])
    expect(ologAfter.rows).toEqual([{ old_status: 'processing', new_status: 'shipping', employee_id: 3 }])

    // 驗證已出貨紀錄列表
    const listRes = await auth(request(app).get('/api/admin/shipments').query({ orderid }), whTpeToken())
    expect(listRes.status).toBe(200)
    expect(listRes.body.shipments).toHaveLength(1)
    expect(listRes.body.shipments[0].items[0].serials).toEqual(['SHIP-SN-TPE-01', 'SHIP-SN-TPE-02'])
    expect(listRes.body.shipments[0].item_count).toBe(3)
  })
})

describe('拆倉分批出貨與狀態轉換（WMBS-F-016、BR-010）', () => {
  it('第一倉出貨後維持 processing，直到全部倉庫都出貨才轉為 shipping', async () => {
    const orderid = await createTestOrder({
      status: 'processing',
      items: [
        { productid: stdProductId, storeid: 1, name: '測試一般SSD', unit_price: 2000, quantity: 2 },
        { productid: stdProductId, storeid: 2, name: '測試一般SSD', unit_price: 2000, quantity: 1 },
      ],
    })

    // 台北倉看到 split order 標記
    const pickTpe = await auth(
      request(app).get('/api/admin/shipments/picking-lists').query({ orderid }),
      whTpeToken(),
    )
    expect(pickTpe.body.picking_lists).toHaveLength(1)
    expect(pickTpe.body.picking_lists[0].is_split_order).toBe(true)
    expect(pickTpe.body.picking_lists[0].remaining_other_warehouse_items).toBe(1)

    // 台北倉先出貨
    const ship1 = await auth(
      request(app).post('/api/admin/shipments').send({
        orderid,
        storeid: 1,
        carrier: '新竹物流',
        tracking_no: 'HCT-SPLIT-001',
      }),
      whTpeToken(),
    )
    expect(ship1.status).toBe(201)
    expect(ship1.body.order_status).toBe('processing')
    expect(ship1.body.remaining_unshipped_items).toBe(1)

    const oiMid = await pool.query('SELECT line_no, reserved_storeid, ship_storeid FROM order_item WHERE orderid = $1 ORDER BY line_no', [orderid])
    expect(oiMid.rows).toEqual([
      { line_no: 1, reserved_storeid: 1, ship_storeid: 1 },
      { line_no: 2, reserved_storeid: 2, ship_storeid: null },
    ])
    const statusMid = await pool.query('SELECT status FROM orders WHERE orderid = $1', [orderid])
    expect(statusMid.rows[0].status).toBe('processing')

    // 重複出貨台北倉應回 409
    const dupStoreShip = await auth(
      request(app).post('/api/admin/shipments').send({
        orderid,
        storeid: 1,
        carrier: '新竹物流',
        tracking_no: 'HCT-SPLIT-DUP',
      }),
      whTpeToken(),
    )
    expect(dupStoreShip.status).toBe(409)

    // 台中倉再出貨
    const ship2 = await auth(
      request(app).post('/api/admin/shipments').send({
        orderid,
        storeid: 2,
        carrier: '嘉里大榮',
        tracking_no: 'KTJ-SPLIT-002',
      }),
      whTxgToken(),
    )
    expect(ship2.status).toBe(201)
    expect(ship2.body.order_status).toBe('shipping')
    expect(ship2.body.remaining_unshipped_items).toBe(0)

    const statusEnd = await pool.query('SELECT status FROM orders WHERE orderid = $1', [orderid])
    expect(statusEnd.rows[0].status).toBe('shipping')

    const logs = await pool.query('SELECT old_status, new_status, employee_id FROM order_log WHERE orderid = $1', [orderid])
    expect(logs.rows).toEqual([{ old_status: 'processing', new_status: 'shipping', employee_id: 4 }])

    // 管理員可看到兩筆出貨紀錄；台中倉只看到自己那一筆
    const adminShipments = await auth(request(app).get('/api/admin/shipments').query({ orderid }), adminToken())
    expect(adminShipments.body.shipments).toHaveLength(2)

    const txgShipments = await auth(request(app).get('/api/admin/shipments').query({ orderid }), whTxgToken())
    expect(txgShipments.body.shipments).toHaveLength(1)
    expect(txgShipments.body.shipments[0].storeid).toBe(2)
  })
})

describe('驗證、唯一約束與 Transaction Rollback', () => {
  it('非 processing 訂單回 409；重複 (carrier, tracking_no) 回 409 且完整 rollback', async () => {
    const receivedOrderId = await createTestOrder({
      status: 'received',
      items: [{ productid: stdProductId, storeid: 1, name: '測試一般SSD', unit_price: 2000, quantity: 1 }],
    })

    const badStatusRes = await auth(
      request(app).post('/api/admin/shipments').send({
        orderid: receivedOrderId,
        storeid: 1,
        carrier: '黑貓宅急便',
        tracking_no: 'NOT-PROC-001',
      }),
      adminToken(),
    )
    expect(badStatusRes.status).toBe(409)

    // 重複 tracking_no（前一個測試已用過 黑貓宅急便 + TCAT-TEST-001）
    const rollbackOrderId = await createTestOrder({
      status: 'processing',
      items: [
        { productid: snProductId, storeid: 1, name: '測試序號顯示卡', unit_price: 10000, quantity: 1 },
        { productid: stdProductId, storeid: 1, name: '測試一般SSD', unit_price: 2000, quantity: 1 },
      ],
    })

    const invBefore = await pool.query(
      'SELECT productid, on_hand_qty, reserved_qty FROM inventory WHERE storeid = 1 AND productid = $1',
      [snProductId],
    )

    const dupTrackingRes = await auth(
      request(app).post('/api/admin/shipments').send({
        orderid: rollbackOrderId,
        storeid: 1,
        carrier: '黑貓宅急便',
        tracking_no: 'TCAT-TEST-001',
        serials: [{ line_no: 1, sns: ['SHIP-SN-TPE-03'] }],
      }),
      adminToken(),
    )
    expect(dupTrackingRes.status).toBe(409)
    expect(dupTrackingRes.body.message).toContain('追蹤單號')

    // 確認完整 rollback：庫存沒扣、序號仍為 in_stock、wh_log 沒寫、ship_storeid 仍為 NULL、訂單仍為 processing
    const invAfter = await pool.query(
      'SELECT productid, on_hand_qty, reserved_qty FROM inventory WHERE storeid = 1 AND productid = $1',
      [snProductId],
    )
    expect(invAfter.rows[0]).toEqual(invBefore.rows[0])

    const snCheck = await pool.query('SELECT status, storeid, orderid FROM serial_number WHERE sn = $1', ['SHIP-SN-TPE-03'])
    expect(snCheck.rows[0]).toEqual({ status: 'in_stock', storeid: 1, orderid: null })

    const whLogCheck = await pool.query("SELECT 1 FROM wh_log WHERE source_type = 'order' AND source_id = $1", [rollbackOrderId])
    expect(whLogCheck.rows).toHaveLength(0)

    const oiCheck = await pool.query('SELECT ship_storeid FROM order_item WHERE orderid = $1', [rollbackOrderId])
    expect(oiCheck.rows.every((r) => r.ship_storeid === null)).toBe(true)

    const orderCheck = await pool.query('SELECT status FROM orders WHERE orderid = $1', [rollbackOrderId])
    expect(orderCheck.rows[0].status).toBe('processing')
  })

  it('sn_required 商品序號數量不符、跨倉序號或已售出序號皆拒絕並 rollback', async () => {
    const orderid = await createTestOrder({
      status: 'processing',
      items: [{ productid: snProductId, storeid: 1, name: '測試序號顯示卡', unit_price: 10000, quantity: 2 }],
    })

    // 數量不符 -> 400
    const wrongCount = await auth(
      request(app).post('/api/admin/shipments').send({
        orderid,
        storeid: 1,
        carrier: '宅配通',
        tracking_no: 'ECAN-BAD-1',
        serials: [{ line_no: 1, sns: ['SHIP-SN-TPE-03'] }],
      }),
      adminToken(),
    )
    expect(wrongCount.status).toBe(400)

    // 跨倉序號（SHIP-SN-TXG-01 在 store 2）-> 409
    const wrongStore = await auth(
      request(app).post('/api/admin/shipments').send({
        orderid,
        storeid: 1,
        carrier: '宅配通',
        tracking_no: 'ECAN-BAD-2',
        serials: [{ line_no: 1, sns: ['SHIP-SN-TPE-03', 'SHIP-SN-TXG-01'] }],
      }),
      adminToken(),
    )
    expect(wrongStore.status).toBe(409)
    expect(wrongStore.body.message).toContain('不在目前出貨倉庫')

    // 已售出序號（SHIP-SN-TPE-01 已在前面測試售出）-> 409
    const soldSn = await auth(
      request(app).post('/api/admin/shipments').send({
        orderid,
        storeid: 1,
        carrier: '宅配通',
        tracking_no: 'ECAN-BAD-3',
        serials: [{ line_no: 1, sns: ['SHIP-SN-TPE-01', 'SHIP-SN-TPE-03'] }],
      }),
      adminToken(),
    )
    expect(soldSn.status).toBe(409)
    expect(soldSn.body.message).toContain('已售出')
  })
})
