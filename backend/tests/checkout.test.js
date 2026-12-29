import request from 'supertest'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { app } from '../src/app.js'
import { calculate } from '../src/checkout.js'
import { pool } from '../src/db.js'
import { signToken } from '../src/middleware/auth.js'

const MEMBER01 = 6 // 沙幣 500
const MEMBER02 = 7

const send = (method, path, body, userId = MEMBER01) =>
  request(app)[method](path).set('Authorization', `Bearer ${signToken(userId)}`).send(body)
const preview = (body, userId) =>
  send('post', '/api/checkout/preview', { ship_method: 'home_delivery', ...body }, userId)

// quantities：{ 商品編號: 數量 }
async function fillCart(quantities, userId = MEMBER01) {
  for (const [productid, quantity] of Object.entries(quantities)) {
    await pool.query(
      'INSERT INTO cart_item (cart_id, productid, quantity) SELECT cart_id, $2, $3 FROM cart WHERE customer_id = $1',
      [userId, productid, quantity],
    )
  }
  return Object.keys(quantities).map(Number)
}

afterEach(async () => {
  await pool.query('DELETE FROM cart_item')
  await pool.query("DELETE FROM discount WHERE code LIKE 'TEST%'")
  await pool.query("UPDATE product SET status = 'on_shelf'")
  await pool.query("DELETE FROM customer_address WHERE recipient = '測試收件人'")
})
afterAll(() => pool.end())

describe('權限（WMBS-N-503）', () => {
  it.each([
    ['get', '/api/addresses'],
    ['post', '/api/addresses'],
    ['post', '/api/checkout/preview'],
  ])('%s %s：未登入 401，員工與管理員 403', async (method, path) => {
    expect((await request(app)[method](path)).status).toBe(401)
    expect((await send(method, path, {}, 1)).status).toBe(403)
    expect((await send(method, path, {}, 2)).status).toBe(403)
  })
})

describe('/api/addresses', () => {
  const VALID = { recipient: ' 測試收件人 ', recv_phone: '0912345678', zip_code: '106', detail: '台北市 1 號' }

  it('只列出自己的地址，依建立順序', async () => {
    const res = await send('get', '/api/addresses')
    expect(res.status).toBe(200)
    expect(res.body.map((a) => a.recipient)).toEqual(['林小美', '林小美（公司）'])
    expect(Object.keys(res.body[0])).toEqual(['address_id', 'recipient', 'recv_phone', 'zip_code', 'detail'])
    expect((await send('get', '/api/addresses', undefined, MEMBER02)).body.map((a) => a.recipient)).toEqual(['黃大華'])
  })

  it('新增地址並統一電話格式，忽略前端傳入的會員編號', async () => {
    const res = await send('post', '/api/addresses', { ...VALID, customer_id: MEMBER02 })
    expect(res.status).toBe(201)
    expect(res.body).toEqual({
      address_id: expect.any(Number), recipient: '測試收件人', recv_phone: '0912-345-678', zip_code: '106', detail: '台北市 1 號',
    })
    expect((await send('get', '/api/addresses')).body).toContainEqual(res.body)
    expect((await send('get', '/api/addresses', undefined, MEMBER02)).body).toHaveLength(1)
  })

  it.each([
    ['recipient', ''], ['recv_phone', '1234'], ['zip_code', '12'], ['detail', 'x'.repeat(256)], ['detail', null],
  ])('%s 為 %j 時回 400', async (field, value) => {
    expect((await send('post', '/api/addresses', { ...VALID, [field]: value })).status).toBe(400)
  })
})

describe('POST /api/checkout/preview：金額（BR-005、BR-006、BR-009）', () => {
  it('特價、買一送一、免運與沙幣；稅額不先扣沙幣', async () => {
    const productids = await fillCart({ 2: 1, 16: 1, 29: 1 })
    const res = await preview({ productids, coin_used: 200 })
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      subtotal: 15370, items_total: 14547, seasonal_discount: 0, discount_amt: 823, coin_used: 200,
      shipping_fee: 0, tax: 727, total: 15074, coin_balance: 500, max_coin: 500,
    })
    expect(res.body.discounts.map((d) => d.code).sort()).toEqual(['FREESHIP3000', 'SPCFANBOGO', 'SPCSSD85'])
    expect(res.body.items.map((i) => [i.productid, i.final_price, i.quantity, i.gift_quantity])).toEqual([
      [2, 7290, 1, 0], [16, 4667, 1, 0], [29, 2590, 1, 1],
    ])
  })

  it('特價、季節折扣與免運可同時套用', async () => {
    const res = await preview({ productids: await fillCart({ 12: 1 }) })
    expect(res.body).toMatchObject({
      items_total: 26391, seasonal_discount: 2639, discount_amt: 6238, goods_total: 23752, shipping_fee: 0, tax: 1188, total: 24940,
    })
    expect(res.body.discounts.map((d) => d.code).sort()).toEqual(['FREESHIP3000', 'SEASON90', 'SPCGPU88'])
  })

  it.each([
    ['home_delivery', 100, 1140],
    ['store_pickup', 60, 1100],
  ])('未達免運門檻：%s 運費 %i', async (ship_method, shipping_fee, total) => {
    const res = await preview({ productids: await fillCart({ 27: 1 }), ship_method }) // 990，稅 50
    expect(res.body).toMatchObject({ shipping_fee, tax: 50, total, shipping_fees: { home_delivery: 100, store_pickup: 60 } })
  })

  it('只計算選取的商品，數量以購物車為準，忽略前端傳入的價格', async () => {
    await fillCart({ 2: 2, 12: 1 })
    const res = await preview({ productids: [2], total: 1, items: [{ productid: 2, price: 1, quantity: 1 }] })
    expect(res.body.items_total).toBe(14580)
    expect(res.body.items).toHaveLength(1)
  })

  it('試算不寫入資料', async () => {
    const productids = await fillCart({ 2: 1 })
    const { rows: [before] } = await pool.query(
      `SELECT (SELECT sand_coin FROM customer WHERE customer_id = 6) AS coin, (SELECT COUNT(*)::int FROM cart_item) AS cart,
              (SELECT SUM(reserved_qty)::int FROM inventory) AS reserved`,
    )
    await preview({ productids, coin_used: 100 })
    const { rows: [after] } = await pool.query(
      `SELECT (SELECT sand_coin FROM customer WHERE customer_id = 6) AS coin, (SELECT COUNT(*)::int FROM cart_item) AS cart,
              (SELECT SUM(reserved_qty)::int FROM inventory) AS reserved`,
    )
    expect(after).toEqual(before)
  })
})

describe('POST /api/checkout/preview：沙幣（BR-018）', () => {
  it('不可超過餘額，也不可超過折扣後商品金額', async () => {
    const productids = await fillCart({ 27: 1 }) // 990
    expect((await preview({ productids, coin_used: 501 })).body.message).toBe('沙幣餘額不足')
    await pool.query('UPDATE customer SET sand_coin = 5000 WHERE customer_id = 6')
    try {
      expect((await preview({ productids })).body.max_coin).toBe(990)
      expect((await preview({ productids, coin_used: 991 })).status).toBe(409)
      expect((await preview({ productids, coin_used: 990 })).body.total).toBe(150) // 運費 100 + 稅 50
    } finally {
      await pool.query('UPDATE customer SET sand_coin = 500 WHERE customer_id = 6')
    }
  })
})

describe('POST /api/checkout/preview：折扣碼（SCS-F-004）', () => {
  it('已自動套用的折扣碼不會重複折，不分大小寫', async () => {
    const productids = await fillCart({ 12: 1 })
    for (const discount_code of ['SEASON90', ' season90 ', 'FREESHIP3000', 'SPCGPU88']) {
      const res = await preview({ productids, discount_code })
      expect(res.status).toBe(200)
      expect(res.body.total).toBe(24940)
    }
  })

  it('不存在、未開始、已過期、未達門檻、商品不適用時說明原因', async () => {
    await pool.query(
      `INSERT INTO discount (code, type, start_date, end_date, method, rate)
       VALUES ('TESTOLD', 'seasonal', CURRENT_DATE - 9, CURRENT_DATE - 1, 'rate', 0.5)`,
    )
    const productids = await fillCart({ 2: 1 })
    const reason = async (discount_code) => {
      const res = await preview({ productids, discount_code })
      expect(res.status).toBe(409)
      return res.body.message
    }
    expect(await reason('NOPE')).toBe('折扣碼不存在')
    expect(await reason('NEWYEAR95')).toBe('折扣碼的活動尚未開始')
    expect(await reason('TESTOLD')).toBe('折扣碼已過期')
    expect(await reason('SEASON90')).toBe('未達折扣門檻 NT$20,000')
    expect(await reason('SPCGPU88')).toBe('選取的商品不適用此折扣碼')
  })

  it('活動最後一天仍可套用；過期的折扣不會自動套用', async () => {
    await pool.query(
      `INSERT INTO discount (code, type, start_date, end_date, method, rate) VALUES
         ('TESTLAST', 'seasonal', CURRENT_DATE, CURRENT_DATE, 'rate', 0.9),
         ('TESTOLD', 'seasonal', CURRENT_DATE - 9, CURRENT_DATE - 1, 'rate', 0.5)`,
    )
    const res = await preview({ productids: await fillCart({ 2: 1 }), discount_code: 'TESTLAST' })
    expect(res.body.seasonal_discount).toBe(729)
  })
})

describe('POST /api/checkout/preview：錯誤', () => {
  it.each([
    [{ productids: [] }], [{ productids: ['2'] }], [{ productids: [0] }], [{ productids: 2 }], [{}],
    [{ productids: [2], ship_method: 'drone' }], [{ productids: [2], ship_method: 'toString' }],
    [{ productids: [2], coin_used: -1 }], [{ productids: [2], coin_used: 1.5 }], [{ productids: [2], coin_used: '1' }],
    [{ productids: [2], discount_code: 1 }], [{ productids: [2], discount_code: '\0' }],
  ])('格式錯誤 %j 回 400', async (body) => {
    expect((await preview(body)).status).toBe(400)
  })

  it('商品不在自己的購物車、已下架或庫存不足時回 409', async () => {
    await fillCart({ 2: 1 }, MEMBER02)
    expect((await preview({ productids: [2] })).body.message).toContain('購物車內容已變更')
    await fillCart({ 1: 4, 16: 1 }) // 商品 1 只有 3 件
    expect((await preview({ productids: [1] })).body.message).toContain('庫存不足')
    await pool.query("UPDATE product SET status = 'off_shelf' WHERE productid = 16")
    expect((await preview({ productids: [16] })).body.message).toContain('已下架')
  })
})

describe('calculate()', () => {
  const line = (final_price, quantity = 1, price = final_price) => ({ price, final_price, quantity })
  const seasonal = (rate, threshold = null) => ({ type: 'seasonal', code: `S${rate}`, rate, threshold })
  const shipping = (threshold) => ({ type: 'shipping', code: 'FREE', rate: null, threshold })
  const calc = (lines, discounts = [], options = {}) => calculate({ lines, discounts, ship_method: 'home_delivery', coin_used: 0, ...options })

  it('季節折扣的門檻看特價後金額，剛好達到就適用', () => {
    expect(calc([line(19999, 1, 25000)], [seasonal(0.9, 20000)]).seasonal_discount).toBe(0)
    expect(calc([line(20000, 1, 25000)], [seasonal(0.9, 20000)]).seasonal_discount).toBe(2000)
  })

  it('免運看季節折扣後的金額，不受沙幣影響', () => {
    expect(calc([line(3100)], [seasonal(0.95), shipping(3000)]).shipping_fee).toBe(100) // 3100 → 2945
    expect(calc([line(3000)], [shipping(3000)], { coin_used: 500 })).toMatchObject({ shipping_fee: 0, tax: 150, total: 2650 })
  })

  it('多個季節折扣依序連乘，門檻都看特價後金額', () => {
    const result = calc([line(10000)], [seasonal(0.9, 10000), seasonal(0.95, 10000)])
    expect(result).toMatchObject({ seasonal_discount: 1450, goods_total: 8550 }) // 10000 → 9000 → 8550
    expect(result.applied).toHaveLength(2)
  })

  it('四捨五入到元；有小數的價格不產生浮點誤差', () => {
    expect(calc([line(1010)]).tax).toBe(51) // 50.5
    expect(calc([line(1009)]).tax).toBe(50) // 50.45
    expect(calc([line(5)], [seasonal(0.9)]).seasonal_discount).toBe(1) // 0.5
    expect(calc([line(19.99, 3)])).toMatchObject({ subtotal: 59.97, tax: 3, total: 162.97 })
  })
})
