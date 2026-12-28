import request from 'supertest'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { app } from '../src/app.js'
import { pool } from '../src/db.js'
import { signToken } from '../src/middleware/auth.js'

const MEMBER01 = 6
const MEMBER02 = 7

// 以指定會員呼叫 API；預設 member01
const call = (method, path, body, userId = MEMBER01) =>
  request(app)[method](`/api/cart${path}`).set('Authorization', `Bearer ${signToken(userId)}`).send(body)
const getCart = (userId) => call('get', '', undefined, userId)
const add = (productid, quantity, userId) => call('post', '/items', { productid, quantity }, userId)
const update = (productid, quantity, userId) => call('patch', `/items/${productid}`, { quantity }, userId)
const remove = (productid, userId) => call('delete', `/items/${productid}`, undefined, userId)
const quantities = (res) => Object.fromEntries(res.body.items.map((i) => [i.productid, i.quantity]))
const issueOf = (res, productid) => res.body.items.find((i) => i.productid === productid).issue

afterEach(async () => {
  await pool.query('DELETE FROM cart_item')
  await pool.query("UPDATE product SET status = 'on_shelf'")
  await pool.query("UPDATE warehouse SET status = 'active'")
  await pool.query('UPDATE inventory SET reserved_qty = 0')
})
afterAll(() => pool.end())

describe('權限（WMBS-N-503）', () => {
  it.each([
    ['get', ''],
    ['post', '/items'],
    ['patch', '/items/2'],
    ['delete', '/items/2'],
  ])('%s /api/cart%s：未登入 401，員工與管理員 403', async (method, path) => {
    expect((await request(app)[method](`/api/cart${path}`)).status).toBe(401)
    expect((await call(method, path, {}, 1)).status).toBe(403) // admin
    expect((await call(method, path, {}, 2)).status).toBe(403) // sales01
  })

  it('只能看到與修改自己的購物車', async () => {
    await add(2, 1, MEMBER01)
    await add(2, 3, MEMBER02)
    await update(2, 2, MEMBER01)
    expect(quantities(await getCart(MEMBER02))).toEqual({ 2: 3 })
    await remove(2, MEMBER01)
    expect(quantities(await getCart(MEMBER01))).toEqual({})
    expect(quantities(await getCart(MEMBER02))).toEqual({ 2: 3 })
    expect((await update(2, 1, MEMBER01)).status).toBe(404)
  })
})

describe('GET /api/cart', () => {
  it('空的購物車回傳空陣列，並列出進行中的免運與季節折扣', async () => {
    const res = await getCart()
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      items: [],
      discounts: [
        { code: 'FREESHIP3000', type: 'shipping', description: '全站滿 NT$3,000 免運', threshold: 3000, rate: null },
        { code: 'SEASON90', type: 'seasonal', description: '年終慶：滿 NT$20,000 整筆 9 折', threshold: 20000, rate: 0.9 },
      ],
    })
  })

  it('回傳最新的價格、特價、活動與可售數量，依加入順序排列', async () => {
    await add(29, 1)
    await add(16, 2)
    const { items } = (await getCart()).body
    expect(items.map((i) => i.productid)).toEqual([29, 16])
    expect(items[0]).toMatchObject({ price: 2590, sale_price: null, promotion: { method: 'bogo' }, issue: null })
    expect(items[0].max_qty).toBe(Math.floor(items[0].available_qty / 2))
    expect(items[1]).toMatchObject({ quantity: 2, price: 5490, sale_price: 4667, promotion: { code: 'SPCSSD85' }, issue: null })
    expect(items[1].max_qty).toBe(items[1].available_qty)
    expect(items[1]).not.toHaveProperty('status')
  })

  it('加入後才下架、缺貨或庫存變少的商品會標示原因', async () => {
    await add(1, 3)
    await add(2, 1)
    await add(12, 1)
    await pool.query("UPDATE product SET status = 'off_shelf' WHERE productid = 2")
    await pool.query('UPDATE inventory SET reserved_qty = 1 WHERE productid = 1 AND storeid = 1')
    await pool.query('UPDATE inventory SET reserved_qty = on_hand_qty WHERE productid = 12')
    const res = await getCart()
    expect(issueOf(res, 1)).toBe('insufficient_stock')
    expect(issueOf(res, 2)).toBe('off_shelf')
    expect(issueOf(res, 12)).toBe('out_of_stock')
  })
})

describe('POST /api/cart/items', () => {
  it('加入商品並回傳整台購物車；重複加入時累加', async () => {
    const first = await add(2, 1)
    expect(first.status).toBe(200)
    expect(quantities(first)).toEqual({ 2: 1 })
    expect(quantities(await add(2, 2))).toEqual({ 2: 3 })
  })

  it.each([0, -1, 1.5, '1', null, undefined, 2147483648])('數量 %j 不是正整數，回 400', async (quantity) => {
    expect((await add(2, quantity)).status).toBe(400)
  })

  it.each([0, 'abc', '2', null, undefined, 2147483648])('商品編號 %j 格式錯誤，回 400', async (productid) => {
    expect((await add(productid, 1)).status).toBe(400)
  })

  it('沒有 body 回 400', async () => {
    const res = await request(app).post('/api/cart/items').set('Authorization', `Bearer ${signToken(MEMBER01)}`)
    expect(res.status).toBe(400)
  })

  it('商品不存在回 404，已下架回 409', async () => {
    expect((await add(9999, 1)).status).toBe(404)
    await pool.query("UPDATE product SET status = 'off_shelf' WHERE productid = 2")
    const res = await add(2, 1)
    expect(res.status).toBe(409)
    expect(res.body.message).toBe('商品已下架，無法購買')
    expect(quantities(await getCart())).toEqual({})
  })

  it('累加後超過可售庫存回 409，數量不變（SCS-F-002、BR-004）', async () => {
    await add(1, 2) // 商品 1 共 3 件
    expect((await add(1, 2)).status).toBe(409)
    expect(quantities(await getCart())).toEqual({ 1: 2 })
    expect((await add(1, 1)).status).toBe(200)
    expect((await add(31, 1)).status).toBe(409) // 全倉缺貨
  })

  it('可售庫存只計算啟用中的倉庫', async () => {
    await pool.query("UPDATE warehouse SET status = 'disabled' WHERE storeid = 2")
    expect((await add(1, 3)).status).toBe(409)
    expect((await add(1, 2)).status).toBe(200)
  })

  it('買一送一最多買可售數量的一半，留庫存給贈品', async () => {
    const { rows } = await pool.query('SELECT available_qty FROM v_product_stock WHERE productid = 29')
    const max = Math.floor(rows[0].available_qty / 2)
    expect((await add(29, max + 1)).status).toBe(409)
    expect((await add(29, max)).status).toBe(200)
  })

  it('同時加入同一商品時數量正確累加，不會超過庫存', async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => add(1, 1)))
    expect(results.map((r) => r.status).sort()).toEqual([200, 200, 200, 409, 409])
    expect(quantities(await getCart())).toEqual({ 1: 3 })
  })
})

describe('PATCH、DELETE /api/cart/items/:productid', () => {
  it('修改成指定數量', async () => {
    await add(2, 1)
    expect(quantities(await update(2, 4))).toEqual({ 2: 4 })
  })

  it('超過庫存或已下架回 409，數量不變', async () => {
    await add(1, 1)
    expect((await update(1, 4)).status).toBe(409)
    await pool.query("UPDATE product SET status = 'off_shelf' WHERE productid = 1")
    expect((await update(1, 2)).status).toBe(409)
    expect(quantities(await getCart())).toEqual({ 1: 1 })
  })

  it('格式錯誤 400，不在購物車內 404', async () => {
    expect((await update('abc', 1)).status).toBe(400)
    expect((await update(2, 0)).status).toBe(400)
    expect((await update(2, 1)).status).toBe(404)
    expect((await remove('abc')).status).toBe(400)
  })

  it('移除商品，重複移除也視為成功；已下架的商品也能移除', async () => {
    await add(1, 1)
    await add(2, 1)
    await pool.query("UPDATE product SET status = 'off_shelf' WHERE productid = 1")
    expect(quantities(await remove(1))).toEqual({ 2: 1 })
    expect((await remove(1)).status).toBe(200)
  })
})
