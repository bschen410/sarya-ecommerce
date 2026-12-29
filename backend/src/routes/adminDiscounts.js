import { randomBytes } from 'node:crypto'
import { Router } from 'express'
import { pool, withTransaction } from '../db.js'
import { HttpError } from '../errors.js'
import { requireRole } from '../middleware/auth.js'
import { MAX_INT } from '../products.js'

export const adminDiscountsRouter = Router()

// 後台折扣活動管理限銷售人員與系統管理員（DPS-F-001~003、WMBS-F-014、WMBS-N-503）
adminDiscountsRouter.use(requireRole('sales'))

const VALID_TYPES = ['shipping', 'seasonal', 'special']
const VALID_STATES = ['active', 'upcoming', 'expired']
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const CODE_RE = /^[A-Z0-9_-]{3,32}$/
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // 排除易混淆的 0/O/1/I
const TYPE_PREFIX = { shipping: 'SHIP', seasonal: 'SEAS', special: 'SPEC' }
const MAX_AMOUNT = 99999999.99

function generateCode(type) {
  const bytes = randomBytes(6)
  let suffix = ''
  for (let i = 0; i < 6; i++) {
    suffix += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length]
  }
  return `${TYPE_PREFIX[type]}${suffix}`
}

function optionalQuery(query, name) {
  const value = query[name]
  if (value === undefined) return null
  if (typeof value !== 'string' || value.includes('\0')) throw new HttpError(400, `${name} 格式錯誤`)
  return value.trim() || null
}

function parseDate(value, label) {
  if (typeof value !== 'string' || !DATE_RE.test(value.trim())) {
    throw new HttpError(400, `${label}格式必須為 YYYY-MM-DD`)
  }
  const s = value.trim()
  const [y, m, d] = s.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() + 1 !== m || dt.getUTCDate() !== d) {
    throw new HttpError(400, `${label}不是合法日期`)
  }
  return s
}

function parseOptionalAmount(value, label, required = false) {
  if (value === undefined || value === null || value === '') {
    if (required) throw new HttpError(400, `請輸入${label}`)
    return null
  }
  const num = typeof value === 'number' ? value : Number(String(value).trim())
  if (!Number.isFinite(num) || num < 0 || num > MAX_AMOUNT) {
    throw new HttpError(400, `${label}必須是 0 以上的數字`)
  }
  return Math.round(num * 100) / 100
}

function parseRate(value) {
  if (value === undefined || value === null || value === '') {
    throw new HttpError(400, '請輸入折扣率')
  }
  const num = typeof value === 'number' ? value : Number(String(value).trim())
  if (!Number.isFinite(num) || num <= 0 || num >= 1) {
    throw new HttpError(400, '折扣率必須介於 0 與 1 之間（例如 0.88 代表 88 折）')
  }
  return Math.round(num * 100) / 100
}

function parseProductIds(value) {
  if (!Array.isArray(value) || !value.length) {
    throw new HttpError(400, '特價活動至少需選擇一項適用商品')
  }
  const ids = value.map((v) => {
    const n = typeof v === 'number' ? v : Number(v)
    if (!Number.isInteger(n) || n < 1 || n > MAX_INT) {
      throw new HttpError(400, '適用商品編號格式錯誤')
    }
    return n
  })
  return [...new Set(ids)]
}

function parsePayload(body = {}, { allowCode = false } = {}) {
  const type = body.type
  if (typeof type !== 'string' || !VALID_TYPES.includes(type)) {
    throw new HttpError(400, '活動類型必須是 shipping、seasonal 或 special')
  }

  let code = null
  if (allowCode && body.code !== undefined && body.code !== null && String(body.code).trim() !== '') {
    const normalized = String(body.code).trim().toUpperCase()
    if (!CODE_RE.test(normalized)) {
      throw new HttpError(400, '折扣碼須為 3–32 碼英數字、底線或連字號')
    }
    code = normalized
  }

  const rawDesc = typeof body.description === 'string' ? body.description.trim() : ''
  if (!rawDesc || rawDesc.includes('\0')) throw new HttpError(400, '請輸入活動說明')
  if (rawDesc.length > 255) throw new HttpError(400, '活動說明不可超過 255 字元')

  const start_date = parseDate(body.start_date, '開始日期')
  const end_date = parseDate(body.end_date, '結束日期')
  if (end_date < start_date) {
    throw new HttpError(400, '結束日期不可早於開始日期') // BR-008
  }

  let method
  let rate = null
  let threshold = null
  let productids = []

  if (type === 'shipping') {
    method = 'free_shipping'
    threshold = parseOptionalAmount(body.threshold, '免運門檻金額', true)
  } else if (type === 'seasonal') {
    method = 'rate'
    rate = parseRate(body.rate)
    threshold = parseOptionalAmount(body.threshold, '滿額門檻金額', false)
  } else {
    // special
    method = body.method
    if (!['rate', 'bogo'].includes(method)) {
      throw new HttpError(400, '特價活動優惠方式必須是 rate 或 bogo')
    }
    if (method === 'rate') rate = parseRate(body.rate)
    productids = parseProductIds(body.productids)
  }

  return { code, type, description: rawDesc, start_date, end_date, threshold, method, rate, productids }
}

const DISCOUNT_SELECT = `
  SELECT d.code, d.type, d.description,
         d.start_date::text AS start_date,
         d.end_date::text AS end_date,
         d.threshold, d.method, d.rate,
         CASE
           WHEN CURRENT_DATE < d.start_date THEN 'upcoming'
           WHEN CURRENT_DATE > d.end_date THEN 'expired'
           ELSE 'active'
         END AS state
    FROM discount d`

function formatDiscount(row, products = []) {
  return {
    ...row,
    threshold: row.threshold === null ? null : Number(row.threshold),
    rate: row.rate === null ? null : Number(row.rate),
    products,
  }
}

async function fetchProductsByCodes(client, codes) {
  if (!codes.length) return new Map()
  const { rows } = await client.query(
    `SELECT dp.code, p.productid, p.name, p.brand, p.price
       FROM discount_product dp
       JOIN product p ON p.productid = dp.productid
      WHERE dp.code = ANY ($1::text[])
      ORDER BY p.productid`,
    [codes],
  )
  const map = new Map()
  for (const r of rows) {
    const list = map.get(r.code) ?? []
    list.push({ productid: r.productid, name: r.name, brand: r.brand, price: Number(r.price) })
    map.set(r.code, list)
  }
  return map
}

async function getAdminDiscount(code) {
  const { rows } = await pool.query(`${DISCOUNT_SELECT} WHERE d.code = $1`, [code])
  if (!rows.length) throw new HttpError(404, '找不到折扣活動')
  const map = await fetchProductsByCodes(pool, [code])
  return formatDiscount(rows[0], map.get(code) ?? [])
}

async function ensureProductsExist(client, productids) {
  if (!productids.length) return
  const { rows } = await client.query(
    'SELECT productid FROM product WHERE productid = ANY ($1::int[])',
    [productids],
  )
  if (rows.length !== productids.length) {
    throw new HttpError(400, '包含不存在的商品編號')
  }
}

// GET /api/admin/discounts：列出所有折扣活動
adminDiscountsRouter.get('/', async (req, res) => {
  const type = optionalQuery(req.query, 'type')
  if (type !== null && !VALID_TYPES.includes(type)) {
    throw new HttpError(400, 'type 格式錯誤')
  }
  const state = optionalQuery(req.query, 'state')
  if (state !== null && !VALID_STATES.includes(state)) {
    throw new HttpError(400, 'state 格式錯誤')
  }
  const keyword = optionalQuery(req.query, 'keyword')
  const pattern = keyword ? `%${keyword.replace(/[\\%_]/g, '\\$&')}%` : null

  const { rows } = await pool.query(
    `SELECT * FROM (${DISCOUNT_SELECT}) q
      WHERE ($1::text IS NULL OR q.type = $1)
        AND ($2::text IS NULL OR q.state = $2)
        AND ($3::text IS NULL OR concat_ws(' ', q.code, q.description) ILIKE $3)
      ORDER BY
        CASE q.state WHEN 'active' THEN 0 WHEN 'upcoming' THEN 1 ELSE 2 END,
        q.start_date DESC,
        q.code`,
    [type, state, pattern],
  )

  const prodMap = await fetchProductsByCodes(pool, rows.map((r) => r.code))
  res.json({
    discounts: rows.map((row) => formatDiscount(row, prodMap.get(row.code) ?? [])),
  })
})

// GET /api/admin/discounts/:code：單筆折扣活動
adminDiscountsRouter.get('/:code', async (req, res) => {
  res.json(await getAdminDiscount(req.params.code))
})

// POST /api/admin/discounts：新增折扣活動（未提供折扣碼時系統自動產生唯一碼，DPS-F-001~003）
adminDiscountsRouter.post('/', async (req, res) => {
  const data = parsePayload(req.body, { allowCode: true })

  const createdCode = await withTransaction(async (client) => {
    await ensureProductsExist(client, data.productids)

    let code = data.code
    if (code) {
      try {
        await client.query(
          `INSERT INTO discount (code, type, description, start_date, end_date, threshold, method, rate)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [code, data.type, data.description, data.start_date, data.end_date, data.threshold, data.method, data.rate],
        )
      } catch (err) {
        if (err.code === '23505') throw new HttpError(409, '折扣碼已存在')
        throw err
      }
    } else {
      let inserted = false
      for (let attempt = 0; attempt < 5; attempt++) {
        code = generateCode(data.type)
        const { rowCount } = await client.query(
          `INSERT INTO discount (code, type, description, start_date, end_date, threshold, method, rate)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (code) DO NOTHING`,
          [code, data.type, data.description, data.start_date, data.end_date, data.threshold, data.method, data.rate],
        )
        if (rowCount) {
          inserted = true
          break
        }
      }
      if (!inserted) throw new HttpError(500, '無法產生唯一折扣碼，請稍後再試')
    }

    // 寫入適用商品；若與其他特價活動期間重疊，由 BR-007 trigger 拋出 P0001 -> 409
    for (const productid of data.productids) {
      await client.query(
        'INSERT INTO discount_product (code, productid) VALUES ($1, $2)',
        [code, productid],
      )
    }

    return code
  })

  res.status(201).json(await getAdminDiscount(createdCode))
})

// PUT /api/admin/discounts/:code：更新折扣活動
adminDiscountsRouter.put('/:code', async (req, res) => {
  const code = req.params.code
  const data = parsePayload(req.body, { allowCode: false })

  await withTransaction(async (client) => {
    const existing = await client.query('SELECT code FROM discount WHERE code = $1 FOR UPDATE', [code])
    if (!existing.rows.length) throw new HttpError(404, '找不到折扣活動')

    await ensureProductsExist(client, data.productids)

    // 先移除舊關聯商品，更新主檔日期與類型後再寫入新商品，由 BR-007 trigger 驗證重疊
    await client.query('DELETE FROM discount_product WHERE code = $1', [code])
    await client.query(
      `UPDATE discount
          SET type = $1, description = $2, start_date = $3, end_date = $4,
              threshold = $5, method = $6, rate = $7
        WHERE code = $8`,
      [data.type, data.description, data.start_date, data.end_date, data.threshold, data.method, data.rate, code],
    )
    for (const productid of data.productids) {
      await client.query(
        'INSERT INTO discount_product (code, productid) VALUES ($1, $2)',
        [code, productid],
      )
    }
  })

  res.json(await getAdminDiscount(code))
})

// DELETE /api/admin/discounts/:code：刪除折扣活動（已被訂單使用者不可刪除）
adminDiscountsRouter.delete('/:code', async (req, res) => {
  const code = req.params.code

  await withTransaction(async (client) => {
    const existing = await client.query('SELECT code FROM discount WHERE code = $1 FOR UPDATE', [code])
    if (!existing.rows.length) throw new HttpError(404, '找不到折扣活動')

    const { rows } = await client.query(
      `SELECT (
         EXISTS (SELECT 1 FROM order_discount WHERE code = $1) OR
         EXISTS (SELECT 1 FROM order_item WHERE discount_code = $1)
       ) AS used`,
      [code],
    )
    if (rows[0].used) {
      throw new HttpError(409, '此折扣活動已有訂單使用紀錄，無法刪除')
    }

    await client.query('DELETE FROM discount WHERE code = $1', [code])
  })

  res.json({ message: '折扣活動已刪除', code })
})
