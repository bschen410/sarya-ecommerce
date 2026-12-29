import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { app } from '../src/app.js'
import { pool } from '../src/db.js'
import { signToken } from '../src/middleware/auth.js'

const adminToken = () => signToken(1)
const salesToken = () => signToken(2)
const whTpeToken = () => signToken(3) // 台北物流中心 (storeid = 1)
const customerToken = () => signToken(6)

const auth = (req, token = adminToken()) => req.set('Authorization', `Bearer ${token}`)

const createdOrderIds = []

async function insertOrderWithItems({ orderTime, status, subtotal, tax, total, items }) {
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

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]
    await pool.query(
      `INSERT INTO order_item (
         orderid, line_no, productid, reserved_storeid, ship_storeid,
         product_name, unit_price, quantity, item_subtotal
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        orderid,
        i + 1,
        item.productid,
        item.storeid,
        item.shipStoreid ?? null,
        item.productName,
        item.unitPrice,
        item.quantity,
        item.itemSubtotal,
      ],
    )
  }

  return orderid
}

beforeAll(async () => {
  // 使用獨立歷史區間 2024-06 避免與 seed 或其他測試互相干擾
  // 訂單 1（台北倉）：商品 1（CPU, 高單價低數量 1 件, 15990）
  await insertOrderWithItems({
    orderTime: '2024-06-05T10:00:00+08:00',
    status: 'closed',
    subtotal: 15990,
    tax: 800,
    total: 16790,
    items: [
      {
        productid: 1,
        storeid: 1,
        shipStoreid: 1,
        productName: 'AMD Ryzen 7 9800X3D 8核16緒 處理器',
        unitPrice: 15990,
        quantity: 1,
        itemSubtotal: 15990,
      },
    ],
  })

  // 訂單 2（台北倉）：商品 16（SSD, 付費 2 件 + 贈品 2 件 = 總計 4 件, 10980）
  await insertOrderWithItems({
    orderTime: '2024-06-10T14:30:00+08:00',
    status: 'processing',
    subtotal: 10980,
    tax: 549,
    total: 11529,
    items: [
      {
        productid: 16,
        storeid: 1,
        productName: 'Samsung 990 PRO 2TB PCIe 4.0 NVMe SSD',
        unitPrice: 5490,
        quantity: 2,
        itemSubtotal: 10980,
      },
      {
        productid: 16,
        storeid: 1,
        productName: 'Samsung 990 PRO 2TB PCIe 4.0 NVMe SSD',
        unitPrice: 0,
        quantity: 2,
        itemSubtotal: 0,
      },
    ],
  })

  // 訂單 3（台中倉）：商品 16（SSD, 付費 1 件, 5490）
  await insertOrderWithItems({
    orderTime: '2024-06-15T11:00:00+08:00',
    status: 'shipping',
    subtotal: 5490,
    tax: 275,
    total: 5765,
    items: [
      {
        productid: 16,
        storeid: 2,
        shipStoreid: 2,
        productName: 'Samsung 990 PRO 2TB PCIe 4.0 NVMe SSD',
        unitPrice: 5490,
        quantity: 1,
        itemSubtotal: 5490,
      },
    ],
  })

  // 訂單 4（已取消，應排除）：商品 1（10 件）
  await insertOrderWithItems({
    orderTime: '2024-06-12T12:00:00+08:00',
    status: 'cancelled',
    subtotal: 159900,
    tax: 7995,
    total: 167895,
    items: [
      {
        productid: 1,
        storeid: 1,
        productName: 'AMD Ryzen 7 9800X3D 8核16緒 處理器',
        unitPrice: 15990,
        quantity: 10,
        itemSubtotal: 159900,
      },
    ],
  })
})

afterAll(async () => {
  if (createdOrderIds.length) {
    await pool.query('DELETE FROM order_item WHERE orderid = ANY($1::int[])', [createdOrderIds])
    await pool.query('DELETE FROM orders WHERE orderid = ANY($1::int[])', [createdOrderIds])
  }
  await pool.end()
})

describe('GET /api/admin/reports/stock 庫存報表（RPS-F-002、WMBS-N-503）', () => {
  it('未登入回 401，會員與銷售人員回 403', async () => {
    expect((await request(app).get('/api/admin/reports/stock')).status).toBe(401)
    expect((await auth(request(app).get('/api/admin/reports/stock'), customerToken())).status).toBe(403)
    expect((await auth(request(app).get('/api/admin/reports/stock'), salesToken())).status).toBe(403)
  })

  it('倉管人員僅見所屬倉庫，指定他倉回 403', async () => {
    const own = await auth(request(app).get('/api/admin/reports/stock'), whTpeToken())
    expect(own.status).toBe(200)
    expect(own.body.scope).toEqual({ is_admin: false, storeid: 1 })
    expect(own.body.warehouses).toHaveLength(1)
    expect(own.body.warehouses[0].storeid).toBe(1)
    expect(own.body.rows.length).toBeGreaterThan(0)
    expect(own.body.rows.every((r) => r.storeid === 1)).toBe(true)

    const sameStore = await auth(
      request(app).get('/api/admin/reports/stock').query({ storeid: 1 }),
      whTpeToken(),
    )
    expect(sameStore.status).toBe(200)

    const crossStore = await auth(
      request(app).get('/api/admin/reports/stock').query({ storeid: 2 }),
      whTpeToken(),
    )
    expect(crossStore.status).toBe(403)
  })

  it('管理員可查全倉與指定倉，且摘要與欄位型別正確', async () => {
    const allRes = await auth(request(app).get('/api/admin/reports/stock'), adminToken())
    expect(allRes.status).toBe(200)
    expect(allRes.body.scope).toEqual({ is_admin: true, storeid: null })
    expect(allRes.body.warehouses.length).toBeGreaterThanOrEqual(3)

    const storeIds = new Set(allRes.body.rows.map((r) => r.storeid))
    expect(storeIds.size).toBeGreaterThan(1)

    const { summary, rows, low_stock_items } = allRes.body
    expect(typeof summary.total_sku).toBe('number')
    expect(typeof summary.total_on_hand).toBe('number')
    expect(typeof summary.total_reserved).toBe('number')
    expect(typeof summary.total_available).toBe('number')
    expect(typeof summary.total_stock_value).toBe('number')
    expect(typeof summary.low_stock_count).toBe('number')

    const expectedOnHand = rows.reduce((acc, r) => acc + r.on_hand_qty, 0)
    const expectedReserved = rows.reduce((acc, r) => acc + r.reserved_qty, 0)
    const expectedAvailable = rows.reduce((acc, r) => acc + r.available_qty, 0)
    const expectedValue = Number(rows.reduce((acc, r) => acc + r.stock_value, 0).toFixed(2))
    const expectedSku = new Set(rows.map((r) => r.productid)).size

    expect(summary.total_sku).toBe(expectedSku)
    expect(summary.total_on_hand).toBe(expectedOnHand)
    expect(summary.total_reserved).toBe(expectedReserved)
    expect(summary.total_available).toBe(expectedAvailable)
    expect(summary.total_stock_value).toBe(expectedValue)
    expect(summary.low_stock_count).toBe(low_stock_items.length)

    for (const row of rows.slice(0, 5)) {
      expect(typeof row.unit_price).toBe('number')
      expect(typeof row.stock_value).toBe('number')
      expect(row.available_qty).toBe(row.on_hand_qty - row.reserved_qty)
      expect(row.stock_value).toBe(Number((row.on_hand_qty * row.unit_price).toFixed(2)))
      expect(row.is_low_stock).toBe(row.available_qty <= 5)
    }

    const store2Res = await auth(
      request(app).get('/api/admin/reports/stock').query({ storeid: 2 }),
      adminToken(),
    )
    expect(store2Res.status).toBe(200)
    expect(store2Res.body.rows.length).toBeGreaterThan(0)
    expect(store2Res.body.rows.every((r) => r.storeid === 2)).toBe(true)
  })

  it('支援 low_stock_threshold、only_low_stock 與 category（含父分類遞迴）篩選', async () => {
    const lowOnly = await auth(
      request(app).get('/api/admin/reports/stock').query({
        low_stock_threshold: 10,
        only_low_stock: 'true',
      }),
      adminToken(),
    )
    expect(lowOnly.status).toBe(200)
    expect(lowOnly.body.rows.every((r) => r.available_qty <= 10 && r.is_low_stock)).toBe(true)
    expect(lowOnly.body.low_stock_items).toEqual(lowOnly.body.rows)

    const storageCat = await auth(
      request(app).get('/api/admin/reports/stock').query({ category: 'storage' }),
      adminToken(),
    )
    expect(storageCat.status).toBe(200)
    expect(storageCat.body.rows.length).toBeGreaterThan(0)
    expect(storageCat.body.rows.every((r) => ['storage', 'ssd', 'hdd'].includes(r.category))).toBe(true)
  })

  it('參數格式錯誤回 400', async () => {
    expect(
      (await auth(request(app).get('/api/admin/reports/stock').query({ storeid: '0' }))).status,
    ).toBe(400)
    expect(
      (await auth(request(app).get('/api/admin/reports/stock').query({ storeid: 'abc' }))).status,
    ).toBe(400)
    expect(
      (await auth(request(app).get('/api/admin/reports/stock').query({ low_stock_threshold: '-1' }))).status,
    ).toBe(400)
    expect(
      (await auth(request(app).get('/api/admin/reports/stock').query({ only_low_stock: 'yes' }))).status,
    ).toBe(400)
  })
})

describe('GET /api/admin/reports/products 商品銷售統計（RPS-F-003、WMBS-N-503）', () => {
  it('未登入回 401，會員回 403，銷售／倉管／管理員可存取', async () => {
    expect((await request(app).get('/api/admin/reports/products')).status).toBe(401)
    expect((await auth(request(app).get('/api/admin/reports/products'), customerToken())).status).toBe(403)
    expect((await auth(request(app).get('/api/admin/reports/products'), salesToken())).status).toBe(200)
    expect((await auth(request(app).get('/api/admin/reports/products'), whTpeToken())).status).toBe(200)
    expect((await auth(request(app).get('/api/admin/reports/products'), adminToken())).status).toBe(200)
  })

  it('正確統計日期區間、排除 cancelled、區分 paid_qty/gift_qty 並支援排序', async () => {
    // 預設 revenue_desc：商品 16（16470）> 商品 1（15990）
    const byRev = await auth(
      request(app).get('/api/admin/reports/products').query({
        from: '2024-06-01',
        to: '2024-06-30',
      }),
      salesToken(),
    )
    expect(byRev.status).toBe(200)
    expect(byRev.body.sort).toBe('revenue_desc')
    expect(byRev.body.summary).toEqual({
      total_products: 2,
      total_qty: 6,
      total_revenue: 32460,
    })
    expect(byRev.body.rows).toEqual([
      {
        productid: 16,
        model: 'MZ-V9P2T0BW',
        product_name: 'Samsung 990 PRO 2TB PCIe 4.0 NVMe SSD',
        brand: 'Samsung',
        category: 'ssd',
        total_qty: 5,
        paid_qty: 3,
        gift_qty: 2,
        order_count: 2,
        total_revenue: 16470,
      },
      {
        productid: 1,
        model: '100-100001084WOF',
        product_name: 'AMD Ryzen 7 9800X3D 8核16緒 處理器',
        brand: 'AMD',
        category: 'cpu',
        total_qty: 1,
        paid_qty: 1,
        gift_qty: 0,
        order_count: 1,
        total_revenue: 15990,
      },
    ])

    // 篩選前 10 天（不含台中倉 6/15）：商品 1 金額較高（15990 > 10980），但商品 16 銷量較高（4 > 1）
    const revFirstTen = await auth(
      request(app).get('/api/admin/reports/products').query({
        from: '2024-06-01',
        to: '2024-06-11',
        sort: 'revenue_desc',
      }),
      salesToken(),
    )
    expect(revFirstTen.status).toBe(200)
    expect(revFirstTen.body.rows.map((r) => r.productid)).toEqual([1, 16])

    const qtyFirstTen = await auth(
      request(app).get('/api/admin/reports/products').query({
        from: '2024-06-01',
        to: '2024-06-11',
        sort: 'qty_desc',
      }),
      salesToken(),
    )
    expect(qtyFirstTen.status).toBe(200)
    expect(qtyFirstTen.body.rows.map((r) => r.productid)).toEqual([16, 1])
  })

  it('倉管人員僅見所屬倉庫銷售統計，跨倉查詢回 403', async () => {
    const whRes = await auth(
      request(app).get('/api/admin/reports/products').query({
        from: '2024-06-01',
        to: '2024-06-30',
      }),
      whTpeToken(),
    )
    expect(whRes.status).toBe(200)
    expect(whRes.body.storeid).toBe(1)
    // 僅台北倉：商品 1 (15990, qty 1) + 商品 16 (10980, qty 4)
    expect(whRes.body.summary).toEqual({
      total_products: 2,
      total_qty: 5,
      total_revenue: 26970,
    })

    const crossRes = await auth(
      request(app).get('/api/admin/reports/products').query({ storeid: 2 }),
      whTpeToken(),
    )
    expect(crossRes.status).toBe(403)
  })

  it('支援 category 與 storeid 篩選，參數錯誤回 400', async () => {
    const catRes = await auth(
      request(app).get('/api/admin/reports/products').query({
        from: '2024-06-01',
        to: '2024-06-30',
        category: 'storage',
      }),
      salesToken(),
    )
    expect(catRes.status).toBe(200)
    expect(catRes.body.rows).toHaveLength(1)
    expect(catRes.body.rows[0].productid).toBe(16)

    const storeRes = await auth(
      request(app).get('/api/admin/reports/products').query({
        from: '2024-06-01',
        to: '2024-06-30',
        storeid: 2,
      }),
      adminToken(),
    )
    expect(storeRes.status).toBe(200)
    expect(storeRes.body.summary).toEqual({
      total_products: 1,
      total_qty: 1,
      total_revenue: 5490,
    })

    expect(
      (await auth(request(app).get('/api/admin/reports/products').query({ from: '2024-07-01', to: '2024-06-01' }))).status,
    ).toBe(400)
    expect(
      (await auth(request(app).get('/api/admin/reports/products').query({ sort: 'price_asc' }))).status,
    ).toBe(400)
    expect(
      (await auth(request(app).get('/api/admin/reports/products').query({ storeid: '0' }))).status,
    ).toBe(400)
  })
})
