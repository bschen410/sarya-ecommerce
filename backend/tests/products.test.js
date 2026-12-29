import request from 'supertest'
import { afterAll, describe, expect, it } from 'vitest'
import { app } from '../src/app.js'
import { pool } from '../src/db.js'

afterAll(() => pool.end())

const list = (query = {}) => request(app).get('/api/products').query(query)
const detail = (id) => request(app).get(`/api/products/${id}`)
const ids = (res) => res.body.products.map((p) => p.productid)
const sortedIds = (res) => ids(res).sort((a, b) => a - b)
const finalPrice = (p) => p.sale_price ?? p.price

// 暫時修改資料，測試結束後還原（所有測試檔共用同一個資料庫）
async function withChange(apply, restore, fn) {
  await pool.query(...apply)
  try {
    await fn()
  } finally {
    await pool.query(...restore)
  }
}

describe('GET /api/products', () => {
  it('不需登入，回傳所有上架商品，欄位使用資料庫名稱、金額為數字', async () => {
    const res = await list()
    expect(res.status).toBe(200)
    expect(res.body.products).toHaveLength(37)
    expect(res.body.products.find((p) => p.productid === 12)).toEqual({
      productid: 12,
      model: 'TUF-RTX5070TI-O16G-GAMING',
      name: 'ASUS TUF Gaming GeForce RTX 5070 Ti 16GB 顯示卡',
      image: null,
      brand: 'ASUS',
      category: 'gpu',
      price: 29990,
      sale_price: 26391,
      promotion: {
        code: 'SPCGPU88',
        method: 'rate',
        description: '顯示卡限時特價 88 折',
        end_date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      },
      warranty_months: 36,
      sn_required: true,
      available_qty: 15,
      max_qty: 15,
    })
  })

  it('不列出下架商品', async () => {
    await withChange(
      ["UPDATE product SET status = 'off_shelf' WHERE productid = 12"],
      ["UPDATE product SET status = 'on_shelf' WHERE productid = 12"],
      async () => {
        const res = await list({ category: 'gpu' })
        expect(sortedIds(res)).toEqual([13, 14, 15])
        expect(res.body.brands).toContainEqual({ name: 'ASUS', count: 1 })
      },
    )
  })
})

describe('關鍵字（SFCS-F-001）', () => {
  it.each([
    ['名稱', '處理器', [1, 2, 3, 4]],
    ['品牌，不分大小寫', 'samsung', [16]],
    ['型號', 'KF432C16', [11]],
    ['多個詞都要符合；不搜尋描述（商品 36 的描述有 5070）', 'ASUS  5070', [12]],
  ])('%s：%s', async (_, keyword, expected) => {
    expect(sortedIds(await list({ keyword }))).toEqual(expected)
  })

  it.each(['%', '_', '\\'])('萬用字元 %s 當成一般文字', async (keyword) => {
    const res = await list({ keyword })
    expect(res.status).toBe(200)
    expect(res.body.products).toEqual([])
  })

  it('空白關鍵字等於沒有篩選', async () => {
    expect((await list({ keyword: '  ' })).body.products).toHaveLength(37)
  })
})

describe('分類（SFCS-F-002）', () => {
  it.each([
    ['最下層', 'ssd', [16, 17, 18]],
    ['中間層包含下層', 'storage', [16, 17, 18, 19]],
    ['最上層包含所有下層', 'peripherals', [30, 31, 32, 33, 34, 35]],
    ['電腦零組件（三層）', 'components', Array.from({ length: 29 }, (_, i) => i + 1)],
    ['不存在的分類', 'nope', []],
  ])('%s：%s', async (_, category, expected) => {
    expect(sortedIds(await list({ category }))).toEqual(expected)
  })
})

describe('品牌、價格、庫存（SFCS-F-002）', () => {
  it('單一品牌', async () => {
    expect(sortedIds(await list({ brand: 'MSI' }))).toEqual([6, 13])
  })

  it('多個品牌為「或」；品牌清單仍列出目前分類的所有品牌', async () => {
    const res = await list({ category: 'gpu', brand: ['ASUS', 'MSI'] })
    expect(sortedIds(res)).toEqual([12, 13, 15])
    expect(res.body.brands).toHaveLength(3)
    expect(res.body.brands).toEqual(
      expect.arrayContaining([{ name: 'ASUS', count: 2 }, { name: 'GIGABYTE', count: 1 }, { name: 'MSI', count: 1 }]),
    )
  })

  it('價格區間用特價比較，包含上下限', async () => {
    // 商品 12 原價 29,990、特價 26,391
    expect(sortedIds(await list({ category: 'gpu', min_price: 26391, max_price: 26391 }))).toEqual([12])
    expect(ids(await list({ category: 'gpu', min_price: 26392 }))).toEqual([])
    expect(sortedIds(await list({ category: 'gpu', max_price: 20231 }))).toEqual([13, 14, 15])
  })

  it('只顯示有庫存', async () => {
    expect(sortedIds(await list({ category: 'monitor' }))).toEqual([30, 31])
    expect(sortedIds(await list({ category: 'monitor', in_stock: 'true' }))).toEqual([30])
    expect(sortedIds(await list({ category: 'monitor', in_stock: 'false' }))).toEqual([30, 31])
  })

  it('全部被預扣時視為沒有庫存', async () => {
    await withChange(
      ['UPDATE inventory SET reserved_qty = on_hand_qty WHERE productid = 30'],
      ['UPDATE inventory SET reserved_qty = 0 WHERE productid = 30'],
      async () => expect(ids(await list({ category: 'monitor', in_stock: 'true' }))).toEqual([]),
    )
  })

  it('條件可以同時使用', async () => {
    const res = await list({ keyword: '顯示卡', category: 'components', brand: 'ASUS', max_price: 10000, in_stock: 'true' })
    expect(ids(res)).toEqual([15])
  })
})

describe('規格值篩選與 spec_fields（SFCS-F-002）', () => {
  it('選了分類時回傳該分類下上架商品的 spec_fields；未選分類回傳空陣列', async () => {
    const allRes = await list()
    expect(allRes.body.spec_fields).toEqual([])

    const cpuRes = await list({ category: 'cpu' })
    expect(cpuRes.status).toBe(200)
    const socketField = cpuRes.body.spec_fields.find((f) => f.field_id === 1)
    expect(socketField).toEqual({
      field_id: 1,
      name: '腳位',
      unit: null,
      values: [
        { value: 'AM5', count: 2 },
        { value: 'LGA1700', count: 1 },
        { value: 'LGA1851', count: 1 },
      ],
    })
  })

  it('單一規格值篩選、同欄位多值為 OR、不同欄位為 AND', async () => {
    // 單一規格：CPU 腳位 = AM5 → 商品 1, 2
    expect(sortedIds(await list({ category: 'cpu', spec: '1:AM5' }))).toEqual([1, 2])

    // 同欄位多值（OR）：CPU 腳位 = AM5 或 LGA1851 → 商品 1, 2, 3
    expect(sortedIds(await list({ category: 'cpu', spec: ['1:AM5', '1:LGA1851'] }))).toEqual([1, 2, 3])

    // 不同欄位（AND）：CPU 腳位 = AM5 且 核心數 = 8 → 商品 1
    expect(sortedIds(await list({ category: 'cpu', spec: ['1:AM5', '2:8'] }))).toEqual([1])

    // 篩選後 spec_fields 仍列出同分類下的所有可選值，方便切換
    const filtered = await list({ category: 'cpu', spec: '1:AM5' })
    const socketField = filtered.body.spec_fields.find((f) => f.field_id === 1)
    expect(socketField.values.map((v) => v.value)).toEqual(['AM5', 'LGA1700', 'LGA1851'])
  })

  it.each(['spec=invalid', 'spec=:AM5', 'spec=1:', 'spec=abc:AM5', 'spec=0:AM5', 'spec=-1:AM5'])(
    'spec 格式錯誤（%s）回 400',
    async (query) => {
      const res = await request(app).get(`/api/products?${query}`)
      expect(res.status).toBe(400)
    },
  )
})

describe('排序（SFCS-F-003）', () => {
  it('預設與 newest 為最新上架在前', async () => {
    const res = await list()
    expect(ids(res).slice(0, 3)).toEqual([37, 36, 35])
    expect(ids(await list({ sort: 'newest' }))).toEqual(ids(res))
  })

  it('價格排序使用特價', async () => {
    // 商品 14 特價 20,231、商品 12 特價 26,391
    expect(ids(await list({ category: 'gpu', sort: 'price_asc' }))).toEqual([15, 13, 14, 12])
    expect(ids(await list({ category: 'gpu', sort: 'price_desc' }))).toEqual([12, 14, 13, 15])

    // 商品 16 原價 5,490 高於商品 4 的 5,190，特價 4,667 則較低
    const all = await list({ sort: 'price_asc' })
    expect(ids(all).indexOf(16)).toBeLessThan(ids(all).indexOf(4))
    const prices = all.body.products.map(finalPrice)
    expect(prices).toEqual([...prices].sort((a, b) => a - b))
  })
})

describe('特價（DPS-F-002）', () => {
  it.each([
    [12, 29990, 26391],
    [14, 22990, 20231],
    [16, 5490, 4667], // 4666.5 四捨五入
    [18, 1690, 1437], // 1436.5 四捨五入
    [13, 15490, null],
  ])('商品 %i：%i → %s', async (id, price, salePrice) => {
    const { body } = await detail(id)
    expect(body).toMatchObject({ price, sale_price: salePrice })
  })

  it('買一送一沒有特價，另外回傳活動說明', async () => {
    const { body } = await detail(29)
    expect(body.sale_price).toBeNull()
    expect(body.promotion).toMatchObject({ code: 'SPCFANBOGO', method: 'bogo', description: 'ARGB 風扇買一送一' })
  })

  it.each([
    ['今天開始', 0, 5, 26391],
    ['今天結束', -5, 0, 26391],
    ['昨天已結束', -5, -1, null],
    ['明天才開始', 1, 5, null],
  ])('活動%s', async (_, start, end, salePrice) => {
    const { rows: [original] } = await pool.query(
      "SELECT start_date::text, end_date::text FROM discount WHERE code = 'SPCGPU88'",
    )
    const update = "UPDATE discount SET start_date = $1, end_date = $2 WHERE code = 'SPCGPU88'"
    await withChange(
      [`UPDATE discount SET start_date = CURRENT_DATE + $1::int, end_date = CURRENT_DATE + $2::int WHERE code = 'SPCGPU88'`, [start, end]],
      [update, [original.start_date, original.end_date]],
      async () => {
        const { body } = await detail(12)
        expect(body.sale_price).toBe(salePrice)
        expect(body.promotion === null).toBe(salePrice === null)
      },
    )
  })
})

describe('不合法的參數', () => {
  it.each([
    ['sort=random'],
    ['sort=constructor'],
    ['sort=newest&sort=price_asc'],
    ['min_price=abc'],
    ['min_price=-1'],
    ['max_price=1e5'],
    ['min_price=500&max_price=100'],
    ['in_stock=yes'],
    ['keyword=a&keyword=b'],
    ['keyword=%00'],
    ['brand=ASUS&brand=%00'],
  ])('%s 回 400', async (query) => {
    const res = await request(app).get(`/api/products?${query}`)
    expect(res.status).toBe(400)
    expect(res.body.message).toBeTruthy()
  })

  it('空字串視為沒有篩選', async () => {
    const res = await request(app).get('/api/products?keyword=&category=&brand=&min_price=&max_price=&in_stock=&sort=')
    expect(res.status).toBe(200)
    expect(res.body.products).toHaveLength(37)
  })

  const injection = "'; DROP TABLE product; --"
  it.each(['keyword', 'category', 'brand'])('%s 的 SQL injection 字串只被當成一般文字（WMBS-N-504）', async (name) => {
    for (const value of [injection, "' OR '1'='1"]) {
      const res = await list({ [name]: value })
      expect(res.status).toBe(200)
      expect(res.body.products).toEqual([])
    }
    expect((await list()).body.products).toHaveLength(37)
  })

  it.each(['sort', 'min_price', 'in_stock'])('%s 的 SQL injection 字串回 400', async (name) => {
    expect((await list({ [name]: injection })).status).toBe(400)
  })
})

describe('GET /api/products/:id', () => {
  it('回傳描述、規格（依 field_id 排序、附單位）與各倉可售數量', async () => {
    const res = await detail(12)
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      productid: 12,
      description: '軍規用料，三風扇散熱。',
      available_qty: 15,
      max_qty: 15,
      avg_rating: null,
      review_count: 0,
      reviews: [],
    })
    expect(res.body.specs).toEqual([
      { field_id: 13, name: '晶片', value: 'GeForce RTX 5070 Ti', unit: null },
      { field_id: 14, name: '顯存容量', value: '16', unit: 'GB' },
      { field_id: 15, name: '建議電源', value: '750', unit: 'W' },
    ])
    expect(res.body.warehouses).toEqual([
      { storeid: 1, name: '台北物流中心', available_qty: 4 },
      { storeid: 2, name: '台中物流中心', available_qty: 5 },
      { storeid: 3, name: '高雄物流中心', available_qty: 6 },
    ])
  })

  it('預扣數量不可售，停用的倉庫不計入', async () => {
    await withChange(
      ['UPDATE inventory SET reserved_qty = 3 WHERE productid = 12 AND storeid = 1'],
      ['UPDATE inventory SET reserved_qty = 0 WHERE productid = 12 AND storeid = 1'],
      () => withChange(
        ["UPDATE warehouse SET status = 'disabled' WHERE storeid = 3"],
        ["UPDATE warehouse SET status = 'active' WHERE storeid = 3"],
        async () => {
          const { body } = await detail(12)
          expect(body.available_qty).toBe(6)
          expect(body.warehouses.map((w) => [w.storeid, w.available_qty])).toEqual([[1, 1], [2, 5]])
        },
      ),
    )
  })

  it('回傳平均評分與評價列表（新的在前），不含會員與訂單資料', async () => {
    const orderIds = []
    try {
      for (const [rating, comment, daysAgo] of [[5, '很涼', 2], [4, '有點大張', 1]]) {
        const { rows: [{ orderid }] } = await pool.query(
          `INSERT INTO orders (customer_id, recipient, recv_phone, ship_address, ship_method, payment_method, subtotal, total, status)
           VALUES (6, '林小美', '0912', '台北', 'home_delivery', 'atm', 100, 100, 'closed') RETURNING orderid`,
        )
        orderIds.push(orderid)
        await pool.query(
          `INSERT INTO order_item (orderid, line_no, productid, reserved_storeid, product_name, unit_price, quantity, item_subtotal)
           VALUES ($1, 1, 12, 1, '顯示卡', 100, 1, 100)`,
          [orderid],
        )
        await pool.query(
          "INSERT INTO review (orderid, productid, rating, comment, created_at) VALUES ($1, 12, $2, $3, now() - $4 * interval '1 day')",
          [orderid, rating, comment, daysAgo],
        )
      }
      const { body } = await detail(12)
      expect(body.avg_rating).toBe(4.5)
      expect(body.review_count).toBe(2)
      expect(body.reviews.map((r) => [r.rating, r.comment])).toEqual([[4, '有點大張'], [5, '很涼']])
      expect(Object.keys(body.reviews[0]).sort()).toEqual(['comment', 'created_at', 'rating', 'review_id'])
    } finally {
      await pool.query('DELETE FROM review WHERE orderid = ANY ($1)', [orderIds])
      await pool.query('DELETE FROM order_item WHERE orderid = ANY ($1)', [orderIds])
      await pool.query('DELETE FROM orders WHERE orderid = ANY ($1)', [orderIds])
    }
  })

  it.each(['9999', '0', '2147483647'])('不存在的編號 %s 回 404', async (id) => {
    const res = await detail(id)
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ message: '找不到商品' })
  })

  it('已下架的商品回 404', async () => {
    await withChange(
      ["UPDATE product SET status = 'off_shelf' WHERE productid = 12"],
      ["UPDATE product SET status = 'on_shelf' WHERE productid = 12"],
      async () => expect((await detail(12)).status).toBe(404),
    )
  })

  it.each(['abc', '-1', '1.5', '12abc', '2147483648', '99999999999999999999', "1' OR '1'='1", '%00'])(
    '不合法的編號 %s 回 400',
    async (id) => {
      const res = await detail(id === '%00' ? id : encodeURIComponent(id))
      expect(res.status).toBe(400)
    },
  )
})
