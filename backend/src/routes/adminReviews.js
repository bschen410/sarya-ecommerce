import { Router } from 'express'
import { pool } from '../db.js'
import { HttpError } from '../errors.js'
import { requireRole } from '../middleware/auth.js'
import { MAX_INT } from '../products.js'

export const adminReviewsRouter = Router()

// 後台評價查詢限銷售人員與系統管理員（RVS-F-002、WMBS-N-503）
adminReviewsRouter.use(requireRole('sales'))

function optionalQuery(query, name) {
  const value = query[name]
  if (value === undefined) return null
  if (typeof value !== 'string' || value.includes('\0')) throw new HttpError(400, `${name} 格式錯誤`)
  return value.trim() || null
}

function parseOptionalPositiveInt(query, name) {
  const raw = optionalQuery(query, name)
  if (raw === null) return null
  if (!/^\d+$/.test(raw)) throw new HttpError(400, `${name} 格式錯誤`)
  const num = Number(raw)
  if (!Number.isSafeInteger(num) || num < 1 || num > MAX_INT) {
    throw new HttpError(400, `${name} 格式錯誤`)
  }
  return num
}

function parseOptionalRating(query) {
  const raw = optionalQuery(query, 'rating')
  if (raw === null) return null
  if (!/^[1-5]$/.test(raw)) throw new HttpError(400, '評分必須為 1 到 5 的整數')
  return Number(raw)
}

// GET /api/admin/reviews：後台評價列表，支援依商品編號、評分、關鍵字篩選
adminReviewsRouter.get('/', async (req, res) => {
  const productid = parseOptionalPositiveInt(req.query, 'productid')
  const rating = parseOptionalRating(req.query)
  const keyword = optionalQuery(req.query, 'keyword')
  const terms = keyword
    ? keyword.split(/\s+/).map((term) => `%${term.replace(/[\\%_]/g, '\\$&')}%`)
    : null

  const { rows } = await pool.query(
    `SELECT r.review_id, r.orderid, r.productid,
            p.name AS product_name, p.brand AS product_brand, p.model AS product_model,
            u.user_id AS customer_id, u.name AS customer_name, u.loginid AS customer_loginid,
            r.rating, r.comment, r.created_at
       FROM review r
       JOIN orders o ON o.orderid = r.orderid
       JOIN users u ON u.user_id = o.customer_id
       JOIN product p ON p.productid = r.productid
      WHERE ($1::int IS NULL OR r.productid = $1)
        AND ($2::int IS NULL OR r.rating = $2)
        AND ($3::text[] IS NULL OR concat_ws(' ', p.name, p.brand, p.model, r.comment, u.name, u.loginid) ILIKE ALL ($3::text[]))
      ORDER BY r.created_at DESC, r.review_id DESC`,
    [productid, rating, terms],
  )

  const total = rows.length
  const avgRating = total
    ? Math.round((rows.reduce((sum, r) => sum + r.rating, 0) / total) * 10) / 10
    : null

  res.json({
    reviews: rows,
    summary: {
      total,
      avg_rating: avgRating,
    },
  })
})
