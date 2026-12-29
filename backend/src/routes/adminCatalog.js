import { Router } from 'express'
import { pool, withTransaction } from '../db.js'
import { HttpError } from '../errors.js'
import { requireRole } from '../middleware/auth.js'
import { MAX_INT, parseId } from '../products.js'

export const adminCatalogRouter = Router()

// 分類、品牌與規格欄位維護限銷售人員與系統管理員（PCS-F-003、PCS-F-006、WMBS-N-503）
adminCatalogRouter.use(requireRole('sales'))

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

function parseCategoryCode(value) {
  const code = parseRequiredText(value, '分類代碼', 50)
  if (/[\s/]/.test(code)) throw new HttpError(400, '分類代碼不可包含空白或斜線')
  return code
}

function parseSortOrder(value, fallback = 0) {
  if (value === undefined || value === null || value === '') return fallback
  const num = typeof value === 'number' ? value : Number(String(value).trim())
  if (!Number.isInteger(num) || num < -MAX_INT || num > MAX_INT) {
    throw new HttpError(400, '排序值必須是合法整數')
  }
  return num
}

// =====================================================================
// 分類維護（PCS-F-003）
// =====================================================================

const CATEGORY_SELECT = `
  SELECT c.code,
         c.name,
         c.parent_code,
         c.sort_order,
         COALESCE(p.cnt, 0)::int  AS product_count,
         COALESCE(ch.cnt, 0)::int AS child_count,
         COALESCE(sf.cnt, 0)::int AS spec_field_count
    FROM category c
    LEFT JOIN (
      SELECT category, COUNT(*)::int AS cnt FROM product GROUP BY category
    ) p ON p.category = c.code
    LEFT JOIN (
      SELECT parent_code, COUNT(*)::int AS cnt FROM category WHERE parent_code IS NOT NULL GROUP BY parent_code
    ) ch ON ch.parent_code = c.code
    LEFT JOIN (
      SELECT category, COUNT(*)::int AS cnt FROM spec_field GROUP BY category
    ) sf ON sf.category = c.code`

async function findCategory(client, code) {
  const { rows } = await client.query(`${CATEGORY_SELECT} WHERE c.code = $1`, [code])
  return rows[0] ?? null
}

// GET /api/admin/catalog/categories
adminCatalogRouter.get('/categories', async (req, res) => {
  const { rows } = await pool.query(
    `${CATEGORY_SELECT} ORDER BY c.parent_code NULLS FIRST, c.sort_order, c.code`,
  )
  res.json({ categories: rows })
})

// POST /api/admin/catalog/categories
adminCatalogRouter.post('/categories', async (req, res) => {
  const body = req.body ?? {}
  const code = parseCategoryCode(body.code)
  const name = parseRequiredText(body.name, '分類名稱', 100)
  const parentCode = parseOptionalText(body.parent_code, '上層分類', 50)
  const sortOrder = parseSortOrder(body.sort_order, 0)

  if (parentCode === code) throw new HttpError(400, '上層分類不可為自己')
  if (parentCode) {
    const parent = await pool.query('SELECT 1 FROM category WHERE code = $1', [parentCode])
    if (!parent.rows.length) throw new HttpError(400, '找不到上層分類')
  }

  try {
    await pool.query(
      `INSERT INTO category (code, name, parent_code, sort_order)
       VALUES ($1, $2, $3, $4)`,
      [code, name, parentCode, sortOrder],
    )
    res.status(201).json(await findCategory(pool, code))
  } catch (err) {
    if (err.code === '23505') throw new HttpError(409, '分類代碼已存在')
    throw err
  }
})

// PATCH /api/admin/catalog/categories/:code
adminCatalogRouter.patch('/categories/:code', async (req, res) => {
  const code = parseCategoryCode(req.params.code)
  const body = req.body ?? {}

  const updates = []
  const values = []
  const add = (col, val) => {
    values.push(val)
    updates.push(`${col} = $${values.length}`)
  }

  let nextParent
  let hasParent = false
  if ('name' in body) add('name', parseRequiredText(body.name, '分類名稱', 100))
  if ('parent_code' in body) {
    hasParent = true
    nextParent = parseOptionalText(body.parent_code, '上層分類', 50)
    add('parent_code', nextParent)
  }
  if ('sort_order' in body) add('sort_order', parseSortOrder(body.sort_order))

  if (!updates.length) throw new HttpError(400, '請提供要更新的欄位')

  const updated = await withTransaction(async (client) => {
    const existing = await client.query('SELECT code FROM category WHERE code = $1 FOR UPDATE', [code])
    if (!existing.rows.length) throw new HttpError(404, '找不到分類')

    if (hasParent && nextParent !== null) {
      if (nextParent === code) throw new HttpError(400, '上層分類不可為自己')
      const parent = await client.query('SELECT 1 FROM category WHERE code = $1', [nextParent])
      if (!parent.rows.length) throw new HttpError(400, '找不到上層分類')

      // 禁止將上層分類設為自己的任何子孫分類（防循環）
      const cycle = await client.query(
        `WITH RECURSIVE descendants AS (
           SELECT code FROM category WHERE parent_code = $1
           UNION
           SELECT c.code FROM category c JOIN descendants d ON c.parent_code = d.code
         )
         SELECT 1 FROM descendants WHERE code = $2`,
        [code, nextParent],
      )
      if (cycle.rows.length) throw new HttpError(400, '不可將上層分類設為自己的子孫分類')
    }

    values.push(code)
    await client.query(`UPDATE category SET ${updates.join(', ')} WHERE code = $${values.length}`, values)
    return findCategory(client, code)
  })

  res.json(updated)
})

// DELETE /api/admin/catalog/categories/:code
adminCatalogRouter.delete('/categories/:code', async (req, res) => {
  const code = parseCategoryCode(req.params.code)

  await withTransaction(async (client) => {
    const existing = await client.query('SELECT code FROM category WHERE code = $1 FOR UPDATE', [code])
    if (!existing.rows.length) throw new HttpError(404, '找不到分類')

    const { rows } = await client.query(
      `SELECT
         EXISTS (SELECT 1 FROM category WHERE parent_code = $1) AS has_children,
         EXISTS (SELECT 1 FROM product  WHERE category = $1)    AS has_products`,
      [code],
    )
    if (rows[0].has_children) throw new HttpError(409, '此分類仍有子分類，無法刪除')
    if (rows[0].has_products) throw new HttpError(409, '此分類仍有商品使用，無法刪除')

    await client.query('DELETE FROM category WHERE code = $1', [code])
  })

  res.json({ action: 'deleted', message: '分類已刪除', code })
})

// =====================================================================
// 品牌維護（PCS-F-003）
// =====================================================================

const BRAND_SELECT = `
  SELECT b.name, COALESCE(p.cnt, 0)::int AS product_count
    FROM brand b
    LEFT JOIN (
      SELECT brand, COUNT(*)::int AS cnt FROM product GROUP BY brand
    ) p ON p.brand = b.name`

async function findBrand(client, name) {
  const { rows } = await client.query(`${BRAND_SELECT} WHERE b.name = $1`, [name])
  return rows[0] ?? null
}

// GET /api/admin/catalog/brands
adminCatalogRouter.get('/brands', async (req, res) => {
  const { rows } = await pool.query(`${BRAND_SELECT} ORDER BY b.name`)
  res.json({ brands: rows })
})

// POST /api/admin/catalog/brands
adminCatalogRouter.post('/brands', async (req, res) => {
  const name = parseRequiredText(req.body?.name, '品牌名稱', 100)
  try {
    await pool.query('INSERT INTO brand (name) VALUES ($1)', [name])
    res.status(201).json({ name, product_count: 0 })
  } catch (err) {
    if (err.code === '23505') throw new HttpError(409, '品牌名稱已存在')
    throw err
  }
})

// PATCH /api/admin/catalog/brands/:name
adminCatalogRouter.patch('/brands/:name', async (req, res) => {
  const oldName = parseRequiredText(req.params.name, '品牌名稱', 100)
  const newName = parseRequiredText(req.body?.new_name, '新品牌名稱', 100)

  if (oldName === newName) {
    const existing = await findBrand(pool, oldName)
    if (!existing) throw new HttpError(404, '找不到品牌')
    return res.json(existing)
  }

  try {
    // product.brand 設有 ON UPDATE CASCADE，更名時會自動連動更新商品品牌
    const { rowCount } = await pool.query('UPDATE brand SET name = $1 WHERE name = $2', [newName, oldName])
    if (!rowCount) throw new HttpError(404, '找不到品牌')
    res.json(await findBrand(pool, newName))
  } catch (err) {
    if (err.code === '23505') throw new HttpError(409, '品牌名稱已存在')
    throw err
  }
})

// DELETE /api/admin/catalog/brands/:name
adminCatalogRouter.delete('/brands/:name', async (req, res) => {
  const name = parseRequiredText(req.params.name, '品牌名稱', 100)

  await withTransaction(async (client) => {
    const existing = await client.query('SELECT name FROM brand WHERE name = $1 FOR UPDATE', [name])
    if (!existing.rows.length) throw new HttpError(404, '找不到品牌')

    const { rows } = await client.query('SELECT EXISTS (SELECT 1 FROM product WHERE brand = $1) AS has_products', [name])
    if (rows[0].has_products) throw new HttpError(409, '此品牌仍有商品使用，無法刪除')

    await client.query('DELETE FROM brand WHERE name = $1', [name])
  })

  res.json({ action: 'deleted', message: '品牌已刪除', name })
})

// =====================================================================
// 規格欄位維護（PCS-F-006）
// =====================================================================

const SPEC_FIELD_SELECT = `
  SELECT f.field_id,
         f.category,
         c.name AS category_name,
         f.name,
         f.unit,
         COALESCE(ps.cnt, 0)::int AS value_count
    FROM spec_field f
    JOIN category c ON c.code = f.category
    LEFT JOIN (
      SELECT field_id, COUNT(*)::int AS cnt FROM product_spec GROUP BY field_id
    ) ps ON ps.field_id = f.field_id`

async function findSpecField(client, id) {
  const { rows } = await client.query(`${SPEC_FIELD_SELECT} WHERE f.field_id = $1`, [id])
  return rows[0] ?? null
}

// GET /api/admin/catalog/spec-fields
adminCatalogRouter.get('/spec-fields', async (req, res) => {
  const category = optionalQuery(req.query, 'category')
  const { rows } = await pool.query(
    `${SPEC_FIELD_SELECT}
      WHERE ($1::text IS NULL OR f.category = $1)
      ORDER BY c.parent_code NULLS FIRST, c.sort_order, c.code, f.field_id`,
    [category],
  )
  res.json({ spec_fields: rows })
})

// POST /api/admin/catalog/spec-fields
adminCatalogRouter.post('/spec-fields', async (req, res) => {
  const body = req.body ?? {}
  const category = parseRequiredText(body.category, '分類', 50)
  const name = parseRequiredText(body.name, '規格名稱', 100)
  const unit = parseOptionalText(body.unit, '單位', 20)

  const cat = await pool.query('SELECT 1 FROM category WHERE code = $1', [category])
  if (!cat.rows.length) throw new HttpError(400, '找不到指定分類')

  try {
    const { rows } = await pool.query(
      `INSERT INTO spec_field (category, name, unit)
       VALUES ($1, $2, $3)
       RETURNING field_id`,
      [category, name, unit],
    )
    res.status(201).json(await findSpecField(pool, rows[0].field_id))
  } catch (err) {
    if (err.code === '23505') throw new HttpError(409, '此分類已存在相同名稱的規格欄位')
    throw err
  }
})

// PATCH /api/admin/catalog/spec-fields/:id
adminCatalogRouter.patch('/spec-fields/:id', async (req, res) => {
  const id = parseId(req.params.id, '規格欄位編號')
  const body = req.body ?? {}

  const updates = []
  const values = []
  const add = (col, val) => {
    values.push(val)
    updates.push(`${col} = $${values.length}`)
  }

  if ('name' in body) add('name', parseRequiredText(body.name, '規格名稱', 100))
  if ('unit' in body) add('unit', parseOptionalText(body.unit, '單位', 20))

  if (!updates.length) throw new HttpError(400, '請提供要更新的欄位')

  try {
    values.push(id)
    const { rowCount } = await pool.query(
      `UPDATE spec_field SET ${updates.join(', ')} WHERE field_id = $${values.length}`,
      values,
    )
    if (!rowCount) throw new HttpError(404, '找不到規格欄位')
    res.json(await findSpecField(pool, id))
  } catch (err) {
    if (err.code === '23505') throw new HttpError(409, '此分類已存在相同名稱的規格欄位')
    throw err
  }
})

// DELETE /api/admin/catalog/spec-fields/:id
adminCatalogRouter.delete('/spec-fields/:id', async (req, res) => {
  const id = parseId(req.params.id, '規格欄位編號')
  const force = req.query.force === 'true'

  await withTransaction(async (client) => {
    const existing = await client.query('SELECT field_id FROM spec_field WHERE field_id = $1 FOR UPDATE', [id])
    if (!existing.rows.length) throw new HttpError(404, '找不到規格欄位')

    const { rows } = await client.query(
      'SELECT COUNT(*)::int AS cnt FROM product_spec WHERE field_id = $1',
      [id],
    )
    if (rows[0].cnt > 0 && !force) {
      throw new HttpError(409, `此規格欄位已有 ${rows[0].cnt} 筆商品規格值，請確認後再強制刪除`)
    }

    await client.query('DELETE FROM spec_field WHERE field_id = $1', [id])
  })

  res.json({ action: 'deleted', message: '規格欄位已刪除', field_id: id })
})
