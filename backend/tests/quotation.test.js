import request from 'supertest'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { app } from '../src/app.js'
import { pool } from '../src/db.js'
import { signToken } from '../src/middleware/auth.js'

const MEMBER01 = 6

const postToCart = (body, userId = MEMBER01) =>
  request(app).post('/api/quotation/to-cart').set('Authorization', `Bearer ${signToken(userId)}`).send(body)

const getCart = (userId = MEMBER01) =>
  request(app).get('/api/cart').set('Authorization', `Bearer ${signToken(userId)}`)

const quantities = (res) => Object.fromEntries(res.body.items.map((i) => [i.productid, i.quantity]))

afterEach(async () => {
  await pool.query('DELETE FROM cart_item')
  await pool.query("UPDATE product SET status = 'on_shelf'")
  await pool.query('UPDATE inventory SET reserved_qty = 0')
})
afterAll(() => pool.end())

describe('GET /api/quotation/parts（SCS-F-006、WMBS-N-104）', () => {
  it('公開可查詢，依序回傳 8 大零件類別與上架商品，含子分類、特價與規格', async () => {
    const res = await request(app).get('/api/quotation/parts')
    expect(res.status).toBe(200)
    expect(res.body.categories.map((c) => c.code)).toEqual([
      'cpu',
      'motherboard',
      'memory',
      'gpu',
      'storage',
      'psu',
      'case',
      'cooler',
    ])

    // storage 包含下層分類 ssd 與 hdd
    const storage = res.body.categories.find((c) => c.code === 'storage')
    const storageCats = new Set(storage.products.map((p) => p.category))
    expect(storageCats).toEqual(new Set(['ssd', 'hdd']))

    // 特價計算與 pricing.js 一致（16 號 SSD 85 折：ROUND(5490 * 0.85) = 4667）
    const ssd16 = storage.products.find((p) => p.productid === 16)
    expect(ssd16).toMatchObject({
      price: 5490,
      sale_price: 4667,
      promotion: { code: 'SPCSSD85', method: 'rate' },
    })
    expect(ssd16.max_qty).toBe(ssd16.available_qty)
    expect(ssd16.specs.length).toBeGreaterThan(0)
    expect(ssd16.specs[0]).toMatchObject({ name: expect.any(String), value: expect.any(String) })

    // 顯示卡 12 號 88 折：ROUND(29990 * 0.88) = 26391
    const gpu = res.body.categories.find((c) => c.code === 'gpu')
    const gpu12 = gpu.products.find((p) => p.productid === 12)
    expect(gpu12).toMatchObject({
      price: 29990,
      sale_price: 26391,
      promotion: { code: 'SPCGPU88', method: 'rate' },
    })

    // 非特價商品 sale_price 為 null
    const cpu = res.body.categories.find((c) => c.code === 'cpu')
    const cpu1 = cpu.products.find((p) => p.productid === 1)
    expect(cpu1).toMatchObject({
      price: 15990,
      sale_price: null,
      promotion: null,
      available_qty: 3,
      max_qty: 3,
    })
    expect(cpu1.specs.some((s) => s.name === '腳位' && s.value === 'AM5')).toBe(true)
  })

  it('不包含已下架商品', async () => {
    await pool.query("UPDATE product SET status = 'off_shelf' WHERE productid = 2")
    const res = await request(app).get('/api/quotation/parts')
    expect(res.status).toBe(200)
    const cpu = res.body.categories.find((c) => c.code === 'cpu')
    expect(cpu.products.some((p) => p.productid === 2)).toBe(false)
  })
})

describe('POST /api/quotation/to-cart（SCS-F-008）', () => {
  it('未登入 401，非會員角色（admin、sales）403', async () => {
    const payload = { items: [{ productid: 2, quantity: 1 }] }
    expect((await request(app).post('/api/quotation/to-cart').send(payload)).status).toBe(401)
    expect((await postToCart(payload, 1)).status).toBe(403)
    expect((await postToCart(payload, 2)).status).toBe(403)
  })

  it.each([
    undefined,
    {},
    { items: [] },
    { items: [{ productid: 0, quantity: 1 }] },
    { items: [{ productid: 2, quantity: 0 }] },
    { items: [{ productid: '2', quantity: 1 }] },
    { items: [{ productid: 2, quantity: 1.5 }] },
  ])('格式錯誤 %j 回 400', async (body) => {
    const res = await postToCart(body)
    expect(res.status).toBe(400)
  })

  it('批次加入購物車成功，既有商品累加數量，並回傳最新完整購物車', async () => {
    // 先加入 1 件商品 2 到購物車
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${signToken(MEMBER01)}`)
      .send({ productid: 2, quantity: 1 })

    const res = await postToCart({
      items: [
        { productid: 2, quantity: 2 },
        { productid: 5, quantity: 1 },
        { productid: 16, quantity: 1 },
      ],
    })
    expect(res.status).toBe(200)
    expect(quantities(res)).toEqual({ 2: 3, 5: 1, 16: 1 })
    expect(res.body.discounts.length).toBeGreaterThan(0)
  })

  it('累加後超過庫存時全部 rollback 回 409，並指明商品名稱', async () => {
    // 商品 1 可售 3 件，先放入購物車 2 件
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${signToken(MEMBER01)}`)
      .send({ productid: 1, quantity: 2 })

    const res = await postToCart({
      items: [
        { productid: 2, quantity: 1 },
        { productid: 1, quantity: 2 }, // 2 + 2 = 4 > 3
      ],
    })
    expect(res.status).toBe(409)
    expect(res.body.message).toContain('AMD Ryzen 7 9800X3D')

    // 確認整個交易已 rollback：商品 2 未被加入，商品 1 仍為 2 件
    expect(quantities(await getCart())).toEqual({ 1: 2 })
  })

  it('包含已下架商品時全部 rollback 回 409，並指明商品名稱', async () => {
    await pool.query("UPDATE product SET status = 'off_shelf' WHERE productid = 5")
    const res = await postToCart({
      items: [
        { productid: 2, quantity: 1 },
        { productid: 5, quantity: 1 },
      ],
    })
    expect(res.status).toBe(409)
    expect(res.body.message).toContain('ASUS ROG STRIX B850-F GAMING WIFI')
    expect(res.body.message).toContain('下架')
    expect(quantities(await getCart())).toEqual({})
  })

  it('包含缺貨或不存在商品時全部 rollback', async () => {
    const outOfStock = await postToCart({
      items: [
        { productid: 2, quantity: 1 },
        { productid: 31, quantity: 1 }, // 全倉缺貨
      ],
    })
    expect(outOfStock.status).toBe(409)
    expect(outOfStock.body.message).toContain('缺貨')
    expect(quantities(await getCart())).toEqual({})

    const missing = await postToCart({
      items: [
        { productid: 2, quantity: 1 },
        { productid: 99999, quantity: 1 },
      ],
    })
    expect(missing.status).toBe(404)
    expect(quantities(await getCart())).toEqual({})
  })
})
