import request from 'supertest'
import { afterAll, describe, expect, it } from 'vitest'
import { app } from '../src/app.js'
import { pool } from '../src/db.js'
import { signToken } from '../src/middleware/auth.js'

afterAll(() => pool.end())

const ADMIN_ID = 1
const SALES_ID = 2
const WAREHOUSE_ID = 3
const MEMBER01_ID = 6
const MEMBER03_ID = 8

const authHeader = (userId) => ({ Authorization: `Bearer ${signToken(userId)}` })

// 透過真實下單 API 建立測試訂單（商品 15 售價 9990、無特價）
async function placeOrder(customerId, { coinUsed = 0, addressId } = {}) {
  const header = authHeader(customerId)
  let targetAddressId = addressId
  if (!targetAddressId) {
    const addrRes = await request(app).get('/api/addresses').set(header)
    targetAddressId = addrRes.body[0].address_id
  }

  await request(app).post('/api/cart/items').set(header).send({ productid: 15, quantity: 1 })
  const preview = await request(app)
    .post('/api/checkout/preview')
    .set(header)
    .send({
      productids: [15],
      ship_method: 'home_delivery',
      coin_used: coinUsed,
    })
  expect(preview.status).toBe(200)

  const created = await request(app)
    .post('/api/orders')
    .set(header)
    .send({
      productids: [15],
      ship_method: 'home_delivery',
      coin_used: coinUsed,
      address_id: targetAddressId,
      payment_method: 'credit_card',
      expected_total: preview.body.total,
    })
  expect(created.status).toBe(201)
  return created.body
}

async function getSandCoin(customerId) {
  const { rows } = await pool.query('SELECT sand_coin FROM customer WHERE customer_id = $1', [customerId])
  return Number(rows[0].sand_coin)
}

describe('訂單結案自動回饋沙幣（DPS-F-005、BR-018）', () => {
  it('訂單由 shipping -> closed 時依實付金額 1% 無條件捨去自動入帳並寫入 coin_log', async () => {
    const coinBefore = await getSandCoin(MEMBER01_ID)
    const order = await placeOrder(MEMBER01_ID)
    const expectedEarn = Math.floor(Number(order.total) / 100)
    expect(expectedEarn).toBeGreaterThan(0)

    // received -> processing -> shipping 階段不應先入帳
    await request(app).patch(`/api/admin/orders/${order.orderid}/status`).set(authHeader(SALES_ID)).send({ status: 'processing' })
    await request(app).patch(`/api/admin/orders/${order.orderid}/status`).set(authHeader(SALES_ID)).send({ status: 'shipping' })
    expect(await getSandCoin(MEMBER01_ID)).toBe(coinBefore)

    // shipping -> closed 自動入帳
    const closed = await request(app)
      .patch(`/api/admin/orders/${order.orderid}/status`)
      .set(authHeader(SALES_ID))
      .send({ status: 'closed' })
    expect(closed.status).toBe(200)
    expect(closed.body.status).toBe('closed')
    expect(closed.body.earned_coins).toBe(expectedEarn)

    expect(await getSandCoin(MEMBER01_ID)).toBe(coinBefore + expectedEarn)

    const { rows: logs } = await pool.query(
      "SELECT customer_id, orderid, points, type FROM coin_log WHERE orderid = $1 AND type = 'earn'",
      [order.orderid],
    )
    expect(logs).toHaveLength(1)
    expect(logs[0]).toEqual({
      customer_id: MEMBER01_ID,
      orderid: order.orderid,
      points: expectedEarn,
      type: 'earn',
    })
  })

  it('訂單實付金額小於 100（回饋點數為 0）時不更新餘額亦不寫入 coin_log', async () => {
    const coinBefore = await getSandCoin(MEMBER03_ID)
    // 建立一筆 total = 84 (< 100) 且狀態為 shipping 的測試訂單（符合 BR-005）
    const { rows } = await pool.query(
      `INSERT INTO orders (customer_id, recipient, recv_phone, ship_address, ship_method, payment_method,
                           subtotal, discount_amt, coin_used, shipping_fee, tax, total, status)
       VALUES ($1, '陳志明', '0933-444-555', '800 高雄市新興區中正三路 1 號', 'store_pickup', 'credit_card',
               80.00, 0.00, 0, 0.00, 4.00, 84.00, 'shipping')
       RETURNING orderid`,
      [MEMBER03_ID],
    )
    const orderid = rows[0].orderid

    const closed = await request(app)
      .patch(`/api/admin/orders/${orderid}/status`)
      .set(authHeader(SALES_ID))
      .send({ status: 'closed' })
    expect(closed.status).toBe(200)
    expect(closed.body.status).toBe('closed')
    expect(closed.body.earned_coins).toBe(0)

    expect(await getSandCoin(MEMBER03_ID)).toBe(coinBefore)
    const { rows: logs } = await pool.query('SELECT 1 FROM coin_log WHERE orderid = $1', [orderid])
    expect(logs).toHaveLength(0)
  })

  it('重複結案（循序或併發）不會重複入帳沙幣', async () => {
    const coinBefore = await getSandCoin(MEMBER01_ID)
    const order = await placeOrder(MEMBER01_ID)
    const expectedEarn = Math.floor(Number(order.total) / 100)

    await request(app).patch(`/api/admin/orders/${order.orderid}/status`).set(authHeader(SALES_ID)).send({ status: 'processing' })
    await request(app).patch(`/api/admin/orders/${order.orderid}/status`).set(authHeader(SALES_ID)).send({ status: 'shipping' })

    // 併發送出兩次結案請求
    const [res1, res2] = await Promise.all([
      request(app).patch(`/api/admin/orders/${order.orderid}/status`).set(authHeader(SALES_ID)).send({ status: 'closed' }),
      request(app).patch(`/api/admin/orders/${order.orderid}/status`).set(authHeader(ADMIN_ID)).send({ status: 'closed' }),
    ])
    const statuses = [res1.status, res2.status].sort((a, b) => a - b)
    expect(statuses).toEqual([200, 400])

    // 再次循序結案也應回 400
    const res3 = await request(app)
      .patch(`/api/admin/orders/${order.orderid}/status`)
      .set(authHeader(SALES_ID))
      .send({ status: 'closed' })
    expect(res3.status).toBe(400)

    expect(await getSandCoin(MEMBER01_ID)).toBe(coinBefore + expectedEarn)
    const { rows: logs } = await pool.query(
      "SELECT * FROM coin_log WHERE orderid = $1 AND type = 'earn'",
      [order.orderid],
    )
    expect(logs).toHaveLength(1)
  })
})

describe('沙幣結帳折抵與取消退還流程（SCS-F-005、BR-018）', () => {
  it('會員下單折抵沙幣寫入 redeem，會員取消訂單後退還餘額並寫入 refund', async () => {
    const coinBefore = await getSandCoin(MEMBER01_ID)
    const order = await placeOrder(MEMBER01_ID, { coinUsed: 40 })

    expect(await getSandCoin(MEMBER01_ID)).toBe(coinBefore - 40)

    const cancelRes = await request(app)
      .post(`/api/me/orders/${order.orderid}/cancel`)
      .set(authHeader(MEMBER01_ID))
    expect(cancelRes.status).toBe(200)
    expect(cancelRes.body.status).toBe('cancelled')
    expect(await getSandCoin(MEMBER01_ID)).toBe(coinBefore)

    const { rows: logs } = await pool.query(
      'SELECT points, type FROM coin_log WHERE orderid = $1 ORDER BY log_id ASC',
      [order.orderid],
    )
    expect(logs).toEqual([
      { points: -40, type: 'redeem' },
      { points: 40, type: 'refund' },
    ])
  })
})

describe('GET /api/account/coins 會員沙幣餘額與異動紀錄（WMBS-F-010、WMBS-N-503）', () => {
  it('未登入回 401，非會員角色回 403', async () => {
    expect((await request(app).get('/api/account/coins')).status).toBe(401)
    expect((await request(app).get('/api/account/coins').set(authHeader(ADMIN_ID))).status).toBe(403)
    expect((await request(app).get('/api/account/coins').set(authHeader(SALES_ID))).status).toBe(403)
    expect((await request(app).get('/api/account/coins').set(authHeader(WAREHOUSE_ID))).status).toBe(403)
  })

  it('回傳目前會員的沙幣餘額與依時間新到舊排序的異動紀錄（數值欄位為 Number）', async () => {
    const expectedBalance = await getSandCoin(MEMBER01_ID)
    const res = await request(app).get('/api/account/coins').set(authHeader(MEMBER01_ID))
    expect(res.status).toBe(200)
    expect(typeof res.body.sand_coin).toBe('number')
    expect(res.body.sand_coin).toBe(expectedBalance)
    expect(Array.isArray(res.body.logs)).toBe(true)
    expect(res.body.logs.length).toBeGreaterThan(0)

    for (const log of res.body.logs) {
      expect(typeof log.log_id).toBe('number')
      expect(typeof log.points).toBe('number')
      expect(['earn', 'redeem', 'refund']).toContain(log.type)
      expect(typeof log.created_at).toBe('string')
      if (log.orderid !== null) expect(typeof log.orderid).toBe('number')
    }

    // 確認排序為 created_at DESC, log_id DESC
    for (let i = 1; i < res.body.logs.length; i++) {
      const prevTime = new Date(res.body.logs[i - 1].created_at).getTime()
      const currTime = new Date(res.body.logs[i].created_at).getTime()
      expect(prevTime >= currTime).toBe(true)
      if (prevTime === currTime) {
        expect(res.body.logs[i - 1].log_id).toBeGreaterThan(res.body.logs[i].log_id)
      }
    }
  })

  it('支援以 type=earn|redeem|refund 篩選，非法 type 回 400', async () => {
    for (const type of ['earn', 'redeem', 'refund']) {
      const res = await request(app)
        .get('/api/account/coins')
        .query({ type })
        .set(authHeader(MEMBER01_ID))
      expect(res.status).toBe(200)
      expect(res.body.logs.length).toBeGreaterThan(0)
      expect(res.body.logs.every((l) => l.type === type)).toBe(true)
    }

    const bad = await request(app)
      .get('/api/account/coins')
      .query({ type: 'bonus' })
      .set(authHeader(MEMBER01_ID))
    expect(bad.status).toBe(400)
  })
})
