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

const validPayload = (overrides = {}) => ({
  model: `TEST-MODEL-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
  name: '測試商品 Test Product',
  description: '這是一項測試商品描述',
  image: 'https://example.com/test.png',
  brand: 'ASUS',
  category: 'gpu',
  price: 12990,
  warranty_months: 36,
  sn_required: true,
  status: 'on_shelf',
  ...overrides,
})

describe('權限控管（WMBS-N-503）', () => {
  it('未登入回 401', async () => {
    const res = await request(app).get('/api/admin/products')
    expect(res.status).toBe(401)
  })

  it.each([
    ['會員', customerToken],
    ['倉管人員', warehouseToken],
  ])('%s存取回 403', async (_, tokenFn) => {
    const res = await auth(request(app).get('/api/admin/products'), tokenFn())
    expect(res.status).toBe(403)
  })

  it.each([
    ['銷售人員', salesToken],
    ['系統管理員', adminToken],
  ])('%s可存取列表', async (_, tokenFn) => {
    const res = await auth(request(app).get('/api/admin/products'), tokenFn())
    expect(res.status).toBe(200)
    expect(res.body.products.length).toBeGreaterThanOrEqual(37)
    expect(res.body.brands).toContain('ASUS')
  })
})

describe('GET /api/admin/products 與單筆查詢', () => {
  it('支援關鍵字、分類（含下層）、品牌與上下架狀態篩選', async () => {
    const res = await auth(request(app).get('/api/admin/products').query({ keyword: 'RTX 5070', status: 'on_shelf' }))
    expect(res.status).toBe(200)
    expect(res.body.products.map((p) => p.productid)).toEqual([12])
    expect(res.body.products[0]).toMatchObject({
      productid: 12,
      status: 'on_shelf',
      price: 29990,
      on_hand_qty: expect.any(Number),
      reserved_qty: expect.any(Number),
      available_qty: expect.any(Number),
    })

    const storageRes = await auth(request(app).get('/api/admin/products').query({ category: 'storage' }))
    expect(storageRes.status).toBe(200)
    expect(storageRes.body.products.map((p) => p.productid).sort((a, b) => a - b)).toEqual([16, 17, 18, 19])
  })

  it('status 不合法回 400', async () => {
    const res = await auth(request(app).get('/api/admin/products').query({ status: 'deleted' }))
    expect(res.status).toBe(400)
  })

  it('單筆查詢可查到商品，不存在回 404，格式錯回 400', async () => {
    const ok = await auth(request(app).get('/api/admin/products/12'))
    expect(ok.status).toBe(200)
    expect(ok.body.productid).toBe(12)

    const missing = await auth(request(app).get('/api/admin/products/999999'))
    expect(missing.status).toBe(404)

    const bad = await auth(request(app).get('/api/admin/products/abc'))
    expect(bad.status).toBe(400)
  })
})

describe('POST / PUT / PATCH / DELETE /api/admin/products（PCS-F-001/002/005、BR-020）', () => {
  it('完整 CRUD 流程：新增 → 修改 → 局部切換狀態 → 無關聯紀錄時實體刪除', async () => {
    const payload = validPayload()
    const created = await auth(request(app).post('/api/admin/products').send(payload))
    expect(created.status).toBe(201)
    expect(created.body).toMatchObject({
      model: payload.model,
      name: payload.name,
      brand: 'ASUS',
      category: 'gpu',
      price: 12990,
      warranty_months: 36,
      sn_required: true,
      status: 'on_shelf',
    })
    const id = created.body.productid

    // PUT 更新
    const updated = await auth(
      request(app)
        .put(`/api/admin/products/${id}`)
        .send({ ...payload, name: '更新後的商品名稱', price: 11900, status: 'off_shelf' }),
    )
    expect(updated.status).toBe(200)
    expect(updated.body.name).toBe('更新後的商品名稱')
    expect(updated.body.price).toBe(11900)
    expect(updated.body.status).toBe('off_shelf')

    // PATCH 快速上架
    const patched = await auth(request(app).patch(`/api/admin/products/${id}`).send({ status: 'on_shelf' }))
    expect(patched.status).toBe(200)
    expect(patched.body.status).toBe('on_shelf')

    // DELETE 無訂單或庫存紀錄 → 實體刪除
    const deleted = await auth(request(app).delete(`/api/admin/products/${id}`))
    expect(deleted.status).toBe(200)
    expect(deleted.body.action).toBe('deleted')

    const after = await auth(request(app).get(`/api/admin/products/${id}`))
    expect(after.status).toBe(404)
  })

  it('有庫存紀錄的商品 DELETE 改為下架，不會實體刪除（BR-020）', async () => {
    const res = await auth(request(app).delete('/api/admin/products/12'))
    try {
      expect(res.status).toBe(200)
      expect(res.body.action).toBe('off_shelf')
      expect(res.body.product.status).toBe('off_shelf')

      // 前台不應看到已下架商品，但後台仍查得到
      const storefront = await request(app).get('/api/products/12')
      expect(storefront.status).toBe(404)
      const adminGet = await auth(request(app).get('/api/admin/products/12'))
      expect(adminGet.status).toBe(200)
      expect(adminGet.body.status).toBe('off_shelf')
    } finally {
      await pool.query("UPDATE product SET status = 'on_shelf' WHERE productid = 12")
    }
  })

  it('欄位驗證與重複型號回 400 / 409', async () => {
    const noName = await auth(request(app).post('/api/admin/products').send(validPayload({ name: '   ' })))
    expect(noName.status).toBe(400)

    const negPrice = await auth(request(app).post('/api/admin/products').send(validPayload({ price: -10 })))
    expect(negPrice.status).toBe(400)

    const badImg = await auth(request(app).post('/api/admin/products').send(validPayload({ image: 'javascript:alert(1)' })))
    expect(badImg.status).toBe(400)

    const badBrand = await auth(request(app).post('/api/admin/products').send(validPayload({ brand: 'UnknownBrand' })))
    expect(badBrand.status).toBe(400)

    const badCat = await auth(request(app).post('/api/admin/products').send(validPayload({ category: 'unknown_cat' })))
    expect(badCat.status).toBe(400)

    const dupModel = await auth(
      request(app).post('/api/admin/products').send(validPayload({ model: 'TUF-RTX5070TI-O16G-GAMING' })),
    )
    expect(dupModel.status).toBe(409)
  })

  it('新增與編輯商品時支援讀寫 specs（product_spec）', async () => {
    const payload = validPayload({
      category: 'cpu',
      brand: 'AMD',
      specs: [
        { field_id: 1, value: 'AM5' },
        { field_id: 2, value: '12' },
      ],
    })
    const created = await auth(request(app).post('/api/admin/products').send(payload))
    expect(created.status).toBe(201)
    const id = created.body.productid
    try {
      expect(created.body.specs).toEqual([
        { field_id: 1, name: '腳位', value: 'AM5', unit: null },
        { field_id: 2, name: '核心數', value: '12', unit: '核' },
      ])

      const updated = await auth(
        request(app)
          .put(`/api/admin/products/${id}`)
          .send({ ...payload, specs: [{ field_id: 1, value: 'AM5' }, { field_id: 2, value: '16' }] }),
      )
      expect(updated.status).toBe(200)
      expect(updated.body.specs).toEqual([
        { field_id: 1, name: '腳位', value: 'AM5', unit: null },
        { field_id: 2, name: '核心數', value: '16', unit: '核' },
      ])

      const patched = await auth(
        request(app).patch(`/api/admin/products/${id}`).send({ specs: [{ field_id: 1, value: 'LGA1851' }] }),
      )
      expect(patched.status).toBe(200)
      expect(patched.body.specs).toEqual([{ field_id: 1, name: '腳位', value: 'LGA1851', unit: null }])
    } finally {
      await auth(request(app).delete(`/api/admin/products/${id}`))
    }
  })
})
