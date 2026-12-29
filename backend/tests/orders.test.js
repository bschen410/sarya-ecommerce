import request from 'supertest'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { app } from '../src/app.js'
import { pool } from '../src/db.js'
import { allocate } from '../src/inventory.js'
import { signToken } from '../src/middleware/auth.js'

const MEMBER01 = 6 // 沙幣 500，地址 1、2
const MEMBER02 = 7 // 沙幣 0，地址 3
const MEMBER03 = 8 // 沙幣 120，地址 4
const ADDRESS = { [MEMBER01]: 1, [MEMBER02]: 3, [MEMBER03]: 4 }

const send = (method, path, body, userId = MEMBER01) =>
  request(app)[method](path).set('Authorization', `Bearer ${signToken(userId)}`).send(body)
const getOrder = (id, userId) => send('get', `/api/orders/${id}`, undefined, userId)

async function fillCart(quantities, userId = MEMBER01) {
  for (const [productid, quantity] of Object.entries(quantities)) {
    await pool.query(
      'INSERT INTO cart_item (cart_id, productid, quantity) SELECT cart_id, $2, $3 FROM cart WHERE customer_id = $1',
      [userId, productid, quantity],
    )
  }
  return Object.keys(quantities).map(Number)
}
const setStock = (productid, ...onHand) => Promise.all(onHand.map((qty, i) =>
  pool.query('UPDATE inventory SET on_hand_qty = $3 WHERE productid = $1 AND storeid = $2', [productid, i + 1, qty])))
const order = (body, userId = MEMBER01) =>
  send('post', '/api/orders', { ship_method: 'home_delivery', payment_method: 'credit_card', address_id: ADDRESS[userId], ...body }, userId)

// 先試算再下單，與前端流程相同
async function checkout(body, userId) {
  const quote = await send('post', '/api/checkout/preview', { ship_method: 'home_delivery', ...body }, userId)
  expect(quote.status).toBe(200)
  return order({ ...body, expected_total: quote.body.total }, userId)
}

const query = async (sql, params) => (await pool.query(sql, params)).rows
const TABLES = ['orders', 'order_item', 'order_discount', 'order_log', 'payment', 'coin_log', 'wh_log']
// 下單會動到的所有資料，用來確認失敗時完全沒有變動
async function snapshot() {
  const counts = await Promise.all(TABLES.map(async (t) => [t, (await query(`SELECT COUNT(*)::int AS n FROM ${t}`))[0].n]))
  return {
    ...Object.fromEntries(counts),
    inventory: await query('SELECT * FROM inventory ORDER BY productid, storeid'),
    coins: await query('SELECT customer_id, sand_coin FROM customer ORDER BY customer_id'),
    cart: await query('SELECT * FROM cart_item ORDER BY cart_id, productid'),
  }
}
const reserved = async (productid) =>
  (await query('SELECT reserved_qty FROM inventory WHERE productid = $1 ORDER BY storeid', [productid])).map((r) => r.reserved_qty)

const initialStock = await query('SELECT productid, storeid, on_hand_qty, reserved_qty FROM inventory')
const [{ maxOrderId: initialMaxOrderId }] = await query('SELECT COALESCE(MAX(orderid), 0)::int AS "maxOrderId" FROM orders')
const [{ maxCoinLogId: initialMaxCoinLogId }] = await query('SELECT COALESCE(MAX(log_id), 0)::int AS "maxCoinLogId" FROM coin_log')
afterEach(async () => {
  vi.restoreAllMocks()
  await pool.query('DELETE FROM coin_log WHERE log_id > $1', [initialMaxCoinLogId])
  for (const table of ['payment', 'order_log', 'order_discount', 'order_item', 'orders']) {
    await pool.query(`DELETE FROM ${table} WHERE orderid > $1`, [initialMaxOrderId])
  }
  await pool.query('DELETE FROM cart_item')
  await pool.query("UPDATE product SET status = 'on_shelf'")
  await pool.query("UPDATE warehouse SET status = 'active'")
  await pool.query('UPDATE product SET price = 7290 WHERE productid = 2')
  await pool.query('UPDATE customer SET sand_coin = CASE customer_id WHEN 6 THEN 500 WHEN 7 THEN 0 ELSE 120 END')
  await pool.query(
    `UPDATE inventory i SET reserved_qty = s.reserved_qty, on_hand_qty = s.on_hand_qty
       FROM unnest($1::int[], $2::int[], $3::int[], $4::int[]) AS s(productid, storeid, on_hand_qty, reserved_qty)
      WHERE i.productid = s.productid AND i.storeid = s.storeid`,
    ['productid', 'storeid', 'on_hand_qty', 'reserved_qty'].map((f) => initialStock.map((row) => row[f])),
  )
})
afterAll(() => pool.end())

describe('POST /api/orders：成功', () => {
  it('寫入訂單、明細、折扣、狀態、付款、預扣庫存與沙幣，只移除已購買的商品', async () => {
    const productids = await fillCart({ 2: 1, 16: 1, 29: 1 })
    await fillCart({ 27: 1 }) // 沒有選取
    const res = await checkout({ productids, coin_used: 200 })
    expect(res.status).toBe(201)
    const { orderid } = res.body

    const [row] = await query('SELECT * FROM orders WHERE orderid = $1', [orderid])
    expect(row).toMatchObject({
      customer_id: MEMBER01, recipient: '林小美', recv_phone: '0912-345-678', ship_address: '106 台北市大安區忠孝東路三段 1 號',
      ship_method: 'home_delivery', payment_method: 'credit_card', status: 'received',
      subtotal: '15370.00', discount_amt: '823.00', coin_used: 200, shipping_fee: '0.00', tax: '727.00', total: '15074.00',
    })

    const items = await query('SELECT * FROM order_item WHERE orderid = $1 ORDER BY line_no', [orderid])
    expect(items.map((i) => [i.line_no, i.productid, i.discount_code, i.unit_price, i.quantity, i.item_subtotal])).toEqual([
      [1, 2, null, '7290.00', 1, '7290.00'],
      [2, 16, 'SPCSSD85', '5490.00', 1, '4667.00'],
      [3, 29, 'SPCFANBOGO', '2590.00', 1, '2590.00'],
      [4, 29, 'SPCFANBOGO', '0.00', 1, '0.00'], // 贈品
    ])
    expect(new Set(items.map((i) => i.reserved_storeid)).size).toBe(1) // 單一倉庫出貨
    expect(items.every((i) => i.ship_storeid === null)).toBe(true)
    expect((await reserved(29)).reduce((a, b) => a + b)).toBe(2)
    expect(await query('SELECT code FROM order_discount WHERE orderid = $1 ORDER BY code', [orderid]))
      .toEqual([{ code: 'FREESHIP3000' }, { code: 'SPCFANBOGO' }, { code: 'SPCSSD85' }])
    expect(await query('SELECT employee_id, old_status, new_status FROM order_log WHERE orderid = $1', [orderid]))
      .toEqual([{ employee_id: null, old_status: null, new_status: 'received' }])
    expect((await query('SELECT * FROM payment WHERE orderid = $1', [orderid]))[0])
      .toMatchObject({ method: 'credit_card', amount: '15074.00', status: 'paid', paid_at: expect.any(Date) })
    expect(await query('SELECT customer_id, orderid, points, type FROM coin_log WHERE orderid = $1', [orderid]))
      .toEqual([{ customer_id: MEMBER01, orderid, points: -200, type: 'redeem' }])
    expect((await query('SELECT sand_coin FROM customer WHERE customer_id = $1', [MEMBER01]))[0].sand_coin).toBe(300)
    expect(await query('SELECT productid FROM cart_item')).toEqual([{ productid: 27 }])
  })

  it('預扣不改變現有數量，也不寫 wh_log', async () => {
    const before = await snapshot()
    await checkout({ productids: await fillCart({ 2: 2 }) })
    const after = await snapshot()
    expect(after.inventory.map((i) => i.on_hand_qty)).toEqual(before.inventory.map((i) => i.on_hand_qty))
    expect(after.wh_log).toBe(before.wh_log)
    expect(after.coin_log).toBe(before.coin_log) // 沒用沙幣就不寫紀錄
  })

  it('季節折扣計入 discount_amt 與 order_discount', async () => {
    const res = await checkout({ productids: await fillCart({ 12: 1 }) })
    expect(res.body).toMatchObject({
      subtotal: 29990, discount_amt: 6238, items_total: 26391, seasonal_discount: 2639, tax: 1188, total: 24940,
    })
    expect(res.body.discounts.map((d) => d.code)).toEqual(['FREESHIP3000', 'SEASON90', 'SPCGPU88'])
  })

  it('ATM 產生虛擬帳號，付款狀態為 pending', async () => {
    const res = await checkout({ productids: await fillCart({ 2: 1 }), payment_method: 'atm' })
    expect(res.body.payment).toMatchObject({ method: 'atm', status: 'pending', paid_at: null, txn_no: expect.stringMatching(/^988\d{13}$/) })
  })

  it('下單後改價、改名不影響訂單（BR-011）', async () => {
    const { orderid } = (await checkout({ productids: await fillCart({ 2: 1 }) })).body
    const [{ name }] = await query('SELECT name FROM product WHERE productid = 2')
    await pool.query("UPDATE product SET price = 1, name = '改名' WHERE productid = 2")
    try {
      expect((await getOrder(orderid)).body.items[0]).toMatchObject({ product_name: name, unit_price: 7290 })
    } finally {
      await pool.query('UPDATE product SET name = $1 WHERE productid = 2', [name])
    }
  })

  it('多傳的卡號不會寫入資料庫或 log', async () => {
    const card = '4111111111111111'
    const spies = ['log', 'info', 'warn', 'error'].map((m) => vi.spyOn(console, m))
    const res = await checkout({ productids: await fillCart({ 2: 1 }), card_number: card, cvc: '987' })
    expect(res.status).toBe(201)
    expect(JSON.stringify(res.body)).not.toContain(card)
    expect(JSON.stringify([await query('SELECT * FROM orders'), await query('SELECT * FROM payment')])).not.toContain(card)
    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
  })
})

describe('POST /api/orders：倉庫分配', () => {
  const lines = (orderid) =>
    query('SELECT reserved_storeid AS store, quantity AS qty, unit_price::float AS price, item_subtotal::float AS subtotal FROM order_item WHERE orderid = $1 ORDER BY line_no', [orderid])

  it('單一倉庫不足時拆倉，同一商品拆成多列；顯示時合併', async () => {
    const res = await checkout({ productids: await fillCart({ 1: 3 }) }) // 台北 2、台中 1
    expect(await lines(res.body.orderid)).toEqual([
      { store: 1, qty: 2, price: 15990, subtotal: 31980 },
      { store: 2, qty: 1, price: 15990, subtotal: 15990 },
    ])
    expect(await reserved(1)).toEqual([2, 1, 0])
    expect(res.body.items).toHaveLength(1)
    expect(res.body.items[0].quantity).toBe(3)
  })

  it('買一送一拆倉時，購買與贈品各自成列且總數正確', async () => {
    await setStock(29, 3, 1, 0)
    const res = await checkout({ productids: await fillCart({ 29: 2 }) })
    expect(await lines(res.body.orderid)).toEqual([
      { store: 1, qty: 2, price: 2590, subtotal: 5180 },
      { store: 1, qty: 1, price: 0, subtotal: 0 },
      { store: 2, qty: 1, price: 0, subtotal: 0 },
    ])
    expect(await reserved(29)).toEqual([3, 1, 0])
    expect(res.body.items.map((i) => [i.unit_price, i.quantity])).toEqual([[2590, 2], [0, 2]])
  })

  it('贈品庫存不足就不能下單', async () => {
    await setStock(29, 3, 0, 0)
    const productids = await fillCart({ 29: 2 })
    const before = await snapshot()
    expect((await order({ productids, expected_total: 5439 })).status).toBe(409)
    expect(await snapshot()).toEqual(before)
  })

  it('不使用停用的倉庫', async () => {
    await pool.query("UPDATE warehouse SET status = 'disabled' WHERE storeid = 1")
    const res = await checkout({ productids: await fillCart({ 2: 1 }) })
    expect((await lines(res.body.orderid))[0].store).not.toBe(1)
    expect((await reserved(2))[0]).toBe(0)
  })
})

describe('POST /api/orders：失敗時完全不變動', () => {
  async function expectUnchanged(status, body, userId) {
    const before = await snapshot()
    const res = await order(body, userId)
    expect(res.status).toBe(status)
    expect(await snapshot()).toEqual(before)
    return res.body.message
  }

  it('總額與試算不同（改價、數量改變或前端竄改）回 409', async () => {
    const productids = await fillCart({ 2: 1 })
    expect(await expectUnchanged(409, { productids, expected_total: 1 })).toBe('訂單金額已變更，請重新確認後再送出')
    await pool.query('UPDATE product SET price = 7000 WHERE productid = 2')
    await expectUnchanged(409, { productids, expected_total: 7655 }) // 原價時的總額
    expect((await order({ productids, expected_total: 7350 })).status).toBe(201)
  })

  it('庫存不足、沙幣超過餘額、商品不在購物車', async () => {
    await fillCart({ 1: 4, 2: 1 })
    expect(await expectUnchanged(409, { productids: [1], expected_total: 0 })).toContain('庫存不足')
    expect(await expectUnchanged(409, { productids: [2], coin_used: 501, expected_total: 0 })).toBe('沙幣餘額不足')
    expect(await expectUnchanged(409, { productids: [3], expected_total: 0 })).toContain('購物車內容已變更')
    expect(await expectUnchanged(409, { productids: [2], discount_code: 'SEASON90', expected_total: 7655 })).toContain('未達折扣門檻')
  })

  it.each([
    [{ address_id: undefined }], [{ address_id: '1' }], [{ payment_method: 'cash' }],
    [{ expected_total: undefined }], [{ expected_total: '7655' }], [{ ship_method: undefined }], [{ productids: [] }],
  ])('格式錯誤 %j 回 400', async (fields) => {
    await fillCart({ 2: 1 })
    await expectUnchanged(400, { productids: [2], expected_total: 7655, ...fields })
  })

  // 讓每一步寫入各失敗一次，確認前面已完成的步驟都會 rollback
  it.each([
    ['inventory', 'UPDATE'], ['orders', 'INSERT'], ['order_item', 'INSERT'], ['order_discount', 'INSERT'], ['order_log', 'INSERT'],
    ['payment', 'INSERT'], ['customer', 'UPDATE'], ['coin_log', 'INSERT'], ['cart_item', 'DELETE'],
  ])('%s %s 失敗時全部 rollback', async (table, event) => {
    const productids = await fillCart({ 2: 1, 29: 1 })
    await pool.query(`
      CREATE FUNCTION test_fail() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION '測試用錯誤'; END $$ LANGUAGE plpgsql;
      CREATE TRIGGER test_fail BEFORE ${event} ON ${table} FOR EACH ROW EXECUTE FUNCTION test_fail()`)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await expectUnchanged(500, { productids, coin_used: 100, expected_total: 10274 })
      expect(log).toHaveBeenCalledOnce()
      expect(log.mock.calls[0][0].message).toBe('測試用錯誤')
    } finally {
      await pool.query('DROP FUNCTION test_fail CASCADE')
    }
  })
})

describe('權限（WMBS-N-503、BR-021）', () => {
  it('未登入 401，員工與管理員 403', async () => {
    expect((await request(app).post('/api/orders').send({})).status).toBe(401)
    expect((await request(app).get('/api/orders/1')).status).toBe(401)
    for (const staff of [1, 2, 3]) {
      expect((await order({}, staff)).status).toBe(403)
      expect((await getOrder(1, staff)).status).toBe(403)
    }
  })

  it('不能使用別人的地址或購物車，不能看別人的訂單', async () => {
    const productids = await fillCart({ 2: 1 })
    const before = await snapshot()
    expect((await order({ productids, address_id: ADDRESS[MEMBER02], expected_total: 7655 })).status).toBe(404)
    expect((await order({ productids, expected_total: 7655 }, MEMBER02)).status).toBe(409)
    expect(await snapshot()).toEqual(before)

    const { orderid } = (await checkout({ productids })).body
    expect((await getOrder(orderid)).status).toBe(200)
    expect((await getOrder(orderid, MEMBER02)).status).toBe(404)
    expect((await getOrder(999999)).status).toBe(404)
    expect((await getOrder('abc')).status).toBe(400)
  })

  it('被停權的會員不能下單', async () => {
    const productids = await fillCart({ 2: 1 })
    await pool.query("UPDATE users SET status = 'suspended' WHERE user_id = 6")
    try {
      expect((await order({ productids, expected_total: 7655 })).status).toBe(401)
    } finally {
      await pool.query("UPDATE users SET status = 'active' WHERE user_id = 6")
    }
  })
})

describe('併發下單（WMBS-N-604、WMBS-N-403）', () => {
  it('多位會員同時買最後一件，只有一筆成功', async () => {
    const members = [MEMBER01, MEMBER02, MEMBER03]
    for (let round = 0; round < 5; round++) {
      await pool.query('UPDATE inventory SET reserved_qty = 0 WHERE productid = 2')
      await setStock(2, 0, 1, 0)
      await pool.query('DELETE FROM cart_item')
      for (const id of members) await fillCart({ 2: 1 }, id)
      const results = await Promise.all(members.map((id) => order({ productids: [2], expected_total: 7655 }, id)))
      expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409])
      expect(await reserved(2)).toEqual([0, 1, 0])
      expect(await query('SELECT 1 FROM cart_item')).toHaveLength(2) // 沒買到的人購物車保留
    }
  })

  it('同一會員連點下單只成立一筆，沙幣只扣一次', async () => {
    const productids = await fillCart({ 2: 1 })
    const results = await Promise.all(Array.from({ length: 4 }, () => order({ productids, coin_used: 300, expected_total: 7355 })))
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409])
    expect(await query('SELECT 1 FROM orders WHERE orderid > $1', [initialMaxOrderId])).toHaveLength(1)
    expect((await query('SELECT sand_coin FROM customer WHERE customer_id = 6'))[0].sand_coin).toBe(200)
    expect((await reserved(2)).reduce((a, b) => a + b)).toBe(1)
  })

  it('同一會員同時結帳不同商品時，沙幣不會重複使用', async () => {
    await fillCart({ 2: 1, 16: 1 })
    const results = await Promise.all([
      order({ productids: [2], coin_used: 400, expected_total: 7255 }),
      order({ productids: [16], coin_used: 400, expected_total: 4500 }),
    ])
    expect(results.map((r) => r.status).sort()).toEqual([201, 409])
    expect((await query('SELECT sand_coin FROM customer WHERE customer_id = 6'))[0].sand_coin).toBe(100)
  })

  it('以不同順序購買相同商品時不會 deadlock', async () => {
    const members = [MEMBER01, MEMBER02, MEMBER03]
    for (let round = 0; round < 5; round++) {
      await pool.query('DELETE FROM cart_item')
      await fillCart({ 1: 1 }, MEMBER01)
      await fillCart({ 4: 1 }, MEMBER01)
      await fillCart({ 4: 1 }, MEMBER02)
      await fillCart({ 1: 1 }, MEMBER02)
      await fillCart({ 4: 1 }, MEMBER03)
      await pool.query('UPDATE inventory SET reserved_qty = 0')
      const results = await Promise.all(members.map((id) => (id === MEMBER03
        ? order({ productids: [4], expected_total: 5450 }, id)
        : order({ productids: id === MEMBER01 ? [1, 4] : [4, 1], expected_total: 20015 }, id)))) // 21,180 → 9 折 19,062 + 稅 953
      expect(results.map((r) => r.status)).toEqual([201, 201, 201])
    }
  })
})

describe('allocate()', () => {
  const stock = (rows) => rows.map(([productid, storeid, available]) => ({ productid, storeid, available }))
  const plan = (needs, rows) => {
    const result = allocate(needs.map(([productid, quantity]) => ({ productid, quantity })), stock(rows))
    return result && Object.fromEntries([...result].map(([id, parts]) => [id, parts.map((p) => [p.storeid, p.quantity])]))
  }

  it('有倉庫能出整張訂單時只用那一個', () => {
    expect(plan([[1, 2], [2, 1]], [[1, 1, 9], [1, 2, 2], [2, 1, 0], [2, 2, 1]])).toEqual({ 1: [[2, 2]], 2: [[2, 1]] })
  })

  it('不能單倉出貨時，盡量沿用已選到的倉庫', () => {
    expect(plan([[1, 1], [2, 1], [3, 1]], [[1, 1, 1], [2, 2, 1], [3, 1, 1], [3, 2, 5], [3, 3, 9]]))
      .toEqual({ 1: [[1, 1]], 2: [[2, 1]], 3: [[2, 1]] })
  })

  it('單項商品有倉庫足夠時不拆倉；都不夠才拆；總量不足回傳 null', () => {
    expect(plan([[1, 3]], [[1, 1, 2], [1, 2, 3]])).toEqual({ 1: [[2, 3]] })
    expect(plan([[1, 5]], [[1, 1, 2], [1, 2, 3], [1, 3, 1]])).toEqual({ 1: [[2, 3], [1, 2]] })
    expect(plan([[1, 7]], [[1, 1, 2], [1, 2, 3], [1, 3, 1]])).toBeNull()
    expect(plan([[1, 1]], [])).toBeNull()
  })
})
