import request from 'supertest'
import { afterAll, describe, expect, it } from 'vitest'
import { app } from '../src/app.js'
import { pool } from '../src/db.js'
import { signToken } from '../src/middleware/auth.js'

const adminToken = () => signToken(1)
const salesToken = () => signToken(2)
const whTpeToken = () => signToken(3) // 台北物流中心 (storeid = 1)
const whTxgToken = () => signToken(4) // 台中物流中心 (storeid = 2)
const customerToken = () => signToken(6)

const auth = (req, token) => req.set('Authorization', `Bearer ${token}`)

const createdWarehouseIds = []

afterAll(async () => {
  if (createdWarehouseIds.length) {
    await pool.query('DELETE FROM warehouse WHERE storeid = ANY($1::int[])', [createdWarehouseIds])
  }
  await pool.end()
})

describe('倉庫資料維護權限控管（WMS-F-001、WMBS-N-503）', () => {
  it('未登入回 401', async () => {
    const res = await request(app).get('/api/admin/warehouses')
    expect(res.status).toBe(401)
  })

  it.each([
    ['會員', customerToken],
    ['銷售人員', salesToken],
    ['倉管人員', whTpeToken],
  ])('%s存取倉庫維護 API 回 403', async (_, tokenFn) => {
    const res = await auth(request(app).get('/api/admin/warehouses'), tokenFn())
    expect(res.status).toBe(403)
  })

  it('系統管理員可查詢倉庫列表', async () => {
    const res = await auth(request(app).get('/api/admin/warehouses'), adminToken())
    expect(res.status).toBe(200)
    expect(res.body.warehouses.length).toBeGreaterThanOrEqual(3)
    const tpe = res.body.warehouses.find((w) => w.storeid === 1)
    expect(tpe).toMatchObject({
      storeid: 1,
      name: '台北物流中心',
      status: 'active',
    })
    expect(typeof tpe.sku_count).toBe('number')
    expect(typeof tpe.total_on_hand).toBe('number')
    expect(typeof tpe.total_reserved).toBe('number')
    expect(typeof tpe.total_available).toBe('number')
    expect(typeof tpe.staff_count).toBe('number')
    expect(tpe.total_available).toBe(tpe.total_on_hand - tpe.total_reserved)
  })
})

describe('倉庫資料 CRUD、停用／啟用與 BR-020 不可刪除規則', () => {
  it('新增、查詢、修改、停用／啟用與刪除空倉庫', async () => {
    // 驗證錯誤
    expect(
      (await auth(request(app).post('/api/admin/warehouses').send({ name: '' }), adminToken())).status,
    ).toBe(400)
    expect(
      (
        await auth(
          request(app).post('/api/admin/warehouses').send({ name: '測試倉', email: 'not-an-email' }),
          adminToken(),
        )
      ).status,
    ).toBe(400)

    // 新增
    const created = await auth(
      request(app).post('/api/admin/warehouses').send({
        name: '新竹衛星倉',
        address: '新竹市東區光復路一段 88 號',
        phone: '03-577-0000',
        email: 'HSH@Sarya.Local',
      }),
      adminToken(),
    )
    expect(created.status).toBe(201)
    expect(created.body).toMatchObject({
      name: '新竹衛星倉',
      address: '新竹市東區光復路一段 88 號',
      phone: '03-577-0000',
      email: 'hsh@sarya.local',
      status: 'active',
      sku_count: 0,
      total_on_hand: 0,
    })
    const storeid = created.body.storeid
    createdWarehouseIds.push(storeid)

    // 單一查詢與篩選
    const fetched = await auth(request(app).get(`/api/admin/warehouses/${storeid}`), adminToken())
    expect(fetched.status).toBe(200)
    expect(fetched.body.name).toBe('新竹衛星倉')

    const searched = await auth(
      request(app).get('/api/admin/warehouses').query({ keyword: '新竹' }),
      adminToken(),
    )
    expect(searched.status).toBe(200)
    expect(searched.body.warehouses.map((w) => w.storeid)).toContain(storeid)

    // 完整修改 PUT
    const updated = await auth(
      request(app).put(`/api/admin/warehouses/${storeid}`).send({
        name: '新竹物流衛星倉',
        address: '新竹縣竹北市光明六路 10 號',
        phone: '03-555-1234',
        email: 'hsh2@sarya.local',
        status: 'active',
      }),
      adminToken(),
    )
    expect(updated.status).toBe(200)
    expect(updated.body.name).toBe('新竹物流衛星倉')

    // PATCH 停用 -> 啟用
    const disabled = await auth(
      request(app).patch(`/api/admin/warehouses/${storeid}`).send({ status: 'disabled' }),
      adminToken(),
    )
    expect(disabled.status).toBe(200)
    expect(disabled.body.status).toBe('disabled')

    const onlyDisabled = await auth(
      request(app).get('/api/admin/warehouses').query({ status: 'disabled' }),
      adminToken(),
    )
    expect(onlyDisabled.status).toBe(200)
    expect(onlyDisabled.body.warehouses.some((w) => w.storeid === storeid)).toBe(true)

    const reactivated = await auth(
      request(app).patch(`/api/admin/warehouses/${storeid}`).send({ status: 'active' }),
      adminToken(),
    )
    expect(reactivated.status).toBe(200)
    expect(reactivated.body.status).toBe('active')

    // 無任何庫存或關聯紀錄的倉庫允許實體刪除
    const deleted = await auth(request(app).delete(`/api/admin/warehouses/${storeid}`), adminToken())
    expect(deleted.status).toBe(200)
    expect(deleted.body.action).toBe('deleted')

    const afterDelete = await auth(request(app).get(`/api/admin/warehouses/${storeid}`), adminToken())
    expect(afterDelete.status).toBe(404)
  })

  it('BR-020：已有庫存或交易紀錄的倉庫不可刪除，回 409', async () => {
    const res = await auth(request(app).delete('/api/admin/warehouses/1'), adminToken())
    expect(res.status).toBe(409)
    expect(res.body.code).toBe('BR-020')
    expect(res.body.message).toContain('停用')
  })

  it('不合法編號回 400，不存在倉庫回 404', async () => {
    expect((await auth(request(app).get('/api/admin/warehouses/abc'), adminToken())).status).toBe(400)
    expect((await auth(request(app).get('/api/admin/warehouses/99999'), adminToken())).status).toBe(404)
    expect(
      (await auth(request(app).patch('/api/admin/warehouses/1').send({}), adminToken())).status,
    ).toBe(400)
  })
})

describe('庫存查詢與異動紀錄權限控管（WMS-F-003、WMS-F-008、WMBS-N-503）', () => {
  it('未登入回 401；會員與銷售人員回 403', async () => {
    expect((await request(app).get('/api/admin/inventory')).status).toBe(401)
    expect((await auth(request(app).get('/api/admin/inventory'), customerToken())).status).toBe(403)
    expect((await auth(request(app).get('/api/admin/inventory'), salesToken())).status).toBe(403)
    expect((await auth(request(app).get('/api/admin/inventory/logs'), salesToken())).status).toBe(403)
  })

  it('倉管人員僅能查詢所屬倉庫庫存與異動，跨倉查詢回 403', async () => {
    // 台北倉管預設只看到 storeid = 1
    const tpeInv = await auth(request(app).get('/api/admin/inventory'), whTpeToken())
    expect(tpeInv.status).toBe(200)
    expect(tpeInv.body.scope).toEqual({ is_admin: false, storeid: 1 })
    expect(tpeInv.body.warehouses).toEqual([{ storeid: 1, name: '台北物流中心', status: 'active' }])
    expect(tpeInv.body.items.length).toBeGreaterThan(0)
    expect(tpeInv.body.items.every((item) => item.storeid === 1)).toBe(true)

    // 台北倉管明確指定 storeid=1 成功
    const tpeOwn = await auth(
      request(app).get('/api/admin/inventory').query({ storeid: 1 }),
      whTpeToken(),
    )
    expect(tpeOwn.status).toBe(200)

    // 台北倉管嘗試查台中倉（storeid=2）回 403
    const crossInv = await auth(
      request(app).get('/api/admin/inventory').query({ storeid: 2 }),
      whTpeToken(),
    )
    expect(crossInv.status).toBe(403)

    // 台北倉管查異動紀錄：預設限 storeid=1，跨倉回 403
    const tpeLogs = await auth(request(app).get('/api/admin/inventory/logs'), whTpeToken())
    expect(tpeLogs.status).toBe(200)
    expect(tpeLogs.body.logs.length).toBeGreaterThan(0)
    expect(tpeLogs.body.logs.every((log) => log.storeid === 1)).toBe(true)

    const crossLogs = await auth(
      request(app).get('/api/admin/inventory/logs').query({ storeid: 2 }),
      whTpeToken(),
    )
    expect(crossLogs.status).toBe(403)

    // 台中倉管只看到 storeid=2
    const txgInv = await auth(request(app).get('/api/admin/inventory'), whTxgToken())
    expect(txgInv.status).toBe(200)
    expect(txgInv.body.scope).toEqual({ is_admin: false, storeid: 2 })
    expect(txgInv.body.items.every((item) => item.storeid === 2)).toBe(true)
  })
})

describe('庫存查詢、商品分布與 wh_log 篩選（WMS-F-003、WMS-F-008、WMBS-F-015）', () => {
  it('管理員可查全倉並依倉庫、關鍵字、低庫存、缺貨篩選', async () => {
    const all = await auth(request(app).get('/api/admin/inventory'), adminToken())
    expect(all.status).toBe(200)
    expect(all.body.scope).toEqual({ is_admin: true, storeid: null })
    expect(all.body.warehouses.length).toBeGreaterThanOrEqual(3)
    expect(new Set(all.body.items.map((i) => i.storeid)).size).toBeGreaterThanOrEqual(3)

    // 每筆可售數量 = 現有 - 預扣
    for (const item of all.body.items) {
      expect(item.available_qty).toBe(item.on_hand_qty - item.reserved_qty)
    }

    // 篩選特定倉庫 + 關鍵字
    const filtered = await auth(
      request(app).get('/api/admin/inventory').query({ storeid: 1, keyword: '9800X3D' }),
      adminToken(),
    )
    expect(filtered.status).toBe(200)
    expect(filtered.body.items).toHaveLength(1)
    expect(filtered.body.items[0]).toMatchObject({
      productid: 1,
      storeid: 1,
      warehouse_name: '台北物流中心',
    })

    // 低庫存篩選（預設 <= 5）
    const lowStock = await auth(
      request(app).get('/api/admin/inventory').query({ low_stock: 'true' }),
      adminToken(),
    )
    expect(lowStock.status).toBe(200)
    expect(lowStock.body.items.length).toBeGreaterThan(0)
    expect(lowStock.body.items.every((i) => i.available_qty <= 5)).toBe(true)

    // 缺貨篩選（商品 31 全倉缺貨）
    const outOfStock = await auth(
      request(app).get('/api/admin/inventory').query({ out_of_stock: 'true' }),
      adminToken(),
    )
    expect(outOfStock.status).toBe(200)
    expect(outOfStock.body.items.every((i) => i.available_qty === 0)).toBe(true)
    expect(outOfStock.body.items.some((i) => i.productid === 31)).toBe(true)
  })

  it('查詢單一商品在各倉庫的庫存分布與近期異動（管理員全倉 vs 倉管限所屬倉）', async () => {
    // 商品 17 在 seed 中台北倉有進貨與盤點調整紀錄
    const adminDist = await auth(request(app).get('/api/admin/inventory/products/17'), adminToken())
    expect(adminDist.status).toBe(200)
    expect(adminDist.body.product.productid).toBe(17)
    expect(adminDist.body.warehouses.length).toBeGreaterThanOrEqual(3)
    expect(adminDist.body.totals.available_qty).toBe(
      adminDist.body.totals.on_hand_qty - adminDist.body.totals.reserved_qty,
    )
    expect(adminDist.body.recent_logs.some((l) => l.type === 'adjustment' && l.source_type === 'stocktake')).toBe(true)

    // 台中倉管只看到台中倉的分布與異動
    const txgDist = await auth(request(app).get('/api/admin/inventory/products/17'), whTxgToken())
    expect(txgDist.status).toBe(200)
    expect(txgDist.body.warehouses).toHaveLength(1)
    expect(txgDist.body.warehouses[0].storeid).toBe(2)
    expect(txgDist.body.recent_logs.every((l) => l.storeid === 2)).toBe(true)

    // 不合法 / 不存在商品
    expect((await auth(request(app).get('/api/admin/inventory/products/abc'), adminToken())).status).toBe(400)
    expect((await auth(request(app).get('/api/admin/inventory/products/99999'), adminToken())).status).toBe(404)
  })

  it('wh_log 異動歷史支援依商品、倉庫、異動類型與來源單據類型篩選', async () => {
    const res = await auth(
      request(app).get('/api/admin/inventory/logs').query({
        storeid: 1,
        type: 'adjustment',
        source_type: 'stocktake',
      }),
      adminToken(),
    )
    expect(res.status).toBe(200)
    expect(res.body.logs.length).toBeGreaterThanOrEqual(1)
    expect(res.body.logs[0]).toMatchObject({
      storeid: 1,
      productid: 17,
      type: 'adjustment',
      quantity: -1,
      source_type: 'stocktake',
      source_id: 1,
    })

    // 參數格式錯誤
    expect(
      (await auth(request(app).get('/api/admin/inventory/logs').query({ type: 'invalid' }), adminToken())).status,
    ).toBe(400)
    expect(
      (await auth(request(app).get('/api/admin/inventory/logs').query({ source_type: 'unknown' }), adminToken())).status,
    ).toBe(400)
  })
})
