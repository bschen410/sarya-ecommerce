import request from 'supertest'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { app } from '../src/app.js'
import { pool } from '../src/db.js'
import { signToken } from '../src/middleware/auth.js'

const MEMBER01 = 6
const SALES = 2

const createdOrderIds = new Set()
const createdUserIds = new Set()
const createdProductIds = new Set()
const createdDiscountCodes = new Set()

let seq = 0
const uniqueSuffix = () => `${Date.now()}_${++seq}`

async function createTestProduct({
  model = `TEST-MODEL-${uniqueSuffix()}`,
  name = `測試商品 ${seq}`,
  price = 4000,
  stock = [1, 0, 0],
} = {}) {
  const { rows } = await pool.query(
    `INSERT INTO product (model, name, description, brand, category, price, warranty_months, sn_required, status)
     VALUES ($1, $2, '自動化測試商品', 'AMD', 'cpu', $3, 12, false, 'on_shelf')
     RETURNING productid`,
    [model, name, price],
  )
  const { productid } = rows[0]
  createdProductIds.add(productid)

  for (let i = 0; i < stock.length; i++) {
    await pool.query(
      'INSERT INTO inventory (productid, storeid, on_hand_qty, reserved_qty) VALUES ($1, $2, $3, 0)',
      [productid, i + 1, stock[i]],
    )
  }
  return productid
}

async function registerMember(index) {
  const suffix = uniqueSuffix()
  const loginid = `conc_user_${index}_${suffix}`.slice(0, 50)
  const res = await request(app).post('/api/auth/register').send({
    loginid,
    password: 'TestUser1234',
    name: `測試會員${index}`,
    email: `${loginid}@example.com`,
    phone: `09123456${String(index).padStart(2, '0')}`,
    zip_code: '106',
    address: `台北市大安區測試路 ${index} 號`,
  })
  expect(res.status).toBe(201)
  const userId = res.body.user.user_id
  createdUserIds.add(userId)

  const addrRes = await request(app)
    .get('/api/addresses')
    .set('Authorization', `Bearer ${res.body.token}`)
  expect(addrRes.status).toBe(200)
  expect(addrRes.body.length).toBeGreaterThanOrEqual(1)

  return {
    userId,
    loginid,
    token: res.body.token,
    addressId: addrRes.body[0].address_id,
  }
}

async function insertRawOrder({
  customerId = MEMBER01,
  subtotal = 1000,
  discountAmt = 100,
  coinUsed = 50,
  shippingFee = 100,
  tax = 45,
  total = 995,
  status = 'received',
} = {}) {
  const { rows } = await pool.query(
    `INSERT INTO orders (
       customer_id, recipient, recv_phone, ship_address, ship_method, payment_method,
       subtotal, discount_amt, coin_used, shipping_fee, tax, total, status
     )
     VALUES ($1, '測試收件人', '0912-345-678', '106 台北市大安區測試路 1 號', 'home_delivery', 'credit_card',
             $2, $3, $4, $5, $6, $7, $8)
     RETURNING orderid`,
    [customerId, subtotal, discountAmt, coinUsed, shippingFee, tax, total, status],
  )
  const { orderid } = rows[0]
  createdOrderIds.add(orderid)
  return orderid
}

async function cleanup() {
  const userIds = [...createdUserIds]
  const productIds = [...createdProductIds]
  const discountCodes = [...createdDiscountCodes]
  const orderIds = new Set(createdOrderIds)

  if (userIds.length) {
    const { rows } = await pool.query('SELECT orderid FROM orders WHERE customer_id = ANY($1::int[])', [userIds])
    for (const r of rows) orderIds.add(r.orderid)
  }
  if (productIds.length) {
    const { rows } = await pool.query(
      'SELECT DISTINCT orderid FROM order_item WHERE productid = ANY($1::int[])',
      [productIds],
    )
    for (const r of rows) orderIds.add(r.orderid)
  }

  const allOrderIds = [...orderIds]
  if (allOrderIds.length) {
    await pool.query('DELETE FROM coin_log WHERE orderid = ANY($1::int[])', [allOrderIds])
    await pool.query('DELETE FROM payment WHERE orderid = ANY($1::int[])', [allOrderIds])
    await pool.query('DELETE FROM order_log WHERE orderid = ANY($1::int[])', [allOrderIds])
    await pool.query('DELETE FROM order_discount WHERE orderid = ANY($1::int[])', [allOrderIds])
    await pool.query('DELETE FROM order_item WHERE orderid = ANY($1::int[])', [allOrderIds])
    await pool.query('DELETE FROM orders WHERE orderid = ANY($1::int[])', [allOrderIds])
  }

  if (discountCodes.length) {
    await pool.query('DELETE FROM discount_product WHERE code = ANY($1::text[])', [discountCodes])
    await pool.query('DELETE FROM discount WHERE code = ANY($1::text[])', [discountCodes])
  }

  if (productIds.length) {
    await pool.query('DELETE FROM cart_item WHERE productid = ANY($1::int[])', [productIds])
    await pool.query('DELETE FROM discount_product WHERE productid = ANY($1::int[])', [productIds])
    await pool.query('DELETE FROM inventory WHERE productid = ANY($1::int[])', [productIds])
    await pool.query('DELETE FROM product WHERE productid = ANY($1::int[])', [productIds])
  }

  if (userIds.length) {
    await pool.query('DELETE FROM coin_log WHERE customer_id = ANY($1::int[])', [userIds])
    await pool.query('DELETE FROM customer WHERE customer_id = ANY($1::int[])', [userIds])
    await pool.query('DELETE FROM users WHERE user_id = ANY($1::int[])', [userIds])
  }

  createdOrderIds.clear()
  createdUserIds.clear()
  createdProductIds.clear()
  createdDiscountCodes.clear()
}

afterEach(cleanup)
afterAll(() => pool.end())

// =====================================================================
// 1. 併發下單測試（WMBS-N-604）
// =====================================================================
describe('併發下單測試（WMBS-N-604）', () => {
  it('5 位會員同時搶購最後 1 件商品，恰好只有 1 筆成功，其餘 4 筆回 409 庫存不足且絕不超賣', async () => {
    const BUYER_COUNT = 5
    const productid = await createTestProduct({ name: '限量搶購商品', price: 4000, stock: [1, 0, 0] })
    const buyers = await Promise.all(Array.from({ length: BUYER_COUNT }, (_, i) => registerMember(i + 1)))

    // 5 位會員各自將最後 1 件加入購物車（加入購物車不預扣庫存）
    for (const buyer of buyers) {
      const cartRes = await request(app)
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${buyer.token}`)
        .send({ productid, quantity: 1 })
      expect(cartRes.status).toBe(200)
    }

    // 取得結帳試算總額（4000 滿 3000 免運，稅額 200，總計 4200）
    const previewRes = await request(app)
      .post('/api/checkout/preview')
      .set('Authorization', `Bearer ${buyers[0].token}`)
      .send({ productids: [productid], ship_method: 'home_delivery', coin_used: 0 })
    expect(previewRes.status).toBe(200)
    const expectedTotal = previewRes.body.total

    // 5 位會員同時送出下單請求
    const results = await Promise.all(
      buyers.map((buyer) =>
        request(app)
          .post('/api/orders')
          .set('Authorization', `Bearer ${buyer.token}`)
          .send({
            productids: [productid],
            ship_method: 'home_delivery',
            payment_method: 'credit_card',
            address_id: buyer.addressId,
            coin_used: 0,
            expected_total: expectedTotal,
          }),
      ),
    )

    const succeeded = results.filter((r) => r.status === 201)
    const conflicted = results.filter((r) => r.status === 409)

    expect(succeeded).toHaveLength(1)
    expect(conflicted).toHaveLength(BUYER_COUNT - 1)
    for (const res of conflicted) {
      expect(res.body.message).toContain('庫存不足')
    }

    const winningOrderId = succeeded[0].body.orderid
    createdOrderIds.add(winningOrderId)

    // 驗證資料庫庫存：reserved_qty 精確增加 1，所有倉庫皆滿足 on_hand_qty - reserved_qty >= 0
    const { rows: invRows } = await pool.query(
      'SELECT storeid, on_hand_qty, reserved_qty FROM inventory WHERE productid = $1 ORDER BY storeid',
      [productid],
    )
    expect(invRows).toEqual([
      { storeid: 1, on_hand_qty: 1, reserved_qty: 1 },
      { storeid: 2, on_hand_qty: 0, reserved_qty: 0 },
      { storeid: 3, on_hand_qty: 0, reserved_qty: 0 },
    ])
    const totalReserved = invRows.reduce((sum, r) => sum + r.reserved_qty, 0)
    expect(totalReserved).toBe(1)
    for (const row of invRows) {
      expect(row.on_hand_qty - row.reserved_qty).toBeGreaterThanOrEqual(0)
    }

    const { rows: stockView } = await pool.query(
      'SELECT on_hand_qty, reserved_qty, available_qty FROM v_product_stock WHERE productid = $1',
      [productid],
    )
    expect(stockView).toEqual([{ on_hand_qty: 1, reserved_qty: 1, available_qty: 0 }])

    // 驗證僅產生 1 筆訂單明細，且未搶到的 4 位會員購物車仍保留該商品
    const { rows: itemRows } = await pool.query(
      'SELECT orderid, quantity FROM order_item WHERE productid = $1',
      [productid],
    )
    expect(itemRows).toEqual([{ orderid: winningOrderId, quantity: 1 }])

    const { rows: remainingCart } = await pool.query(
      'SELECT 1 FROM cart_item WHERE productid = $1',
      [productid],
    )
    expect(remainingCart).toHaveLength(BUYER_COUNT - 1)
  })
})

// =====================================================================
// 2. 商業規則測試（WMBS-N-603）
// =====================================================================
describe('商業規則測試（WMBS-N-603）', () => {
  describe('庫存不可為負（BR-012）', () => {
    it('on_hand_qty < 0、reserved_qty < 0、reserved_qty > on_hand_qty 皆觸發 DB CHECK error（23514）', async () => {
      const productid = await createTestProduct({ stock: [2, 0, 0] })

      await expect(
        pool.query('UPDATE inventory SET on_hand_qty = -1 WHERE productid = $1 AND storeid = 1', [productid]),
      ).rejects.toMatchObject({ code: '23514' })

      await expect(
        pool.query('UPDATE inventory SET reserved_qty = -1 WHERE productid = $1 AND storeid = 1', [productid]),
      ).rejects.toMatchObject({ code: '23514' })

      await expect(
        pool.query('UPDATE inventory SET reserved_qty = 3 WHERE productid = $1 AND storeid = 1', [productid]),
      ).rejects.toMatchObject({ code: '23514' })

      // 合法邊界值：reserved_qty = on_hand_qty 應成功
      await expect(
        pool.query('UPDATE inventory SET reserved_qty = 2 WHERE productid = $1 AND storeid = 1', [productid]),
      ).resolves.toBeDefined()
    })
  })

  describe('特價期間不可重疊（BR-007）', () => {
    it('同商品於重疊期間設定第二個 special 折扣時觸發 P0001 / BR-007（含新增關聯、修改日期與後台 API）', async () => {
      const productid = await createTestProduct({ stock: [5, 0, 0] })
      const code1 = `TSPEC1_${seq}`
      const code2 = `TSPEC2_${seq}`
      const code3 = `TSPEC3_${seq}`
      createdDiscountCodes.add(code1)
      createdDiscountCodes.add(code2)
      createdDiscountCodes.add(code3)

      // 第一個特價活動：2028-03-01 ~ 2028-03-15
      await pool.query(
        `INSERT INTO discount (code, type, description, start_date, end_date, method, rate)
         VALUES ($1, 'special', '測試特價一', '2028-03-01', '2028-03-15', 'rate', 0.90)`,
        [code1],
      )
      await pool.query('INSERT INTO discount_product (code, productid) VALUES ($1, $2)', [code1, productid])

      // 第二個重疊期間特價活動：2028-03-10 ~ 2028-03-20（寫入 discount_product 時觸發 trigger）
      await pool.query(
        `INSERT INTO discount (code, type, description, start_date, end_date, method, rate)
         VALUES ($1, 'special', '測試特價二（重疊）', '2028-03-10', '2028-03-20', 'rate', 0.85)`,
        [code2],
      )
      await expect(
        pool.query('INSERT INTO discount_product (code, productid) VALUES ($1, $2)', [code2, productid]),
      ).rejects.toMatchObject({
        code: 'P0001',
        message: expect.stringContaining('BR-007'),
      })

      // 第三個不重疊特價活動：2028-03-16 ~ 2028-03-31 應可建立；改為 2028-03-15（邊界重疊）應觸發 trigger
      await pool.query(
        `INSERT INTO discount (code, type, description, start_date, end_date, method, rate)
         VALUES ($1, 'special', '測試特價三（不重疊）', '2028-03-16', '2028-03-31', 'rate', 0.88)`,
        [code3],
      )
      await pool.query('INSERT INTO discount_product (code, productid) VALUES ($1, $2)', [code3, productid])
      await expect(
        pool.query("UPDATE discount SET start_date = '2028-03-15' WHERE code = $1", [code3]),
      ).rejects.toMatchObject({
        code: 'P0001',
        message: expect.stringContaining('BR-007'),
      })

      // 透過後台 API 建立重疊特價活動亦回 409 與 BR-007
      const apiRes = await request(app)
        .post('/api/admin/discounts')
        .set('Authorization', `Bearer ${signToken(SALES)}`)
        .send({
          type: 'special',
          description: 'API 重疊特價測試',
          start_date: '2028-03-05',
          end_date: '2028-03-12',
          method: 'rate',
          rate: 0.8,
          productids: [productid],
        })
      expect(apiRes.status).toBe(409)
      expect(apiRes.body.code).toBe('BR-007')
    })
  })

  describe('訂單狀態轉換規則（BR-010）', () => {
    it('合法狀態轉換皆可成功', async () => {
      // 路徑一：received -> processing -> shipping -> closed
      const order1 = await insertRawOrder({ status: 'received' })
      for (const next of ['processing', 'shipping', 'closed']) {
        await pool.query('UPDATE orders SET status = $2 WHERE orderid = $1', [order1, next])
      }
      const { rows: r1 } = await pool.query('SELECT status FROM orders WHERE orderid = $1', [order1])
      expect(r1[0].status).toBe('closed')

      // 路徑二：received -> cancelled
      const order2 = await insertRawOrder({ status: 'received' })
      await pool.query("UPDATE orders SET status = 'cancelled' WHERE orderid = $1", [order2])
      const { rows: r2 } = await pool.query('SELECT status FROM orders WHERE orderid = $1', [order2])
      expect(r2[0].status).toBe('cancelled')

      // 路徑三：received -> processing -> cancelled
      const order3 = await insertRawOrder({ status: 'received' })
      await pool.query("UPDATE orders SET status = 'processing' WHERE orderid = $1", [order3])
      await pool.query("UPDATE orders SET status = 'cancelled' WHERE orderid = $1", [order3])
      const { rows: r3 } = await pool.query('SELECT status FROM orders WHERE orderid = $1', [order3])
      expect(r3[0].status).toBe('cancelled')
    })

    it.each([
      ['received', 'closed'],
      ['received', 'shipping'],
      ['shipping', 'cancelled'],
      ['closed', 'received'],
      ['closed', 'cancelled'],
      ['cancelled', 'shipping'],
      ['cancelled', 'received'],
    ])('非法狀態轉換 %s -> %s 觸發 P0001 / BR-010', async (fromStatus, toStatus) => {
      const orderid = await insertRawOrder({ status: fromStatus })

      await expect(
        pool.query('UPDATE orders SET status = $2 WHERE orderid = $1', [orderid, toStatus]),
      ).rejects.toMatchObject({
        code: 'P0001',
        message: expect.stringContaining('BR-010'),
      })
    })
  })

  describe('訂單總額計算約束（BR-005）', () => {
    it('total != subtotal - discount_amt - coin_used + shipping_fee + tax 時觸發 DB CHECK error（23514）', async () => {
      // 1000 - 100 - 50 + 100 + 45 = 995，寫入 996 應違反 CHECK 約束
      await expect(
        insertRawOrder({
          subtotal: 1000,
          discountAmt: 100,
          coinUsed: 50,
          shippingFee: 100,
          tax: 45,
          total: 996,
        }),
      ).rejects.toMatchObject({ code: '23514' })

      // 符合公式時可成功寫入
      const validOrderId = await insertRawOrder({
        subtotal: 1000,
        discountAmt: 100,
        coinUsed: 50,
        shippingFee: 100,
        tax: 45,
        total: 995,
      })

      // 後續竄改 total 或 discount_amt 導致公式不符亦觸發 23514
      await expect(
        pool.query('UPDATE orders SET total = 990 WHERE orderid = $1', [validOrderId]),
      ).rejects.toMatchObject({ code: '23514' })

      await expect(
        pool.query('UPDATE orders SET discount_amt = 200 WHERE orderid = $1', [validOrderId]),
      ).rejects.toMatchObject({ code: '23514' })
    })
  })
})

// =====================================================================
// 3. 完整端對端整合測試（WMBS-N-602）
// =====================================================================
describe('完整端對端整合測試（WMBS-N-602）', () => {
  it('註冊 → 登入 → 查詢商品 → 加入購物車 → 取得地址 → 結帳試算 → 建立訂單 → 查詢訂單並驗證庫存預扣與購物車清空', async () => {
    const suffix = uniqueSuffix()
    const model = `E2E-CPU-${suffix}`
    const productid = await createTestProduct({
      model,
      name: `端對端測試處理器 ${suffix}`,
      price: 5000,
      stock: [5, 0, 0],
    })

    const loginid = `e2e_member_${suffix}`.slice(0, 50)
    const password = 'E2eUser1234'

    // Step 1: 註冊新會員
    const registerRes = await request(app).post('/api/auth/register').send({
      loginid,
      password,
      name: '張端對端',
      email: `${loginid}@example.com`,
      phone: '0988123456',
      zip_code: '106',
      address: '台北市大安區復興南路一段 100 號',
    })
    expect(registerRes.status).toBe(201)
    const userId = registerRes.body.user.user_id
    createdUserIds.add(userId)
    expect(registerRes.body.user).toEqual({
      user_id: userId,
      loginid,
      name: '張端對端',
      roles: ['customer'],
    })

    // Step 2: 登入
    const loginRes = await request(app).post('/api/auth/login').send({ loginid, password })
    expect(loginRes.status).toBe(200)
    expect(loginRes.body.token).toBeTruthy()
    expect(loginRes.body.user.user_id).toBe(userId)
    const authHeader = `Bearer ${loginRes.body.token}`

    // Step 3: 查詢商品列表與單一商品詳細
    const listRes = await request(app).get('/api/products').query({ keyword: model, in_stock: 'true' })
    expect(listRes.status).toBe(200)
    expect(listRes.body.products).toHaveLength(1)
    expect(listRes.body.products[0]).toMatchObject({
      productid,
      model,
      price: 5000,
      available_qty: 5,
    })

    const detailRes = await request(app).get(`/api/products/${productid}`)
    expect(detailRes.status).toBe(200)
    expect(detailRes.body).toMatchObject({
      productid,
      price: 5000,
      available_qty: 5,
      max_qty: 5,
    })

    // Step 4: 加入購物車（數量 2）
    const addCartRes = await request(app)
      .post('/api/cart/items')
      .set('Authorization', authHeader)
      .send({ productid, quantity: 2 })
    expect(addCartRes.status).toBe(200)
    expect(addCartRes.body.items).toHaveLength(1)
    expect(addCartRes.body.items[0]).toMatchObject({
      productid,
      quantity: 2,
      issue: null,
    })

    // Step 5: 取得收件地址
    const addrRes = await request(app).get('/api/addresses').set('Authorization', authHeader)
    expect(addrRes.status).toBe(200)
    expect(addrRes.body).toHaveLength(1)
    expect(addrRes.body[0]).toMatchObject({
      recipient: '張端對端',
      recv_phone: '0988-123-456',
      zip_code: '106',
      detail: '台北市大安區復興南路一段 100 號',
    })
    const addressId = addrRes.body[0].address_id

    // Step 6: 結帳試算（5000 * 2 = 10000，滿 3000 免運，未滿 20000 無季節折扣，稅額 500，總計 10500）
    const previewRes = await request(app)
      .post('/api/checkout/preview')
      .set('Authorization', authHeader)
      .send({
        productids: [productid],
        ship_method: 'home_delivery',
        coin_used: 0,
      })
    expect(previewRes.status).toBe(200)
    expect(previewRes.body).toMatchObject({
      subtotal: 10000,
      items_total: 10000,
      seasonal_discount: 0,
      discount_amt: 0,
      goods_total: 10000,
      coin_used: 0,
      shipping_fee: 0,
      tax: 500,
      total: 10500,
    })

    // Step 7: 建立訂單
    const orderRes = await request(app)
      .post('/api/orders')
      .set('Authorization', authHeader)
      .send({
        productids: [productid],
        ship_method: 'home_delivery',
        payment_method: 'credit_card',
        address_id: addressId,
        coin_used: 0,
        expected_total: previewRes.body.total,
      })
    expect(orderRes.status).toBe(201)
    const { orderid } = orderRes.body
    createdOrderIds.add(orderid)
    expect(orderRes.body).toMatchObject({
      orderid: expect.any(Number),
      status: 'received',
      total: 10500,
      payment: {
        method: 'credit_card',
        amount: 10500,
        status: 'paid',
      },
    })

    // Step 8: 查詢訂單
    const getOrderRes = await request(app)
      .get(`/api/orders/${orderid}`)
      .set('Authorization', authHeader)
    expect(getOrderRes.status).toBe(200)
    expect(getOrderRes.body).toMatchObject({
      orderid,
      status: 'received',
      recipient: '張端對端',
      recv_phone: '0988-123-456',
      ship_address: '106 台北市大安區復興南路一段 100 號',
      ship_method: 'home_delivery',
      payment_method: 'credit_card',
      subtotal: 10000,
      discount_amt: 0,
      coin_used: 0,
      shipping_fee: 0,
      tax: 500,
      total: 10500,
    })
    expect(getOrderRes.body.items).toHaveLength(1)
    expect(getOrderRes.body.items[0]).toMatchObject({
      productid,
      quantity: 2,
      unit_price: 5000,
      item_subtotal: 10000,
    })

    // Step 9: 驗證庫存預扣與購物車清空
    const { rows: invRows } = await pool.query(
      'SELECT on_hand_qty, reserved_qty FROM inventory WHERE productid = $1 AND storeid = 1',
      [productid],
    )
    expect(invRows).toEqual([{ on_hand_qty: 5, reserved_qty: 2 }])

    const afterProductRes = await request(app).get(`/api/products/${productid}`)
    expect(afterProductRes.status).toBe(200)
    expect(afterProductRes.body.available_qty).toBe(3)

    const afterCartRes = await request(app).get('/api/cart').set('Authorization', authHeader)
    expect(afterCartRes.status).toBe(200)
    expect(afterCartRes.body.items).toEqual([])
  })
})
