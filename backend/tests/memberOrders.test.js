import request from 'supertest'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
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

afterEach(async () => {
  for (const table of ['coin_log', 'shipment', 'payment', 'order_log', 'order_discount', 'order_item', 'orders']) {
    await pool.query(`DELETE FROM ${table}`)
  }
  await pool.query('DELETE FROM cart_item')
  await pool.query('UPDATE inventory SET reserved_qty = 0')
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
    expect(res.body.orders).toHaveLength(1)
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
      total: 1,
      total_pages: 1,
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
    expect(onlyReceived.body.orders.map((o) => o.orderid)).toEqual([orderA.orderid])

    const onlyProcessing = await auth(request(app).get('/api/me/orders').query({ status: 'processing' }), MEMBER01)
    expect(onlyProcessing.status).toBe(200)
    expect(onlyProcessing.body.orders.map((o) => o.orderid)).toEqual([orderB.orderid])

    // 分頁：共 2 筆，每頁 1 筆，最新在前
    const page1 = await auth(request(app).get('/api/me/orders').query({ page: '1', limit: '1' }), MEMBER01)
    expect(page1.status).toBe(200)
    expect(page1.body.orders.map((o) => o.orderid)).toEqual([orderB.orderid])
    expect(page1.body.pagination).toEqual({ page: 1, limit: 1, total: 2, total_pages: 2 })

    const page2 = await auth(request(app).get('/api/me/orders').query({ page: '2', limit: '1' }), MEMBER01)
    expect(page2.status).toBe(200)
    expect(page2.body.orders.map((o) => o.orderid)).toEqual([orderA.orderid])
    expect(page2.body.pagination).toEqual({ page: 2, limit: 1, total: 2, total_pages: 2 })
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
