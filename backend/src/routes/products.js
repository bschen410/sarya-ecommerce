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

function parseFilters(query) {
  // 以空白分隔的每個詞都要符合，例如「ASUS 5070」；% _ \ 當成一般文字，不是萬用字元
  const terms = textParam(query, 'keyword')
    ?.split(/\s+/)
    .map((term) => `%${term.replace(/[\\%_]/g, '\\$&')}%`)

  const brands = [query.brand ?? []].flat().map((brand) => textParam({ brand }, 'brand')).filter(Boolean)
  const specs = [query.spec ?? []].flat().filter((spec) => spec !== '').map((spec) => {
    if (typeof spec !== 'string' || spec.includes('\0')) throw new HttpError(400, 'spec 格式錯誤')
    const match = /^([1-9]\d*):([\s\S]+)$/.exec(spec)
    if (!match || Number(match[1]) > MAX_INT || match[2].length > 200 || !match[2].trim()) {
      throw new HttpError(400, 'spec 格式錯誤')
    }
    return { fieldId: Number(match[1]), value: match[2] }
  })

  const minPrice = priceParam(query, 'min_price')
  const maxPrice = priceParam(query, 'max_price')
  if (minPrice !== null && maxPrice !== null && Number(minPrice) > Number(maxPrice)) {
    throw new HttpError(400, '最低價不可高於最高價')
  }

  const inStock = textParam(query, 'in_stock') ?? 'false'
  if (!['true', 'false'].includes(inStock)) throw new HttpError(400, 'in_stock 必須是 true 或 false')

  const orderBy = SORTS.get(textParam(query, 'sort') ?? 'newest')
  if (!orderBy) throw new HttpError(400, `sort 必須是 ${[...SORTS.keys()].join('、')}`)

  return {
    // 順序對應 FILTERED 的 $1～$5
    params: [terms ?? null, textParam(query, 'category'), minPrice, maxPrice, inStock === 'true'],
    brands: brands.length ? brands : null,
    specIds: specs.map((spec) => spec.fieldId),
    specValues: specs.map((spec) => spec.value),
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

const specFilter = (firstParam) => `
  AND NOT EXISTS (
    SELECT 1
      FROM unnest($${firstParam}::int[], $${firstParam + 1}::text[]) AS selected(field_id, value)
     GROUP BY selected.field_id
    HAVING NOT bool_or(EXISTS (
      SELECT 1 FROM product_spec ps
       WHERE ps.productid = p.productid
         AND ps.field_id = selected.field_id
         AND ps.value = selected.value
    ))
  )`

// GET /api/products：商品列表（WMBS-N-102、SFCS-F-001～003），只列上架商品
productsRouter.get('/', async (req, res) => {
  const { params, brands, specIds, specValues, orderBy } = parseFilters(req.query)

  const [products, brandCounts, specOptions] = await Promise.all([
    pool.query(
      `${CATEGORY_TREE}
       SELECT ${PRODUCT_COLUMNS} ${FILTERED}
          AND ($6::text[] IS NULL OR p.brand = ANY ($6::text[]))
          ${specFilter(7)}
        ORDER BY ${orderBy}`,
      [...params, brands, specIds, specValues],
    ),
    // 品牌選項不受已勾選的品牌影響，否則勾一個之後就看不到其他品牌
    pool.query(
      `${CATEGORY_TREE}
       SELECT p.brand AS name, COUNT(*)::int AS count ${FILTERED}
          ${specFilter(6)}
        GROUP BY p.brand
        ORDER BY p.brand`,
      [...params, specIds, specValues],
    ),
    params[1] ? pool.query(
      `${CATEGORY_TREE}
       SELECT f.field_id, f.name, f.unit, c.name AS category_name,
              array_agg(DISTINCT ps.value ORDER BY ps.value) AS values
         FROM (SELECT p.productid ${FILTERED}) filtered
         JOIN product_spec ps ON ps.productid = filtered.productid
         JOIN spec_field f ON f.field_id = ps.field_id
         JOIN category c ON c.code = f.category
        GROUP BY f.field_id, f.name, f.unit, c.name
        ORDER BY f.field_id`,
      params,
    ) : Promise.resolve({ rows: [] }),
  ])

  res.json({ products: products.rows.map(toProduct), brands: brandCounts.rows, specs: specOptions.rows })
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
