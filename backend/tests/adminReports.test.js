import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { app } from '../src/app.js'
import { pool } from '../src/db.js'
import { signToken } from '../src/middleware/auth.js'

const adminToken = () => signToken(1)
const salesToken = () => signToken(2)
const warehouseToken = () => signToken(3)
const customerToken = () => signToken(6)

const auth = (req, token = salesToken()) => req.set('Authorization', `Bearer ${token}`)

const createdOrderIds = []

async function insertOrder({ orderTime, status, subtotal, tax, total, storeid, shipStoreid = null }) {
  const { rows } = await pool.query(
    `INSERT INTO orders (
       customer_id, order_time, recipient, recv_phone, ship_address,
       ship_method, payment_method, subtotal, discount_amt, coin_used, shipping_fee, tax, total, status
     )
     VALUES (6, $1::timestamptz, '林小美', '0912-345-678', '106 台北市大安區忠孝東路三段 1 號',
             'home_delivery', 'credit_card', $2, 0, 0, 0, $3, $4, $5)
     RETURNING orderid`,
    [orderTime, subtotal, tax, total, status],
  )
  const orderid = rows[0].orderid
  createdOrderIds.push(orderid)

  await pool.query(
    `INSERT INTO order_item (
       orderid, line_no, productid, reserved_storeid, ship_storeid,
       product_name, unit_price, quantity, item_subtotal
     )
     VALUES ($1, 1, 15, $2, $3, 'ASUS DUAL GeForce RTX 4060 O8G 顯示卡', $4, 1, $4)`,
    [orderid, storeid, shipStoreid, subtotal],
  )
  return orderid
}

beforeAll(async () => {
  // 使用獨立歷史區間 2025-01 ~ 2025-02 避免與其他測試資料互相干擾
  // 2025-01-06（週一）、2025-01-08（週三）同屬 2025-01-06 當週與 2025-01 當月
  await insertOrder({
    orderTime: '2025-01-06T10:00:00+08:00',
    status: 'closed',
    subtotal: 1000,
    tax: 50,
    total: 1050,
    storeid: 1,
    shipStoreid: 1,
  })
  await insertOrder({
    orderTime: '2025-01-08T14:00:00+08:00',
    status: 'processing',
    subtotal: 2000,
    tax: 100,
    total: 2100,
    storeid: 1,
  })
  // 同日不同倉庫（台中物流中心）
  await insertOrder({
    orderTime: '2025-01-08T16:00:00+08:00',
    status: 'shipping',
    subtotal: 3000,
    tax: 150,
    total: 3150,
    storeid: 2,
    shipStoreid: 2,
  })
  // 同月不同週（2025-01-20 週一）
  await insertOrder({
    orderTime: '2025-01-20T09:00:00+08:00',
    status: 'received',
    subtotal: 4000,
    tax: 200,
    total: 4200,
    storeid: 1,
  })
  // 次月（2025-02-05 週三，當週起始日 2025-02-03）
  await insertOrder({
    orderTime: '2025-02-05T11:00:00+08:00',
    status: 'closed',
    subtotal: 5000,
    tax: 250,
    total: 5250,
    storeid: 2,
    shipStoreid: 2,
  })
  // 已取消訂單：應被報表排除
  await insertOrder({
    orderTime: '2025-01-06T12:00:00+08:00',
    status: 'cancelled',
    subtotal: 9000,
    tax: 450,
    total: 9450,
    storeid: 1,
  })
})

afterAll(async () => {
  if (createdOrderIds.length) {
    await pool.query('DELETE FROM order_item WHERE orderid = ANY($1::int[])', [createdOrderIds])
    await pool.query('DELETE FROM orders WHERE orderid = ANY($1::int[])', [createdOrderIds])
  }
  await pool.end()
})

describe('後台銷售報表權限控管（WMBS-N-503）', () => {
  it('未登入回 401', async () => {
    const res = await request(app).get('/api/admin/reports/sales')
    expect(res.status).toBe(401)
  })

  it.each([
    ['會員', customerToken],
    ['倉管人員', warehouseToken],
  ])('%s存取回 403', async (_, tokenFn) => {
    const res = await auth(request(app).get('/api/admin/reports/sales'), tokenFn())
    expect(res.status).toBe(403)
  })

  it.each([
    ['銷售人員', salesToken],
    ['系統管理員', adminToken],
  ])('%s可存取銷售報表', async (_, tokenFn) => {
    const res = await auth(request(app).get('/api/admin/reports/sales'), tokenFn())
    expect(res.status).toBe(200)
    expect(res.body.period).toBe('day')
    expect(Array.isArray(res.body.rows)).toBe(true)
  })
})

describe('GET /api/admin/reports/sales 參數驗證', () => {
  it('無效 period 回 400', async () => {
    const res = await auth(request(app).get('/api/admin/reports/sales').query({ period: 'year' }))
    expect(res.status).toBe(400)
  })

  it('不合法的日期格式或日期區間回 400', async () => {
    expect((await auth(request(app).get('/api/admin/reports/sales').query({ from: '2025/01/01' }))).status).toBe(400)
    expect((await auth(request(app).get('/api/admin/reports/sales').query({ to: '2025-02-30' }))).status).toBe(400)
    expect(
      (await auth(request(app).get('/api/admin/reports/sales').query({ from: '2025-02-01', to: '2025-01-01' }))).status,
    ).toBe(400)
  })
})

describe('GET /api/admin/reports/sales 日／週／月彙總與排除 cancelled（RPS-F-001、WMBS-F-018）', () => {
  it('日報表依日期與倉庫彙總、排除 cancelled 並回傳正確數值型別', async () => {
    const res = await auth(
      request(app).get('/api/admin/reports/sales').query({
        period: 'day',
        from: '2025-01-01',
        to: '2025-02-28',
      }),
    )

    expect(res.status).toBe(200)
    expect(res.body.period).toBe('day')
    expect(res.body.from).toBe('2025-01-01')
    expect(res.body.to).toBe('2025-02-28')
    expect(res.body.summary).toEqual({
      total_orders: 5,
      total_sales: 15750,
      avg_order_value: 3150,
    })
    expect(res.body.rows).toEqual([
      { period_start: '2025-02-05', storeid: 2, warehouse_name: '台中物流中心', order_count: 1, total_sales: 5250 },
      { period_start: '2025-01-20', storeid: 1, warehouse_name: '台北物流中心', order_count: 1, total_sales: 4200 },
      { period_start: '2025-01-08', storeid: 1, warehouse_name: '台北物流中心', order_count: 1, total_sales: 2100 },
      { period_start: '2025-01-08', storeid: 2, warehouse_name: '台中物流中心', order_count: 1, total_sales: 3150 },
      { period_start: '2025-01-06', storeid: 1, warehouse_name: '台北物流中心', order_count: 1, total_sales: 1050 },
    ])
    for (const row of res.body.rows) {
      expect(typeof row.storeid).toBe('number')
      expect(typeof row.order_count).toBe('number')
      expect(typeof row.total_sales).toBe('number')
    }
  })

  it('週報表將同週（2025-01-06 與 2025-01-08）依倉庫彙總至週一起始日', async () => {
    const res = await auth(
      request(app).get('/api/admin/reports/sales').query({
        period: 'week',
        from: '2025-01-01',
        to: '2025-02-28',
      }),
    )

    expect(res.status).toBe(200)
    expect(res.body.rows).toEqual([
      { period_start: '2025-02-03', storeid: 2, warehouse_name: '台中物流中心', order_count: 1, total_sales: 5250 },
      { period_start: '2025-01-20', storeid: 1, warehouse_name: '台北物流中心', order_count: 1, total_sales: 4200 },
      { period_start: '2025-01-06', storeid: 1, warehouse_name: '台北物流中心', order_count: 2, total_sales: 3150 },
      { period_start: '2025-01-06', storeid: 2, warehouse_name: '台中物流中心', order_count: 1, total_sales: 3150 },
    ])
  })

  it('月報表將同月依倉庫彙總至月初起始日', async () => {
    const res = await auth(
      request(app).get('/api/admin/reports/sales').query({
        period: 'month',
        from: '2025-01-01',
        to: '2025-02-28',
      }),
    )

    expect(res.status).toBe(200)
    expect(res.body.rows).toEqual([
      { period_start: '2025-02-01', storeid: 2, warehouse_name: '台中物流中心', order_count: 1, total_sales: 5250 },
      { period_start: '2025-01-01', storeid: 1, warehouse_name: '台北物流中心', order_count: 3, total_sales: 7350 },
      { period_start: '2025-01-01', storeid: 2, warehouse_name: '台中物流中心', order_count: 1, total_sales: 3150 },
    ])
  })

  it('日期區間篩選正確且無資料區間回傳空陣列與零值 summary', async () => {
    const filtered = await auth(
      request(app).get('/api/admin/reports/sales').query({
        period: 'day',
        from: '2025-01-07',
        to: '2025-01-25',
      }),
    )
    expect(filtered.status).toBe(200)
    expect(filtered.body.summary).toEqual({
      total_orders: 3,
      total_sales: 9450,
      avg_order_value: 3150,
    })
    expect(filtered.body.rows).toHaveLength(3)

    const empty = await auth(
      request(app).get('/api/admin/reports/sales').query({
        period: 'day',
        from: '2020-01-01',
        to: '2020-01-31',
      }),
    )
    expect(empty.status).toBe(200)
    expect(empty.body.summary).toEqual({
      total_orders: 0,
      total_sales: 0,
      avg_order_value: 0,
    })
    expect(empty.body.rows).toEqual([])
  })
})
