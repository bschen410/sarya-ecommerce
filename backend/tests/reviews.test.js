import request from 'supertest'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { app } from '../src/app.js'
import { pool } from '../src/db.js'
import { signToken } from '../src/middleware/auth.js'

const ADMIN = 1
const SALES = 2
const WAREHOUSE = 3
const MEMBER01 = 6
const MEMBER02 = 7
const MEMBER03 = 8

const auth = (req, userId = MEMBER01) => req.set('Authorization', `Bearer ${signToken(userId)}`)

let initialMaxReviewId = 0

beforeAll(async () => {
  const { rows } = await pool.query('SELECT COALESCE(MAX(review_id), 0)::int AS max_id FROM review')
  initialMaxReviewId = rows[0].max_id
})

afterEach(async () => {
  await pool.query('DELETE FROM review WHERE review_id > $1', [initialMaxReviewId])
})

afterAll(() => pool.end())

describe('會員評價 API 權限控管（WMBS-N-503）', () => {
  it('未登入存取回 401', async () => {
    expect((await request(app).post('/api/reviews').send({ orderid: 1, productid: 9, rating: 5 })).status).toBe(401)
    expect((await request(app).get('/api/reviews/my')).status).toBe(401)
  })

  it.each([
    ['系統管理員', ADMIN],
    ['銷售人員', SALES],
    ['倉管人員', WAREHOUSE],
  ])('非會員角色（%s）存取回 403', async (_, staffId) => {
    const postRes = await auth(
      request(app).post('/api/reviews').send({ orderid: 1, productid: 9, rating: 5 }),
      staffId,
    )
    expect(postRes.status).toBe(403)
    expect((await auth(request(app).get('/api/reviews/my'), staffId)).status).toBe(403)
  })
})

describe('POST /api/reviews 建立商品評價（RVS-F-001、WMBS-F-011、BR-019）', () => {
  it('已結案訂單中的未評價商品可成功建立評價，並即時反映於商品頁且不外洩個資', async () => {
    // 示範資料：訂單 #1 (closed, member01) 的商品 9 尚未評價
    const beforeProduct = await request(app).get('/api/products/9')
    expect(beforeProduct.status).toBe(200)
    expect(beforeProduct.body.review_count).toBe(0)
    expect(beforeProduct.body.avg_rating).toBeNull()

    const res = await auth(
      request(app).post('/api/reviews').send({
        orderid: 1,
        productid: 9,
        rating: 4,
        comment: '  記憶體相容性很好，開 XMP 一次過！  ',
      }),
      MEMBER01,
    )
    expect(res.status).toBe(201)
    expect(res.body).toMatchObject({
      orderid: 1,
      productid: 9,
      rating: 4,
      comment: '記憶體相容性很好，開 XMP 一次過！',
    })
    expect(res.body.review_id).toBeGreaterThan(initialMaxReviewId)
    expect(res.body.created_at).toBeTruthy()

    // 商品詳情頁即時更新平均分、評價數與評論，且不含訂單編號與會員個資（RVS-F-002）
    const afterProduct = await request(app).get('/api/products/9')
    expect(afterProduct.status).toBe(200)
    expect(afterProduct.body.review_count).toBe(1)
    expect(afterProduct.body.avg_rating).toBe(4)
    expect(afterProduct.body.reviews).toHaveLength(1)
    const publicReview = afterProduct.body.reviews[0]
    expect(publicReview).toMatchObject({
      review_id: res.body.review_id,
      rating: 4,
      comment: '記憶體相容性很好，開 XMP 一次過！',
    })
    expect(Object.keys(publicReview).sort()).toEqual(['comment', 'created_at', 'rating', 'review_id'])
    expect(publicReview.orderid).toBeUndefined()
    expect(publicReview.customer_id).toBeUndefined()
    expect(publicReview.customer_name).toBeUndefined()
  })

  it('不填評論內容時也可建立評價，comment 存為 null', async () => {
    const res = await auth(
      request(app).post('/api/reviews').send({ orderid: 4, productid: 32, rating: 5, comment: '   ' }),
      MEMBER01,
    )
    expect(res.status).toBe(201)
    expect(res.body.rating).toBe(5)
    expect(res.body.comment).toBeNull()
  })

  it.each([
    ['processing（訂單 #6）', MEMBER01, 6, 23],
    ['shipping（訂單 #5）', MEMBER02, 5, 6],
    ['received（訂單 #7）', MEMBER03, 7, 35],
    ['cancelled（訂單 #8）', MEMBER01, 8, 33],
  ])('非已結案訂單（%s）回 409 與 BR-019', async (_, userId, orderid, productid) => {
    const res = await auth(
      request(app).post('/api/reviews').send({ orderid, productid, rating: 5, comment: '測試' }),
      userId,
    )
    expect(res.status).toBe(409)
    expect(res.body.code).toBe('BR-019')
  })

  it('評價已結案訂單中未購買的商品回 409 與 BR-019', async () => {
    const res = await auth(
      request(app).post('/api/reviews').send({ orderid: 1, productid: 12, rating: 5, comment: '沒買過' }),
      MEMBER01,
    )
    expect(res.status).toBe(409)
    expect(res.body.code).toBe('BR-019')
  })

  it('重複評價同一筆訂單的同一商品回 409', async () => {
    // 訂單 #1 商品 3 在 seed 中已有評價
    const seedDup = await auth(
      request(app).post('/api/reviews').send({ orderid: 1, productid: 3, rating: 5, comment: '再評一次' }),
      MEMBER01,
    )
    expect(seedDup.status).toBe(409)

    // 剛新增的評價也不能重複評價
    const first = await auth(
      request(app).post('/api/reviews').send({ orderid: 1, productid: 9, rating: 5, comment: '第一次' }),
      MEMBER01,
    )
    expect(first.status).toBe(201)

    const second = await auth(
      request(app).post('/api/reviews').send({ orderid: 1, productid: 9, rating: 3, comment: '第二次' }),
      MEMBER01,
    )
    expect(second.status).toBe(409)
  })

  it('評價他人訂單或不存在的訂單皆回 404', async () => {
    // 訂單 #1 屬於 member01，member02 不可評價
    const otherOrder = await auth(
      request(app).post('/api/reviews').send({ orderid: 1, productid: 9, rating: 5 }),
      MEMBER02,
    )
    expect(otherOrder.status).toBe(404)

    const missingOrder = await auth(
      request(app).post('/api/reviews').send({ orderid: 999999, productid: 9, rating: 5 }),
      MEMBER01,
    )
    expect(missingOrder.status).toBe(404)
  })

  it.each([
    ['星等為 0', { orderid: 1, productid: 9, rating: 0 }],
    ['星等為 6', { orderid: 1, productid: 9, rating: 6 }],
    ['星等為小數', { orderid: 1, productid: 9, rating: 4.5 }],
    ['星等為字串', { orderid: 1, productid: 9, rating: '5' }],
    ['缺少星等', { orderid: 1, productid: 9 }],
    ['訂單編號不合法', { orderid: 0, productid: 9, rating: 5 }],
    ['商品編號不合法', { orderid: 1, productid: -1, rating: 5 }],
    ['評論為非字串', { orderid: 1, productid: 9, rating: 5, comment: 123 }],
  ])('輸入驗證失敗（%s）回 400', async (_, payload) => {
    const res = await auth(request(app).post('/api/reviews').send(payload), MEMBER01)
    expect(res.status).toBe(400)
  })
})

describe('GET /api/reviews/my 與 GET /api/me/orders/:id 評價狀態', () => {
  it('GET /api/reviews/my 只回傳自己的評價', async () => {
    const res = await auth(request(app).get('/api/reviews/my'), MEMBER01)
    expect(res.status).toBe(200)
    // member01 在 seed 中有 4 筆評價（訂單 #1 的 3、5；訂單 #4 的 14、18）
    expect(res.body.reviews).toHaveLength(4)
    expect(res.body.reviews.every((r) => [1, 4].includes(r.orderid))).toBe(true)
    expect(res.body.reviews[0].product_name).toBeTruthy()
  })

  it('GET /api/me/orders/:id 附帶各商品明細的 reviewed 與 review 物件', async () => {
    const before = await auth(request(app).get('/api/me/orders/1'), MEMBER01)
    expect(before.status).toBe(200)
    const item3 = before.body.items.find((i) => i.productid === 3)
    const item9 = before.body.items.find((i) => i.productid === 9)
    expect(item3.reviewed).toBe(true)
    expect(item3.review).toMatchObject({ rating: 5 })
    expect(item9.reviewed).toBe(false)
    expect(item9.review).toBeNull()

    // 新增商品 9 的評價後，再次查詢訂單明細應標記為已評價
    const created = await auth(
      request(app).post('/api/reviews').send({ orderid: 1, productid: 9, rating: 5, comment: '非常穩定' }),
      MEMBER01,
    )
    expect(created.status).toBe(201)

    const after = await auth(request(app).get('/api/me/orders/1'), MEMBER01)
    const updatedItem9 = after.body.items.find((i) => i.productid === 9)
    expect(updatedItem9.reviewed).toBe(true)
    expect(updatedItem9.review).toMatchObject({
      review_id: created.body.review_id,
      rating: 5,
      comment: '非常穩定',
    })
  })
})

describe('GET /api/admin/reviews 後台評價查詢（RVS-F-002、WMBS-N-503）', () => {
  it('權限控管：未登入 401，會員與倉管 403，銷售與管理員 200', async () => {
    expect((await request(app).get('/api/admin/reviews')).status).toBe(401)
    expect((await auth(request(app).get('/api/admin/reviews'), MEMBER01)).status).toBe(403)
    expect((await auth(request(app).get('/api/admin/reviews'), WAREHOUSE)).status).toBe(403)
    expect((await auth(request(app).get('/api/admin/reviews'), SALES)).status).toBe(200)
    expect((await auth(request(app).get('/api/admin/reviews'), ADMIN)).status).toBe(200)
  })

  it('支援依商品編號、評分與關鍵字篩選，並回傳摘要資訊', async () => {
    const all = await auth(request(app).get('/api/admin/reviews'), SALES)
    expect(all.status).toBe(200)
    expect(all.body.reviews.length).toBe(7)
    expect(all.body.summary.total).toBe(7)
    expect(typeof all.body.summary.avg_rating).toBe('number')
    expect(all.body.reviews[0]).toMatchObject({
      product_name: expect.any(String),
      customer_name: expect.any(String),
      customer_loginid: expect.any(String),
    })

    // 依商品編號篩選：商品 3 在 seed 有 2 筆評價（5 星與 4 星）
    const byProduct = await auth(request(app).get('/api/admin/reviews').query({ productid: '3' }), SALES)
    expect(byProduct.status).toBe(200)
    expect(byProduct.body.reviews).toHaveLength(2)
    expect(byProduct.body.reviews.every((r) => r.productid === 3)).toBe(true)
    expect(byProduct.body.summary).toEqual({ total: 2, avg_rating: 4.5 })

    // 依評分篩選
    const byRating = await auth(request(app).get('/api/admin/reviews').query({ rating: '4' }), SALES)
    expect(byRating.status).toBe(200)
    expect(byRating.body.reviews.length).toBeGreaterThan(0)
    expect(byRating.body.reviews.every((r) => r.rating === 4)).toBe(true)

    // 依關鍵字篩選
    const byKeyword = await auth(request(app).get('/api/admin/reviews').query({ keyword: 'WiFi' }), SALES)
    expect(byKeyword.status).toBe(200)
    expect(byKeyword.body.reviews).toHaveLength(1)
    expect(byKeyword.body.reviews[0].productid).toBe(5)
  })

  it('不合法的篩選參數回 400', async () => {
    expect((await auth(request(app).get('/api/admin/reviews').query({ productid: 'abc' }), SALES)).status).toBe(400)
    expect((await auth(request(app).get('/api/admin/reviews').query({ productid: '0' }), SALES)).status).toBe(400)
    expect((await auth(request(app).get('/api/admin/reviews').query({ rating: '6' }), SALES)).status).toBe(400)
    expect((await auth(request(app).get('/api/admin/reviews').query({ rating: '0' }), SALES)).status).toBe(400)
  })
})
