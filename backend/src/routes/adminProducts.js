import { Router } from 'express'
import { pool, withTransaction } from '../db.js'
import { HttpError } from '../errors.js'
import { requireRole } from '../middleware/auth.js'
import { MAX_INT, parseId, PRODUCT_COLUMNS, PRODUCT_FROM, toProduct } from '../products.js'

export const adminProductsRouter = Router()

// 後台商品管理限銷售人員與系統管理員（PCS-F-001、PCS-F-002、PCS-F-005、WMBS-N-503）
adminProductsRouter.use(requireRole('sales'))

const VALID_STATUSES = ['on_shelf', 'off_shelf']
const MAX_PRICE = 99999999.99

const ADMIN_PRODUCT_COLUMNS = `
  ${PRODUCT_COLUMNS},
  p.description, p.status, p.created_at,
  s.on_hand_qty, s.reserved_qty`

const CATEGORY_TREE = `
  WITH RECURSIVE category_tree AS (
    SELECT code FROM category WHERE code = $2::text
    UNION
    SELECT c.code FROM category c JOIN category_tree t ON c.parent_code = t.code
  )`

function toAdminProduct(row) {
  return toProduct(row)
}

function optionalQuery(query, name) {
  const value = query[name]
  if (value === undefined) return null
  if (typeof value !== 'string' || value.includes('\0')) throw new HttpError(400, `${name} 格式錯誤`)
  return value.trim() || null
}

function parseOptionalText(value, label, maxLen) {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string' || value.includes('\0')) throw new HttpError(400, `${label}格式錯誤`)
  const trimmed = value.trim()
  if (!trimmed) return null
  if (maxLen && trimmed.length > maxLen) throw new HttpError(400, `${label}不可超過 ${maxLen} 字元`)
  return trimmed
}

function parseRequiredText(value, label, maxLen) {
  const parsed = parseOptionalText(value, label, maxLen)
  if (!parsed) throw new HttpError(400, `請輸入${label}`)
  return parsed
}

function parseImageUrl(value) {
  const url = parseOptionalText(value, '圖片網址', 500)
  if (!url) return null
  if (!/^(https?:\/\/|\/)/i.test(url)) {
    throw new HttpError(400, '圖片網址必須以 http://、https:// 或 / 開頭')
  }
  return url
}

function parsePrice(value) {
  if (value === undefined || value === null || value === '') throw new HttpError(400, '請輸入售價')
  const num = typeof value === 'number' ? value : Number(String(value).trim())
  if (!Number.isFinite(num) || num < 0 || num > MAX_PRICE) {
    throw new HttpError(400, '售價必須是 0 以上的合法數字')
  }
  return Math.round(num * 100) / 100
}

function parseWarranty(value) {
  if (value === undefined || value === null || value === '') return 0
  const num = typeof value === 'number' ? value : Number(String(value).trim())
  if (!Number.isInteger(num) || num < 0 || num > MAX_INT) {
    throw new HttpError(400, '保固月數必須是 0 以上的整數')
  }
  return num
}

function parseBoolean(value, label, fallback = false) {
  if (value === undefined) return fallback
  if (typeof value !== 'boolean') throw new HttpError(400, `${label}格式錯誤`)
  return value
}

function parseStatus(value, fallback = 'on_shelf') {
  if ((value === undefined || value === null || value === '') && fallback !== null) return fallback
  if (typeof value !== 'string' || !VALID_STATUSES.includes(value)) {
    throw new HttpError(400, '上架狀態必須是 on_shelf 或 off_shelf')
  }
  return value
}

async function ensureRefsExist(client, { brand, category }) {
  const [brandRes, catRes] = await Promise.all([
    brand !== undefined ? client.query('SELECT 1 FROM brand WHERE name = $1', [brand]) : null,
    category !== undefined ? client.query('SELECT 1 FROM category WHERE code = $1', [category]) : null,
  ])
  if (brandRes && !brandRes.rows.length) throw new HttpError(400, '找不到指定品牌')
  if (catRes && !catRes.rows.length) throw new HttpError(400, '找不到指定分類')
}

async function findAdminProduct(client, id, { includeSpecs = false } = {}) {
  const { rows } = await client.query(
    `SELECT ${ADMIN_PRODUCT_COLUMNS} ${PRODUCT_FROM} WHERE p.productid = $1`,
    [id],
  )
  if (!rows.length) return null
  const product = toAdminProduct(rows[0])
  if (!includeSpecs) return product
  const specs = await client.query(
    `SELECT f.field_id, f.name, ps.value, f.unit
       FROM product_spec ps
       JOIN spec_field f ON f.field_id = ps.field_id
      WHERE ps.productid = $1
      ORDER BY f.field_id`,
    [id],
  )
  return { ...product, specs: specs.rows }
}

function parseSpecs(raw) {
  if (raw === undefined) return undefined
  if (!Array.isArray(raw)) throw new HttpError(400, 'specs 必須是陣列')
  const seen = new Set()
  const list = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') throw new HttpError(400, '規格項目格式錯誤')
    const fieldId = parseId(String(item.field_id ?? ''), '規格欄位編號')
    if (seen.has(fieldId)) throw new HttpError(400, '規格欄位不可重複')
    seen.add(fieldId)
    const value = parseOptionalText(item.value, '規格值', 200)
    if (value !== null) list.push({ field_id: fieldId, value })
  }
  return list
}

async function saveProductSpecs(client, productid, specs) {
  if (specs === undefined) return
  if (specs.length) {
    const fieldIds = specs.map((s) => s.field_id)
    const { rows } = await client.query('SELECT field_id FROM spec_field WHERE field_id = ANY ($1::int[])', [fieldIds])
    if (rows.length !== fieldIds.length) throw new HttpError(400, '找不到指定規格欄位')
  }
  await client.query('DELETE FROM product_spec WHERE productid = $1', [productid])
  for (const spec of specs) {
    await client.query(
      'INSERT INTO product_spec (productid, field_id, value) VALUES ($1, $2, $3)',
      [productid, spec.field_id, spec.value],
    )
  }
}

function parseFullPayload(body = {}) {
  return {
    model: parseOptionalText(body.model, '商品型號', 100),
    name: parseRequiredText(body.name, '商品名稱', 200),
    description: parseOptionalText(body.description, '商品描述', 5000),
    image: parseImageUrl(body.image),
    brand: parseRequiredText(body.brand, '品牌', 100),
    category: parseRequiredText(body.category, '分類', 50),
    price: parsePrice(body.price),
    warranty_months: parseWarranty(body.warranty_months),
    sn_required: parseBoolean(body.sn_required, '序號追蹤', false),
    status: parseStatus(body.status, 'on_shelf'),
  }
}

// GET /api/admin/products：後台商品列表（含上下架商品）
adminProductsRouter.get('/', async (req, res) => {
  const keyword = optionalQuery(req.query, 'keyword')
  const terms = keyword
    ?.split(/\s+/)
    .map((term) => `%${term.replace(/[\\%_]/g, '\\$&')}%`)
  const category = optionalQuery(req.query, 'category')
  const brand = optionalQuery(req.query, 'brand')
  const status = optionalQuery(req.query, 'status')
  if (status !== null && !VALID_STATUSES.includes(status)) {
    throw new HttpError(400, 'status 必須是 on_shelf 或 off_shelf')
  }

  const [products, brands] = await Promise.all([
    pool.query(
      `${CATEGORY_TREE}
       SELECT ${ADMIN_PRODUCT_COLUMNS} ${PRODUCT_FROM}
        WHERE ($1::text[] IS NULL OR concat_ws(' ', p.name, p.brand, p.model) ILIKE ALL ($1::text[]))
          AND ($2::text IS NULL OR p.category IN (SELECT code FROM category_tree))
          AND ($3::text IS NULL OR p.brand = $3)
          AND ($4::text IS NULL OR p.status = $4)
        ORDER BY p.created_at DESC, p.productid DESC`,
      [terms ?? null, category, brand, status],
    ),
    pool.query('SELECT name FROM brand ORDER BY name'),
  ])

  res.json({
    products: products.rows.map(toAdminProduct),
    brands: brands.rows.map((r) => r.name),
  })
})

// GET /api/admin/products/:id：單一商品（含下架商品與規格）
adminProductsRouter.get('/:id', async (req, res) => {
  const id = parseId(req.params.id, '商品編號')
  const product = await findAdminProduct(pool, id, { includeSpecs: true })
  if (!product) throw new HttpError(404, '找不到商品')
  res.json(product)
})

// POST /api/admin/products：新增商品（PCS-F-001）
adminProductsRouter.post('/', async (req, res) => {
  const data = parseFullPayload(req.body)
  const specs = parseSpecs(req.body?.specs)
  await ensureRefsExist(pool, { brand: data.brand, category: data.category })

  try {
    const created = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `INSERT INTO product (model, name, description, image, brand, category, price, warranty_months, sn_required, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING productid`,
        [
          data.model,
          data.name,
          data.description,
          data.image,
          data.brand,
          data.category,
          data.price,
          data.warranty_months,
          data.sn_required,
          data.status,
        ],
      )
      await saveProductSpecs(client, rows[0].productid, specs)
      return findAdminProduct(client, rows[0].productid, { includeSpecs: true })
    })
    res.status(201).json(created)
  } catch (err) {
    if (err.code === '23505') throw new HttpError(409, '商品型號已存在')
    throw err
  }
})

// PUT /api/admin/products/:id：完整更新商品（PCS-F-002）
adminProductsRouter.put('/:id', async (req, res) => {
  const id = parseId(req.params.id, '商品編號')
  const data = parseFullPayload(req.body)
  const specs = parseSpecs(req.body?.specs)
  await ensureRefsExist(pool, { brand: data.brand, category: data.category })

  try {
    const updated = await withTransaction(async (client) => {
      const { rowCount } = await client.query(
        `UPDATE product
            SET model = $1, name = $2, description = $3, image = $4,
                brand = $5, category = $6, price = $7, warranty_months = $8,
                sn_required = $9, status = $10
          WHERE productid = $11`,
        [
          data.model,
          data.name,
          data.description,
          data.image,
          data.brand,
          data.category,
          data.price,
          data.warranty_months,
          data.sn_required,
          data.status,
          id,
        ],
      )
      if (!rowCount) throw new HttpError(404, '找不到商品')
      await saveProductSpecs(client, id, specs)
      return findAdminProduct(client, id, { includeSpecs: true })
    })
    res.json(updated)
  } catch (err) {
    if (err.code === '23505') throw new HttpError(409, '商品型號已存在')
    throw err
  }
})

// PATCH /api/admin/products/:id：局部更新商品（例如快速切換上下架狀態或更新規格）
adminProductsRouter.patch('/:id', async (req, res) => {
  const id = parseId(req.params.id, '商品編號')
  const body = req.body ?? {}

  const updates = []
  const values = []
  const add = (col, val) => {
    values.push(val)
    updates.push(`${col} = $${values.length}`)
  }

  let checkBrand
  let checkCategory
  if ('model' in body) add('model', parseOptionalText(body.model, '商品型號', 100))
  if ('name' in body) add('name', parseRequiredText(body.name, '商品名稱', 200))
  if ('description' in body) add('description', parseOptionalText(body.description, '商品描述', 5000))
  if ('image' in body) add('image', parseImageUrl(body.image))
  if ('brand' in body) {
    checkBrand = parseRequiredText(body.brand, '品牌', 100)
    add('brand', checkBrand)
  }
  if ('category' in body) {
    checkCategory = parseRequiredText(body.category, '分類', 50)
    add('category', checkCategory)
  }
  if ('price' in body) add('price', parsePrice(body.price))
  if ('warranty_months' in body) add('warranty_months', parseWarranty(body.warranty_months))
  if ('sn_required' in body) add('sn_required', parseBoolean(body.sn_required, '序號追蹤'))
  if ('status' in body) add('status', parseStatus(body.status, null))

  const specs = 'specs' in body ? parseSpecs(body.specs) : undefined

  if (!updates.length && specs === undefined) throw new HttpError(400, '請提供要更新的欄位')
  await ensureRefsExist(pool, { brand: checkBrand, category: checkCategory })

  try {
    const updated = await withTransaction(async (client) => {
      if (updates.length) {
        values.push(id)
        const { rowCount } = await client.query(
          `UPDATE product SET ${updates.join(', ')} WHERE productid = $${values.length}`,
          values,
        )
        if (!rowCount) throw new HttpError(404, '找不到商品')
      } else {
        const exists = await client.query('SELECT 1 FROM product WHERE productid = $1', [id])
        if (!exists.rows.length) throw new HttpError(404, '找不到商品')
      }
      await saveProductSpecs(client, id, specs)
      return findAdminProduct(client, id, { includeSpecs: true })
    })
    res.json(updated)
  } catch (err) {
    if (err.code === '23505') throw new HttpError(409, '商品型號已存在')
    throw err
  }
})

// DELETE /api/admin/products/:id：無交易或庫存紀錄時實體刪除，否則改為下架（PCS-F-005、BR-020）
adminProductsRouter.delete('/:id', async (req, res) => {
  const id = parseId(req.params.id, '商品編號')

  const result = await withTransaction(async (client) => {
    const existing = await client.query(
      'SELECT productid FROM product WHERE productid = $1 FOR UPDATE',
      [id],
    )
    if (!existing.rows.length) throw new HttpError(404, '找不到商品')

    const { rows } = await client.query(
      `SELECT (
         EXISTS (SELECT 1 FROM order_item       WHERE productid = $1) OR
         EXISTS (SELECT 1 FROM inventory        WHERE productid = $1) OR
         EXISTS (SELECT 1 FROM wh_log           WHERE productid = $1) OR
         EXISTS (SELECT 1 FROM serial_number    WHERE productid = $1) OR
         EXISTS (SELECT 1 FROM stocktake_item   WHERE productid = $1) OR
         EXISTS (SELECT 1 FROM review           WHERE productid = $1) OR
         EXISTS (SELECT 1 FROM discount_product WHERE productid = $1) OR
         EXISTS (SELECT 1 FROM cart_item        WHERE productid = $1)
       ) AS has_records`,
      [id],
    )

    if (rows[0].has_records) {
      await client.query("UPDATE product SET status = 'off_shelf' WHERE productid = $1", [id])
      const product = await findAdminProduct(client, id)
      return {
        action: 'off_shelf',
        message: '此商品已有訂單或庫存等關聯紀錄，已改為下架',
        product,
      }
    }

    await client.query('DELETE FROM product WHERE productid = $1', [id])
    return {
      action: 'deleted',
      message: '商品已刪除',
      productid: id,
    }
  })

  res.json(result)
})
