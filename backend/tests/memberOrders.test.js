import request from 'supertest'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { app } from '../src/app.js'
import { pool } from '../src/db.js'
import { signToken } from '../src/middleware/auth.js'

const ADMIN = 1
const SALES = 2
const WAREHOUSE = 3
const MEMBER01 = 6 // 沙幣 500，地址 1、2
const MEMBER02 = 7 // 沙幣 0，地址 3
const ADDRESS = { [MEMBER01]: 1, [MEMBER02]: 3 }

const auth = (req, userId = MEMBER01) => req.set('Authorization', `Bearer ${signToken(userId)}`)

async function placeTestOrder({ userId = MEMBER01, products = { 15: 1 }, paymentMethod = 'credit_card', coinUsed = 0 } = {}) {
  const productids = Object.keys(products).map(Number)
  for (const [productid, quantity] of Object.entries(products)) {
    const added = await auth(request(app).post('/api/cart/items').send({ productid: Number(productid), quantity }), userId)
    expect(added.status).toBe(200)
  }

  const preview = await auth(
    request(app).post('/api/checkout/preview').send({
      productids,
      ship_method: 'home_delivery',
      coin_used: coinUsed,
    }),
    userId,
  )
  expect(preview.status).toBe(200)

  const created = await auth(
    request(app).post('/api/orders').send({
      productids,
      ship_method: 'home_delivery',
      coin_used: coinUsed,
      address_id: ADDRESS[userId],
      payment_method: paymentMethod,
      expected_total: preview.body.total,
    }),
    userId,
  )
  expect(created.status).toBe(201)
  return created.body
}

let initialMaxOrderId = 0
let initialMaxCoinLogId = 0
let initialReserved = []
let initialMember01Total = 0
let initialMember01Received = 0
let initialMember01Processing = 0

beforeAll(async () => {
  const [{ rows: oRows }, { rows: cRows }, { rows: invRows }, { rows: mRows }] = await Promise.all([
    pool.query('SELECT COALESCE(MAX(orderid), 0)::int AS max_id FROM orders'),
    pool.query('SELECT COALESCE(MAX(log_id), 0)::int AS max_id FROM coin_log'),
    pool.query('SELECT storeid, productid, reserved_qty FROM inventory WHERE reserved_qty > 0'),
    pool.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE status = 'received')::int AS received,
              COUNT(*) FILTER (WHERE status = 'processing')::int AS processing
         FROM orders
        WHERE customer_id = $1`,
      [MEMBER01],
    ),
  ])
  initialMaxOrderId = oRows[0].max_id
  initialMaxCoinLogId = cRows[0].max_id
  initialReserved = invRows
  initialMember01Total = mRows[0].total
  initialMember01Received = mRows[0].received
  initialMember01Processing = mRows[0].processing
})

afterEach(async () => {
  await pool.query('DELETE FROM coin_log WHERE log_id > $1', [initialMaxCoinLogId])
  for (const table of ['shipment', 'payment', 'order_log', 'order_discount', 'order_item', 'orders']) {
    await pool.query(`DELETE FROM ${table} WHERE orderid > $1`, [initialMaxOrderId])
  }
  await pool.query('DELETE FROM cart_item')
  await pool.query('UPDATE inventory SET reserved_qty = 0')
  for (const row of initialReserved) {
    await pool.query(
      'UPDATE inventory SET reserved_qty = $1 WHERE storeid = $2 AND productid = $3',
      [row.reserved_qty, row.storeid, row.productid],
    )
  }
  await pool.query('UPDATE customer SET sand_coin = CASE customer_id WHEN 6 THEN 500 WHEN 7 THEN 0 ELSE 120 END')
})
afterAll(() => pool.end())

describe('會員訂單 API 權限控管（WMBS-N-503）', () => {
  it('未登入存取列表與明細皆回 401', async () => {
    expect((await request(app).get('/api/me/orders')).status).toBe(401)
    expect((await request(app).get('/api/me/orders/1')).status).toBe(401)
  })

  it.each([
    ['系統管理員', ADMIN],
    ['銷售人員', SALES],
    ['倉管人員', WAREHOUSE],
  ])('非會員角色（%s）存取列表與明細皆回 403', async (_, staffId) => {
    expect((await auth(request(app).get('/api/me/orders'), staffId)).status).toBe(403)
    expect((await auth(request(app).get('/api/me/orders/1'), staffId)).status).toBe(403)
  })
})

describe('GET /api/me/orders 會員訂單列表（OMS-F-004、WMBS-F-008）', () => {
  it('只回傳自己的訂單，並包含基本資訊、商品摘要、件數、付款狀態與分頁資訊', async () => {
    const order1 = await placeTestOrder({ userId: MEMBER01, products: { 2: 1, 16: 2 } })
    const order2 = await placeTestOrder({ userId: MEMBER02, products: { 15: 1 } })

    const res = await auth(request(app).get('/api/me/orders'), MEMBER01)
    expect(res.status).toBe(200)
    const expectedTotal = initialMember01Total + 1
    expect(res.body.orders).toHaveLength(expectedTotal)
    expect(res.body.orders[0]).toMatchObject({
      orderid: order1.orderid,
      status: 'received',
      ship_method: 'home_delivery',
      payment_method: 'credit_card',
      payment_status: 'paid',
      total: order1.total,
      item_count: 3,
      distinct_item_count: 2,
    })
    expect(typeof res.body.orders[0].total).toBe('number')
    expect(typeof res.body.orders[0].subtotal).toBe('number')
    expect(res.body.orders[0].first_item_name).toBeTruthy()
    expect(res.body.orders.some((o) => o.orderid === order2.orderid)).toBe(false)
    expect(res.body.pagination).toEqual({
      page: 1,
      limit: 20,
      total: expectedTotal,
      total_pages: Math.ceil(expectedTotal / 20),
    })
  })

  it('支援依狀態篩選與分頁', async () => {
    const orderA = await placeTestOrder({ userId: MEMBER01, products: { 2: 1 } })
    const orderB = await placeTestOrder({ userId: MEMBER01, products: { 15: 1 } })

    // 透過後台 API 將 orderB 推進到 processing
    const patch = await auth(
      request(app).patch(`/api/admin/orders/${orderB.orderid}/status`).send({ status: 'processing' }),
      SALES,
    )
    expect(patch.status).toBe(200)

    const onlyReceived = await auth(request(app).get('/api/me/orders').query({ status: 'received' }), MEMBER01)
    expect(onlyReceived.status).toBe(200)
    expect(onlyReceived.body.orders).toHaveLength(initialMember01Received + 1)
    expect(onlyReceived.body.orders[0].orderid).toBe(orderA.orderid)
    expect(onlyReceived.body.orders.every((o) => o.status === 'received')).toBe(true)

    const onlyProcessing = await auth(request(app).get('/api/me/orders').query({ status: 'processing' }), MEMBER01)
    expect(onlyProcessing.status).toBe(200)
    expect(onlyProcessing.body.orders).toHaveLength(initialMember01Processing + 1)
    expect(onlyProcessing.body.orders[0].orderid).toBe(orderB.orderid)
    expect(onlyProcessing.body.orders.every((o) => o.status === 'processing')).toBe(true)

    // 分頁：每頁 1 筆，最新在前
    const expectedTotal = initialMember01Total + 2
    const page1 = await auth(request(app).get('/api/me/orders').query({ page: '1', limit: '1' }), MEMBER01)
    expect(page1.status).toBe(200)
    expect(page1.body.orders.map((o) => o.orderid)).toEqual([orderB.orderid])
    expect(page1.body.pagination).toEqual({ page: 1, limit: 1, total: expectedTotal, total_pages: expectedTotal })

    const page2 = await auth(request(app).get('/api/me/orders').query({ page: '2', limit: '1' }), MEMBER01)
    expect(page2.status).toBe(200)
    expect(page2.body.orders.map((o) => o.orderid)).toEqual([orderA.orderid])
    expect(page2.body.pagination).toEqual({ page: 2, limit: 1, total: expectedTotal, total_pages: expectedTotal })
  })

  it('不合法的篩選或分頁參數回 400', async () => {
    expect((await auth(request(app).get('/api/me/orders').query({ status: 'unknown' }))).status).toBe(400)
    expect((await auth(request(app).get('/api/me/orders').query({ page: '0' }))).status).toBe(400)
    expect((await auth(request(app).get('/api/me/orders').query({ page: 'abc' }))).status).toBe(400)
    expect((await auth(request(app).get('/api/me/orders').query({ limit: '0' }))).status).toBe(400)
    expect((await auth(request(app).get('/api/me/orders').query({ limit: '101' }))).status).toBe(400)
  })
})

describe('GET /api/me/orders/:id 會員訂單明細與狀態追蹤（OMS-F-004、WMBS-N-108）', () => {
  it('回傳完整訂單明細，含商品、折扣、付款、出貨紀錄與狀態歷程', async () => {
    const created = await placeTestOrder({ userId: MEMBER01, products: { 16: 1 }, coinUsed: 100 })

    // 模擬狀態推進與出貨紀錄
    await auth(
      request(app).patch(`/api/admin/orders/${created.orderid}/status`).send({ status: 'processing' }),
      SALES,
    )
    await auth(
      request(app).patch(`/api/admin/orders/${created.orderid}/status`).send({ status: 'shipping' }),
      SALES,
    )
    await pool.query(
      `INSERT INTO shipment (orderid, storeid, carrier, tracking_no, employee_id)
       VALUES ($1, 1, '黑貓宅急便', 'TCAT-20261229-001', $2)`,
      [created.orderid, WAREHOUSE],
    )

    const res = await auth(request(app).get(`/api/me/orders/${created.orderid}`), MEMBER01)
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      orderid: created.orderid,
      status: 'shipping',
      recipient: '林小美',
      recv_phone: '0912-345-678',
      ship_address: '106 台北市大安區忠孝東路三段 1 號',
      ship_method: 'home_delivery',
      payment_method: 'credit_card',
      coin_used: 100,
    })
    expect(typeof res.body.total).toBe('number')
    expect(typeof res.body.items_total).toBe('number')
    expect(res.body.items).toHaveLength(1)
    expect(typeof res.body.items[0].unit_price).toBe('number')
    expect(res.body.discounts.length).toBeGreaterThan(0)
    expect(res.body.payment).toMatchObject({
      method: 'credit_card',
      status: 'paid',
      amount: created.total,
    })
    expect(res.body.shipments).toHaveLength(1)
    expect(res.body.shipments[0]).toMatchObject({
      storeid: 1,
      carrier: '黑貓宅急便',
      tracking_no: 'TCAT-20261229-001',
    })
    expect(res.body.shipments[0].store_name).toBeTruthy()
    expect(res.body.logs.map((l) => [l.old_status, l.new_status])).toEqual([
      [null, 'received'],
      ['received', 'processing'],
      ['processing', 'shipping'],
    ])
  })

  it('查詢他人訂單或不存在的訂單皆回 404，非法 ID 回 400', async () => {
    const created = await placeTestOrder({ userId: MEMBER01, products: { 15: 1 } })

    expect((await auth(request(app).get(`/api/me/orders/${created.orderid}`), MEMBER02)).status).toBe(404)
    expect((await auth(request(app).get('/api/me/orders/999999'), MEMBER01)).status).toBe(404)
    expect((await auth(request(app).get('/api/me/orders/abc'), MEMBER01)).status).toBe(400)
    expect((await auth(request(app).get('/api/me/orders/0'), MEMBER01)).status).toBe(400)
  })
})

describe('POST /api/me/orders/:id/cancel 會員取消訂單與釋放預扣庫存（OMS-F-005、WMBS-F-009、BR-010）', () => {
  it('未登入回 401，非會員角色回 403', async () => {
    expect((await request(app).post('/api/me/orders/1/cancel')).status).toBe(401)
    for (const staffId of [ADMIN, SALES, WAREHOUSE]) {
      expect((await auth(request(app).post('/api/me/orders/1/cancel'), staffId)).status).toBe(403)
    }
  })

  it('取消他人訂單或不存在訂單回 404，非法 ID 回 400', async () => {
    const created = await placeTestOrder({ userId: MEMBER01, products: { 15: 1 } })

    expect((await auth(request(app).post(`/api/me/orders/${created.orderid}/cancel`), MEMBER02)).status).toBe(404)
    expect((await auth(request(app).post('/api/me/orders/999999/cancel'), MEMBER01)).status).toBe(404)
    expect((await auth(request(app).post('/api/me/orders/abc/cancel'), MEMBER01)).status).toBe(400)
    expect((await auth(request(app).post('/api/me/orders/0/cancel'), MEMBER01)).status).toBe(400)
  })

  it('received 訂單可取消：釋放預扣庫存、退款、退還沙幣並寫入 order_log（employee_id 為 NULL）與 coin_log', async () => {
    const beforeStock = await pool.query('SELECT storeid, reserved_qty FROM inventory WHERE productid = 15 ORDER BY storeid')
    const created = await placeTestOrder({ userId: MEMBER01, products: { 15: 1 }, coinUsed: 150 })

    const afterOrderCoins = await pool.query('SELECT sand_coin FROM customer WHERE customer_id = $1', [MEMBER01])
    expect(afterOrderCoins.rows[0].sand_coin).toBe(350)

    const res = await auth(request(app).post(`/api/me/orders/${created.orderid}/cancel`), MEMBER01)
    expect(res.status).toBe(200)
    expect(res.body.status).toBe('cancelled')
    expect(res.body.payment.status).toBe('refunded')

    // 庫存預扣已釋放回原本數值
    const afterCancelStock = await pool.query('SELECT storeid, reserved_qty FROM inventory WHERE productid = 15 ORDER BY storeid')
    expect(afterCancelStock.rows).toEqual(beforeStock.rows)

    // 沙幣已退還並寫入 coin_log
    const afterCancelCoins = await pool.query('SELECT sand_coin FROM customer WHERE customer_id = $1', [MEMBER01])
    expect(afterCancelCoins.rows[0].sand_coin).toBe(500)
    const coinLogs = await pool.query(
      "SELECT points, type FROM coin_log WHERE orderid = $1 AND type = 'refund'",
      [created.orderid],
    )
    expect(coinLogs.rows).toEqual([{ points: 150, type: 'refund' }])

    // order_log 記錄取消，且 employee_id 為 NULL
    const logs = await pool.query(
      'SELECT employee_id, old_status, new_status FROM order_log WHERE orderid = $1 ORDER BY log_id ASC',
      [created.orderid],
    )
    expect(logs.rows).toEqual([
      { employee_id: null, old_status: null, new_status: 'received' },
      { employee_id: null, old_status: 'received', new_status: 'cancelled' },
    ])
  })

  it('processing 訂單可取消：釋放預扣庫存並寫入 processing -> cancelled', async () => {
    const beforeStock = await pool.query('SELECT storeid, reserved_qty FROM inventory WHERE productid = 16 ORDER BY storeid')
    const created = await placeTestOrder({ userId: MEMBER01, products: { 16: 1 }, paymentMethod: 'atm' })

    const patch = await auth(
      request(app).patch(`/api/admin/orders/${created.orderid}/status`).send({ status: 'processing' }),
      SALES,
    )
    expect(patch.status).toBe(200)

    const res = await auth(request(app).post(`/api/me/orders/${created.orderid}/cancel`), MEMBER01)
    expect(res.status).toBe(200)
    expect(res.body.status).toBe('cancelled')
    // ATM 待付款不會誤改為 refunded
    expect(res.body.payment.status).toBe('pending')

    const afterCancelStock = await pool.query('SELECT storeid, reserved_qty FROM inventory WHERE productid = 16 ORDER BY storeid')
    expect(afterCancelStock.rows).toEqual(beforeStock.rows)

    const logs = await pool.query(
      'SELECT employee_id, old_status, new_status FROM order_log WHERE orderid = $1 ORDER BY log_id ASC',
      [created.orderid],
    )
    expect(logs.rows.at(-1)).toEqual({ employee_id: null, old_status: 'processing', new_status: 'cancelled' })
  })

  it.each(['shipping', 'closed', 'cancelled'])('狀態為 %s 的訂單取消回 409 且不影響庫存與沙幣', async (status) => {
    const beforeStock = await pool.query('SELECT storeid, reserved_qty FROM inventory WHERE productid = 15 ORDER BY storeid')
    const created = await placeTestOrder({ userId: MEMBER01, products: { 15: 1 }, coinUsed: 100 })

    if (status === 'shipping' || status === 'closed') {
      await auth(request(app).patch(`/api/admin/orders/${created.orderid}/status`).send({ status: 'processing' }), SALES)
      await auth(request(app).patch(`/api/admin/orders/${created.orderid}/status`).send({ status: 'shipping' }), SALES)
    }
    if (status === 'closed') {
      await auth(request(app).patch(`/api/admin/orders/${created.orderid}/status`).send({ status: 'closed' }), SALES)
    }
    if (status === 'cancelled') {
      const firstCancel = await auth(request(app).post(`/api/me/orders/${created.orderid}/cancel`), MEMBER01)
      expect(firstCancel.status).toBe(200)
    }

    const coinsBefore = (await pool.query('SELECT sand_coin FROM customer WHERE customer_id = $1', [MEMBER01])).rows[0].sand_coin
    const stockBefore = (await pool.query('SELECT storeid, reserved_qty FROM inventory WHERE productid = 15 ORDER BY storeid')).rows

    const res = await auth(request(app).post(`/api/me/orders/${created.orderid}/cancel`), MEMBER01)
    expect(res.status).toBe(409)

    const coinsAfter = (await pool.query('SELECT sand_coin FROM customer WHERE customer_id = $1', [MEMBER01])).rows[0].sand_coin
    const stockAfter = (await pool.query('SELECT storeid, reserved_qty FROM inventory WHERE productid = 15 ORDER BY storeid')).rows
    expect(coinsAfter).toBe(coinsBefore)
    expect(stockAfter).toEqual(stockBefore)

    if (status === 'cancelled') {
      expect(stockAfter).toEqual(beforeStock.rows)
    }
  })

  it('拆倉訂單與買一送一贈品列取消時逐列完整釋放 reserved_qty', async () => {
    // 暫時調整商品 29（SPCFANBOGO 買一送一）庫存：台北 2、台中 2（買 2 送 2 共需 4，必須拆倉）
    const origInv = (
      await pool.query('SELECT storeid, on_hand_qty, reserved_qty FROM inventory WHERE productid = 29 ORDER BY storeid')
    ).rows
    try {
      await pool.query('UPDATE inventory SET on_hand_qty = 2, reserved_qty = 0 WHERE productid = 29 AND storeid IN (1, 2)')
      await pool.query('UPDATE inventory SET on_hand_qty = 0, reserved_qty = 0 WHERE productid = 29 AND storeid = 3')

      const created = await placeTestOrder({ userId: MEMBER01, products: { 29: 2 } })
      const orderItems = (
        await pool.query(
          'SELECT reserved_storeid, unit_price, quantity FROM order_item WHERE orderid = $1 ORDER BY line_no',
          [created.orderid],
        )
      ).rows
      // 確認確實產生拆倉與贈品列（總數量 = 2 購買 + 2 贈品 = 4）
      expect(orderItems.reduce((sum, r) => sum + r.quantity, 0)).toBe(4)
      expect(new Set(orderItems.map((r) => r.reserved_storeid)).size).toBeGreaterThanOrEqual(2)
      expect(orderItems.some((r) => Number(r.unit_price) === 0)).toBe(true)

      const res = await auth(request(app).post(`/api/me/orders/${created.orderid}/cancel`), MEMBER01)
      expect(res.status).toBe(200)
      expect(res.body.status).toBe('cancelled')

      const afterCancel = (
        await pool.query('SELECT storeid, reserved_qty FROM inventory WHERE productid = 29 ORDER BY storeid')
      ).rows
      expect(afterCancel.every((r) => r.reserved_qty === 0)).toBe(true)
    } finally {
      for (const row of origInv) {
        await pool.query(
          'UPDATE inventory SET on_hand_qty = $1, reserved_qty = $2 WHERE productid = 29 AND storeid = $3',
          [row.on_hand_qty, row.reserved_qty, row.storeid],
        )
      }
    }
  })

  it('併發取消同一筆訂單只能成功一次，且沙幣與庫存只退還/釋放一次', async () => {
    const beforeStock = await pool.query('SELECT storeid, reserved_qty FROM inventory WHERE productid = 15 ORDER BY storeid')
    const created = await placeTestOrder({ userId: MEMBER01, products: { 15: 1 }, coinUsed: 120 })

    const results = await Promise.all([
      auth(request(app).post(`/api/me/orders/${created.orderid}/cancel`), MEMBER01),
      auth(request(app).post(`/api/me/orders/${created.orderid}/cancel`), MEMBER01),
      auth(request(app).post(`/api/me/orders/${created.orderid}/cancel`), MEMBER01),
    ])

    const statuses = results.map((r) => r.status).sort()
    expect(statuses).toEqual([200, 409, 409])

    const afterCancelStock = await pool.query('SELECT storeid, reserved_qty FROM inventory WHERE productid = 15 ORDER BY storeid')
    expect(afterCancelStock.rows).toEqual(beforeStock.rows)

    const coins = (await pool.query('SELECT sand_coin FROM customer WHERE customer_id = $1', [MEMBER01])).rows[0].sand_coin
    expect(coins).toBe(500)

    const refundLogs = await pool.query(
      "SELECT COUNT(*)::int AS count FROM coin_log WHERE orderid = $1 AND type = 'refund'",
      [created.orderid],
    )
    expect(refundLogs.rows[0].count).toBe(1)
  })

  it('併發取消與下單無 deadlock 且庫存與沙幣正確', async () => {
    const beforeStock = await pool.query('SELECT storeid, reserved_qty FROM inventory WHERE productid = 15 ORDER BY storeid')
    const order1 = await placeTestOrder({ userId: MEMBER01, products: { 15: 1 }, coinUsed: 100 })

    // 準備第二筆購物車商品與試算，同時執行「取消 order1」與「下新單 order2」
    await auth(request(app).post('/api/cart/items').send({ productid: 16, quantity: 1 }), MEMBER01)
    const preview = await auth(
      request(app).post('/api/checkout/preview').send({
        productids: [16],
        ship_method: 'home_delivery',
        coin_used: 50,
      }),
      MEMBER01,
    )
    expect(preview.status).toBe(200)

    const [cancelRes, createRes] = await Promise.all([
      auth(request(app).post(`/api/me/orders/${order1.orderid}/cancel`), MEMBER01),
      auth(
        request(app).post('/api/orders').send({
          productids: [16],
          ship_method: 'home_delivery',
          coin_used: 50,
          address_id: ADDRESS[MEMBER01],
          payment_method: 'credit_card',
          expected_total: preview.body.total,
        }),
        MEMBER01,
      ),
    ])

    expect(cancelRes.status).toBe(200)
    expect(createRes.status).toBe(201)

    // 商品 15 已釋放回原本數值；沙幣 500 - 100 + 100 - 50 = 450
    const afterStock15 = await pool.query('SELECT storeid, reserved_qty FROM inventory WHERE productid = 15 ORDER BY storeid')
    expect(afterStock15.rows).toEqual(beforeStock.rows)

    const coins = (await pool.query('SELECT sand_coin FROM customer WHERE customer_id = $1', [MEMBER01])).rows[0].sand_coin
    expect(coins).toBe(450)
  })

  it('拆倉訂單若已有部分明細出貨（即使狀態仍為 processing），會員與後台皆不可取消（409）', async () => {
    const created = await placeTestOrder({ userId: MEMBER01, products: { 15: 1, 16: 1 } })
    await pool.query("UPDATE orders SET status = 'processing' WHERE orderid = $1", [created.orderid])
    // 模擬第一筆明細已由某倉庫出貨
    await pool.query(
      'UPDATE order_item SET ship_storeid = reserved_storeid WHERE orderid = $1 AND line_no = 1',
      [created.orderid],
    )

    const memberRes = await auth(request(app).post(`/api/me/orders/${created.orderid}/cancel`), MEMBER01)
    expect(memberRes.status).toBe(409)
    expect(memberRes.body.message).toContain('部分商品出貨')

    const adminRes = await auth(
      request(app).patch(`/api/admin/orders/${created.orderid}/status`).send({ status: 'cancelled' }),
      SALES,
    )
    expect(adminRes.status).toBe(409)
    expect(adminRes.body.message).toContain('部分商品出貨')

    // 確認訂單維持 processing
    const statusRow = (await pool.query('SELECT status FROM orders WHERE orderid = $1', [created.orderid])).rows[0]
    expect(statusRow.status).toBe('processing')
  })
})
