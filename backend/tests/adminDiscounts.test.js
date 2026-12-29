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

describe('後台折扣活動權限控管（WMBS-N-503）', () => {
  it('未登入回 401，會員與倉管回 403，銷售與管理員回 200', async () => {
    expect((await request(app).get('/api/admin/discounts')).status).toBe(401)
    expect((await auth(request(app).get('/api/admin/discounts'), customerToken())).status).toBe(403)
    expect((await auth(request(app).get('/api/admin/discounts'), warehouseToken())).status).toBe(403)

    const salesRes = await auth(request(app).get('/api/admin/discounts'), salesToken())
    expect(salesRes.status).toBe(200)
    expect(salesRes.body.discounts.length).toBeGreaterThanOrEqual(6)

    const adminRes = await auth(request(app).get('/api/admin/discounts'), adminToken())
    expect(adminRes.status).toBe(200)
  })
})

describe('GET /api/admin/discounts 查詢與篩選', () => {
  it('支援類型、狀態與關鍵字篩選，並回傳特價活動的適用商品', async () => {
    const specialRes = await auth(request(app).get('/api/admin/discounts').query({ type: 'special' }))
    expect(specialRes.status).toBe(200)
    const gpuPromo = specialRes.body.discounts.find((d) => d.code === 'SPCGPU88')
    expect(gpuPromo).toMatchObject({
      type: 'special',
      method: 'rate',
      rate: 0.88,
      state: 'active',
    })
    expect(gpuPromo.products.map((p) => p.productid).sort((a, b) => a - b)).toEqual([12, 14])

    const upcomingRes = await auth(request(app).get('/api/admin/discounts').query({ state: 'upcoming' }))
    expect(upcomingRes.status).toBe(200)
    expect(upcomingRes.body.discounts.some((d) => d.code === 'NEWYEAR95')).toBe(true)

    const kwRes = await auth(request(app).get('/api/admin/discounts').query({ keyword: 'SEASON90' }))
    expect(kwRes.body.discounts.map((d) => d.code)).toEqual(['SEASON90'])
  })

  it('不合法的查詢參數回 400', async () => {
    expect((await auth(request(app).get('/api/admin/discounts').query({ type: 'other' }))).status).toBe(400)
    expect((await auth(request(app).get('/api/admin/discounts').query({ state: 'unknown' }))).status).toBe(400)
  })
})

describe('POST / PUT / DELETE /api/admin/discounts（DPS-F-001~003、BR-007、BR-008）', () => {
  it('三種類型皆可自動產生唯一折扣碼，並可更新與刪除', async () => {
    // 1. 運費折扣（自動產生 SHIP...）
    const ship = await auth(
      request(app).post('/api/admin/discounts').send({
        type: 'shipping',
        description: '夏季滿千免運',
        start_date: '2027-06-01',
        end_date: '2027-06-30',
        threshold: 1000,
      }),
    )
    expect(ship.status).toBe(201)
    expect(ship.body.code).toMatch(/^SHIP[A-Z0-9]{6}$/)
    expect(ship.body.method).toBe('free_shipping')
    expect(ship.body.threshold).toBe(1000)

    // 2. 季節折扣（自動產生 SEAS...）
    const seasonal = await auth(
      request(app).post('/api/admin/discounts').send({
        type: 'seasonal',
        description: '暑期全站 92 折',
        start_date: '2027-07-01',
        end_date: '2027-07-31',
        threshold: 5000,
        rate: 0.92,
      }),
    )
    expect(seasonal.status).toBe(201)
    expect(seasonal.body.code).toMatch(/^SEAS[A-Z0-9]{6}$/)
    expect(seasonal.body.rate).toBe(0.92)

    // 3. 特價活動（買一送一，自動產生 SPEC...）
    const special = await auth(
      request(app).post('/api/admin/discounts').send({
        type: 'special',
        description: '指定處理器買一送一',
        start_date: '2027-08-01',
        end_date: '2027-08-15',
        method: 'bogo',
        productids: [1, 2],
      }),
    )
    expect(special.status).toBe(201)
    expect(special.body.code).toMatch(/^SPEC[A-Z0-9]{6}$/)
    expect(special.body.products.map((p) => p.productid)).toEqual([1, 2])

    // 更新特價活動（改為 9 折且只套用商品 3）
    const updated = await auth(
      request(app).put(`/api/admin/discounts/${special.body.code}`).send({
        type: 'special',
        description: '處理器限時 9 折',
        start_date: '2027-08-01',
        end_date: '2027-08-20',
        method: 'rate',
        rate: 0.9,
        productids: [3],
      }),
    )
    expect(updated.status).toBe(200)
    expect(updated.body.rate).toBe(0.9)
    expect(updated.body.products.map((p) => p.productid)).toEqual([3])

    // 清理三個測試活動
    for (const code of [ship.body.code, seasonal.body.code, special.body.code]) {
      const del = await auth(request(app).delete(`/api/admin/discounts/${code}`))
      expect(del.status).toBe(200)
    }
  })

  it('特價活動期間重疊時由 BR-007 trigger 擋下回 409', async () => {
    // 商品 12 目前參加 SPCGPU88（CURRENT_DATE - 5 ~ CURRENT_DATE + 20）
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date())
    const clash = await auth(
      request(app).post('/api/admin/discounts').send({
        type: 'special',
        description: '重疊測試活動',
        start_date: today,
        end_date: today,
        method: 'rate',
        rate: 0.8,
        productids: [12],
      }),
    )
    expect(clash.status).toBe(409)
    expect(clash.body.code).toBe('BR-007')
    expect(clash.body.message).toContain('SPCGPU88')
  })

  it('日期與欄位驗證回 400（BR-008），重複折扣碼回 409', async () => {
    const badDate = await auth(
      request(app).post('/api/admin/discounts').send({
        type: 'shipping',
        description: '日期反了',
        start_date: '2027-05-10',
        end_date: '2027-05-01',
        threshold: 1000,
      }),
    )
    expect(badDate.status).toBe(400)

    const badRate = await auth(
      request(app).post('/api/admin/discounts').send({
        type: 'seasonal',
        description: '折扣率不合法',
        start_date: '2027-05-01',
        end_date: '2027-05-10',
        rate: 1.2,
      }),
    )
    expect(badRate.status).toBe(400)

    const noProducts = await auth(
      request(app).post('/api/admin/discounts').send({
        type: 'special',
        description: '沒選商品',
        start_date: '2027-05-01',
        end_date: '2027-05-10',
        method: 'bogo',
        productids: [],
      }),
    )
    expect(noProducts.status).toBe(400)

    const dupCode = await auth(
      request(app).post('/api/admin/discounts').send({
        code: 'SEASON90',
        type: 'seasonal',
        description: '重複折扣碼',
        start_date: '2027-05-01',
        end_date: '2027-05-10',
        rate: 0.9,
      }),
    )
    expect(dupCode.status).toBe(409)
  })
})
