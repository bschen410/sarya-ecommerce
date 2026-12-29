import request from 'supertest'
import { afterAll, describe, expect, it } from 'vitest'
import { app } from '../src/app.js'
import { pool } from '../src/db.js'
import { signToken } from '../src/middleware/auth.js'

afterAll(() => pool.end())

const adminToken = () => signToken(1)
const salesToken = () => signToken(2)
const warehouseToken = () => signToken(3)
const customerToken = () => signToken(6)

const auth = (req, token = salesToken()) => req.set('Authorization', `Bearer ${token}`)

// 透過真實下單 API 建立測試訂單（商品 15 售價 9990、無特價、台北倉有庫存）
async function placeTestOrder({ coinUsed = 0 } = {}) {
  const token = customerToken()
  await auth(request(app).post('/api/cart/items').send({ productid: 15, quantity: 1 }), token)
  const preview = await auth(
    request(app).post('/api/checkout/preview').send({
      productids: [15],
      ship_method: 'home_delivery',
      coin_used: coinUsed,
    }),
    token,
  )
  const created = await auth(
    request(app).post('/api/orders').send({
      productids: [15],
      ship_method: 'home_delivery',
      coin_used: coinUsed,
      address_id: 1,
      payment_method: 'credit_card',
      expected_total: preview.body.total,
    }),
    token,
  )
  expect(created.status).toBe(201)
  return created.body
}

describe('後台訂單權限控管（WMBS-N-503）', () => {
  it('未登入回 401', async () => {
    const res = await request(app).get('/api/admin/orders')
    expect(res.status).toBe(401)
  })

  it.each([
    ['會員', customerToken],
    ['倉管人員', warehouseToken],
  ])('%s存取回 403', async (_, tokenFn) => {
    const res = await auth(request(app).get('/api/admin/orders'), tokenFn())
    expect(res.status).toBe(403)
  })

  it.each([
    ['銷售人員', salesToken],
    ['系統管理員', adminToken],
  ])('%s可存取列表', async (_, tokenFn) => {
    const res = await auth(request(app).get('/api/admin/orders'), tokenFn())
    expect(res.status).toBe(200)
    expect(Array.isArray(res.body.orders)).toBe(true)
  })
})

describe('GET /api/admin/orders 查詢與篩選（OMS-F-002）', () => {
  it('依狀態、日期區間與會員關鍵字篩選訂單', async () => {
    const order = await placeTestOrder()
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date())

    const byStatus = await auth(request(app).get('/api/admin/orders').query({ status: 'received' }))
    expect(byStatus.status).toBe(200)
    expect(byStatus.body.orders.some((o) => o.orderid === order.orderid)).toBe(true)

    const byMember = await auth(request(app).get('/api/admin/orders').query({ customer: 'member01' }))
    expect(byMember.status).toBe(200)
    expect(byMember.body.orders.some((o) => o.orderid === order.orderid)).toBe(true)

    const byDate = await auth(request(app).get('/api/admin/orders').query({ from: today, to: today }))
    expect(byDate.status).toBe(200)
    expect(byDate.body.orders.some((o) => o.orderid === order.orderid)).toBe(true)

    const emptyDate = await auth(request(app).get('/api/admin/orders').query({ from: '2020-01-01', to: '2020-01-02' }))
    expect(emptyDate.status).toBe(200)
    expect(emptyDate.body.orders).toEqual([])
  })

  it('不合法的篩選參數回 400', async () => {
    expect((await auth(request(app).get('/api/admin/orders').query({ status: 'invalid' }))).status).toBe(400)
    expect((await auth(request(app).get('/api/admin/orders').query({ from: '2026/01/01' }))).status).toBe(400)
    expect((await auth(request(app).get('/api/admin/orders').query({ from: '2026-12-31', to: '2026-12-01' }))).status).toBe(400)
  })

  it('GET /api/admin/orders/:id 回傳明細、倉庫與狀態歷程，不存在回 404', async () => {
    const order = await placeTestOrder()
    const res = await auth(request(app).get(`/api/admin/orders/${order.orderid}`))
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      orderid: order.orderid,
      customer_loginid: 'member01',
      status: 'received',
    })
    expect(res.body.items).toHaveLength(1)
    expect(res.body.items[0].reserved_store_name).toBeTruthy()
    expect(res.body.logs).toHaveLength(1)
    expect(res.body.logs[0].new_status).toBe('received')

    expect((await auth(request(app).get('/api/admin/orders/999999'))).status).toBe(404)
    expect((await auth(request(app).get('/api/admin/orders/abc'))).status).toBe(400)
  })
})

describe('PATCH /api/admin/orders/:id/status 狀態推進與 BR-010（OMS-F-006、OMS-F-003）', () => {
  it('依序推進 received -> processing -> shipping -> closed 並記錄經辦人至 order_log', async () => {
    const order = await placeTestOrder()

    for (const next of ['processing', 'shipping', 'closed']) {
      const res = await auth(
        request(app).patch(`/api/admin/orders/${order.orderid}/status`).send({ status: next }),
        salesToken(),
      )
      expect(res.status).toBe(200)
      expect(res.body.status).toBe(next)
    }

    const detail = await auth(request(app).get(`/api/admin/orders/${order.orderid}`))
    expect(detail.body.logs.map((l) => [l.old_status, l.new_status, l.employee_id])).toEqual([
      [null, 'received', null],
      ['received', 'processing', 2],
      ['processing', 'shipping', 2],
      ['shipping', 'closed', 2],
    ])
  })

  it('非法狀態轉換由 trigger 擋下回 409 與 BR-010', async () => {
    const order = await placeTestOrder()

    // received 不可直接跳到 shipping 或 closed
    const skipToShipping = await auth(
      request(app).patch(`/api/admin/orders/${order.orderid}/status`).send({ status: 'shipping' }),
    )
    expect(skipToShipping.status).toBe(409)
    expect(skipToShipping.body.code).toBe('BR-010')
    expect(skipToShipping.body.message).toContain('received')

    // 推進到 closed 後不可再改為 cancelled
    await auth(request(app).patch(`/api/admin/orders/${order.orderid}/status`).send({ status: 'processing' }))
    await auth(request(app).patch(`/api/admin/orders/${order.orderid}/status`).send({ status: 'shipping' }))
    await auth(request(app).patch(`/api/admin/orders/${order.orderid}/status`).send({ status: 'closed' }))

    const cancelClosed = await auth(
      request(app).patch(`/api/admin/orders/${order.orderid}/status`).send({ status: 'cancelled' }),
    )
    expect(cancelClosed.status).toBe(409)
    expect(cancelClosed.body.code).toBe('BR-010')
  })

  it('取消訂單時釋放預扣庫存、退還沙幣並寫 order_log 與 coin_log', async () => {
    const beforeCoin = (await pool.query('SELECT sand_coin FROM customer WHERE customer_id = 6')).rows[0].sand_coin
    const beforeReserved = (
      await pool.query('SELECT COALESCE(SUM(reserved_qty), 0)::int AS r FROM inventory WHERE productid = 15')
    ).rows[0].r

    const order = await placeTestOrder({ coinUsed: 50 })

    const cancelled = await auth(
      request(app).patch(`/api/admin/orders/${order.orderid}/status`).send({ status: 'cancelled' }),
      adminToken(),
    )
    expect(cancelled.status).toBe(200)
    expect(cancelled.body.status).toBe('cancelled')
    expect(cancelled.body.payment.status).toBe('refunded')
    expect(cancelled.body.logs.at(-1)).toMatchObject({
      old_status: 'received',
      new_status: 'cancelled',
      employee_id: 1,
    })

    const afterCoin = (await pool.query('SELECT sand_coin FROM customer WHERE customer_id = 6')).rows[0].sand_coin
    const afterReserved = (
      await pool.query('SELECT COALESCE(SUM(reserved_qty), 0)::int AS r FROM inventory WHERE productid = 15')
    ).rows[0].r

    expect(afterCoin).toBe(beforeCoin)
    expect(afterReserved).toBe(beforeReserved)
  })
})
