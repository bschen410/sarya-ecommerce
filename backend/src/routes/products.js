import { Router } from 'express'
import { pool } from '../db.js'
import { HttpError } from '../errors.js'
import { FINAL_PRICE } from '../pricing.js'
import { MAX_INT, parseId, PRODUCT_COLUMNS, PRODUCT_FROM, toProduct } from '../products.js'

export const productsRouter = Router()

// 排序白名單：ORDER BY 不能用參數，只能從這裡挑，不可拼接使用者輸入（WMBS-N-504）
const SORTS = new Map([
  ['newest', 'p.created_at DESC, p.productid DESC'],
  ['price_asc', `${FINAL_PRICE} ASC, p.productid`],
  ['price_desc', `${FINAL_PRICE} DESC, p.productid`],
])

// ---------- 查詢參數：沒填或空字串視為不篩選，格式錯誤回 400 ----------

function textParam(query, name) {
  const value = query[name]
  if (value === undefined) return null
  // 同名參數重複時 Express 會給陣列；PostgreSQL 的文字不能含 NUL 字元
  if (typeof value !== 'string' || value.includes('\0')) throw new HttpError(400, `${name} 格式錯誤`)
  return value.trim() || null
}

function priceParam(query, name) {
  const value = textParam(query, name)
  if (value !== null && !/^\d+(\.\d+)?$/.test(value)) throw new HttpError(400, `${name} 必須是 0 以上的數字`)
  return value
}

function parseSpecFilters(rawSpec) {
  const entries = [rawSpec ?? []].flat()
  const grouped = new Map()
  for (const entry of entries) {
    if (typeof entry !== 'string' || entry.includes('\0')) {
      throw new HttpError(400, 'spec 格式錯誤，應為 field_id:value')
    }
    const trimmed = entry.trim()
    if (!trimmed) continue
    const sep = trimmed.indexOf(':')
    if (sep <= 0) throw new HttpError(400, 'spec 格式錯誤，應為 field_id:value')
    const fieldStr = trimmed.slice(0, sep)
    const value = trimmed.slice(sep + 1).trim()
    if (!/^[1-9]\d*$/.test(fieldStr) || Number(fieldStr) > MAX_INT || !value) {
      throw new HttpError(400, 'spec 格式錯誤，應為 field_id:value')
    }
    const fieldId = Number(fieldStr)
    if (!grouped.has(fieldId)) grouped.set(fieldId, new Set())
    grouped.get(fieldId).add(value)
  }
  return [...grouped.entries()].map(([fieldId, values]) => [fieldId, [...values]])
}

// 同一規格欄位多值為 OR，不同規格欄位為 AND
function buildSpecSql(specEntries, startIndex) {
  const clauses = []
  const params = []
  let idx = startIndex
  for (const [fieldId, values] of specEntries) {
    clauses.push(
      `EXISTS (SELECT 1 FROM product_spec ps WHERE ps.productid = p.productid AND ps.field_id = $${idx}::int AND ps.value = ANY ($${idx + 1}::text[]))`,
    )
    params.push(fieldId, values)
    idx += 2
  }
  return {
    sql: clauses.length ? `AND ${clauses.join(' AND ')}` : '',
    params,
  }
}

function groupSpecFields(rows) {
  const fields = new Map()
  for (const row of rows) {
    let field = fields.get(row.field_id)
    if (!field) {
      field = { field_id: row.field_id, name: row.name, unit: row.unit, values: [] }
      fields.set(row.field_id, field)
    }
    field.values.push({ value: row.value, count: row.count })
  }
  return [...fields.values()]
}

function parseFilters(query) {
  // 以空白分隔的每個詞都要符合，例如「ASUS 5070」；% _ \ 當成一般文字，不是萬用字元
  const terms = textParam(query, 'keyword')
    ?.split(/\s+/)
    .map((term) => `%${term.replace(/[\\%_]/g, '\\$&')}%`)

  const brands = [query.brand ?? []].flat().map((brand) => textParam({ brand }, 'brand')).filter(Boolean)

  const minPrice = priceParam(query, 'min_price')
  const maxPrice = priceParam(query, 'max_price')
  if (minPrice !== null && maxPrice !== null && Number(minPrice) > Number(maxPrice)) {
    throw new HttpError(400, '最低價不可高於最高價')
  }

  const inStock = textParam(query, 'in_stock') ?? 'false'
  if (!['true', 'false'].includes(inStock)) throw new HttpError(400, 'in_stock 必須是 true 或 false')

  const orderBy = SORTS.get(textParam(query, 'sort') ?? 'newest')
  if (!orderBy) throw new HttpError(400, `sort 必須是 ${[...SORTS.keys()].join('、')}`)

  const specs = parseSpecFilters(query.spec)
  const category = textParam(query, 'category')

  return {
    // 順序對應 FILTERED 的 $1～$5
    params: [terms ?? null, category, minPrice, maxPrice, inStock === 'true'],
    category,
    brands: brands.length ? brands : null,
    specs,
    orderBy,
  }
}

// 指定分類與所有下層分類（SFCS-F-002）
const CATEGORY_TREE = `
  WITH RECURSIVE category_tree AS (
    SELECT code FROM category WHERE code = $2::text
    UNION
    SELECT c.code FROM category c JOIN category_tree t ON c.parent_code = t.code
  )`

// 品牌以外的篩選條件；價格一律用特價後的實際售價比較
const FILTERED = `
  ${PRODUCT_FROM}
  WHERE p.status = 'on_shelf'
    AND ($1::text[] IS NULL OR concat_ws(' ', p.name, p.brand, p.model) ILIKE ALL ($1::text[]))
    AND ($2::text IS NULL OR p.category IN (SELECT code FROM category_tree))
    AND ($3::numeric IS NULL OR ${FINAL_PRICE} >= $3::numeric)
    AND ($4::numeric IS NULL OR ${FINAL_PRICE} <= $4::numeric)
    AND (NOT $5::boolean OR s.available_qty > 0)`

// GET /api/products：商品列表（WMBS-N-102、SFCS-F-001～003），只列上架商品
productsRouter.get('/', async (req, res) => {
  const { params, category, brands, specs, orderBy } = parseFilters(req.query)

  const productSpec = buildSpecSql(specs, 7)
  const brandSpec = buildSpecSql(specs, 6)

  const [products, brandCounts, specFieldRows] = await Promise.all([
    pool.query(
      `${CATEGORY_TREE}
       SELECT ${PRODUCT_COLUMNS} ${FILTERED}
          AND ($6::text[] IS NULL OR p.brand = ANY ($6::text[]))
          ${productSpec.sql}
        ORDER BY ${orderBy}`,
      [...params, brands, ...productSpec.params],
    ),
    // 品牌選項不受已勾選的品牌影響，否則勾一個之後就看不到其他品牌
    pool.query(
      `${CATEGORY_TREE}
       SELECT p.brand AS name, COUNT(*)::int AS count ${FILTERED}
          ${brandSpec.sql}
        GROUP BY p.brand
        ORDER BY p.brand`,
      [...params, ...brandSpec.params],
    ),
    // 選擇分類時提供該分類下上架商品的規格欄位與可選值（不受已勾選的規格影響，方便切換或複選）
    category
      ? pool.query(
          `${CATEGORY_TREE},
           filtered_products AS (
             SELECT p.productid ${FILTERED}
                AND ($6::text[] IS NULL OR p.brand = ANY ($6::text[]))
           )
           SELECT f.field_id, f.name, f.unit, ps.value, COUNT(DISTINCT fp.productid)::int AS count
             FROM filtered_products fp
             JOIN product_spec ps ON ps.productid = fp.productid
             JOIN spec_field f ON f.field_id = ps.field_id
            GROUP BY f.field_id, f.name, f.unit, ps.value
            ORDER BY f.field_id, ps.value`,
          [...params, brands],
        )
      : Promise.resolve({ rows: [] }),
  ])

  res.json({
    products: products.rows.map(toProduct),
    brands: brandCounts.rows,
    spec_fields: groupSpecFields(specFieldRows.rows),
  })
})

// GET /api/products/:id：商品詳細（WMBS-N-103）；不存在或已下架回 404
productsRouter.get('/:id', async (req, res) => {
  const id = parseId(req.params.id, '商品編號')

  const { rows } = await pool.query(
    `SELECT ${PRODUCT_COLUMNS}, p.description, r.avg_rating, COALESCE(r.review_count, 0) AS review_count
     ${PRODUCT_FROM}
       LEFT JOIN v_product_rating r ON r.productid = p.productid
      WHERE p.productid = $1 AND p.status = 'on_shelf'`,
    [id],
  )
  if (!rows.length) throw new HttpError(404, '找不到商品')
  const product = toProduct(rows[0])

  const [specs, warehouses, reviews] = await Promise.all([
    pool.query(
      `SELECT f.field_id, f.name, ps.value, f.unit
         FROM product_spec ps
         JOIN spec_field f ON f.field_id = ps.field_id
        WHERE ps.productid = $1
        ORDER BY f.field_id`,
      [id],
    ),
    // 與 v_product_stock 相同，只計算啟用中的倉庫（BR-004）；沒有庫存紀錄的倉庫顯示 0
    pool.query(
      `SELECT w.storeid, w.name, COALESCE(i.on_hand_qty - i.reserved_qty, 0) AS available_qty
         FROM warehouse w
         LEFT JOIN inventory i ON i.storeid = w.storeid AND i.productid = $1
        WHERE w.status = 'active'
        ORDER BY w.storeid`,
      [id],
    ),
    // 公開 API，不回傳訂單編號與會員資料
    pool.query(
      `SELECT review_id, rating, comment, created_at
         FROM review
        WHERE productid = $1
        ORDER BY created_at DESC, review_id DESC`,
      [id],
    ),
  ])

  res.json({
    ...product,
    avg_rating: product.avg_rating === null ? null : Number(product.avg_rating),
    specs: specs.rows,
    warehouses: warehouses.rows,
    reviews: reviews.rows,
  })
})
