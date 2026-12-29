import { Router } from 'express'
import { pool } from '../db.js'
import { HttpError } from '../errors.js'
import { requireRole } from '../middleware/auth.js'
import { MAX_INT } from '../products.js'

export const reviewsRouter = Router()

// 商品評價撰寫與個人評價查詢限會員本人（RVS-F-001、WMBS-F-011、BR-019、WMBS-N-503）
reviewsRouter.use(requireRole('customer'))

const MAX_COMMENT_LENGTH = 2000

function parsePositiveInt(value, label) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > MAX_INT) {
    throw new HttpError(400, `${label}必須為正整數`)
  }
  return value
}

function parseRating(value) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 5) {
    throw new HttpError(400, '評分必須為 1 到 5 的整數')
  }
  return value
}

function parseComment(value) {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string' || value.includes('\0')) {
    throw new HttpError(400, '評論內容格式錯誤')
  }
  const trimmed = value.trim()
  if (trimmed.length > MAX_COMMENT_LENGTH) {
    throw new HttpError(400, `評論內容不可超過 ${MAX_COMMENT_LENGTH} 字`)
  }
  return trimmed || null
}

// POST /api/reviews：針對自己已結案訂單中的商品建立評價（RVS-F-001、BR-019）
reviewsRouter.post('/', async (req, res) => {
  const { orderid: rawOrderId, productid: rawProductId, rating: rawRating, comment: rawComment } = req.body ?? {}

  const orderid = parsePositiveInt(rawOrderId, '訂單編號')
  const productid = parsePositiveInt(rawProductId, '商品編號')
  const rating = parseRating(rawRating)
  const comment = parseComment(rawComment)
  const customerId = req.user.user_id

  // 驗證訂單歸屬本人；不存在或他人訂單皆回 404，不透露訂單是否存在
  const { rows: orderRows } = await pool.query(
    `SELECT orderid
       FROM orders
      WHERE orderid = $1 AND customer_id = $2`,
    [orderid, customerId],
  )
  if (!orderRows.length) throw new HttpError(404, '找不到訂單')

  // 由資料庫 BR-019 trigger 把關訂單須為 closed 且商品在訂單內，UNIQUE (orderid, productid) 把關不可重複評價
  try {
    const { rows } = await pool.query(
      `INSERT INTO review (orderid, productid, rating, comment)
       VALUES ($1, $2, $3, $4)
       RETURNING review_id, orderid, productid, rating, comment, created_at`,
      [orderid, productid, rating, comment],
    )
    res.status(201).json(rows[0])
  } catch (err) {
    if (err.code === '23505') {
      throw new HttpError(409, '此訂單商品已評價過，無法重複評價')
    }
    throw err
  }
})

// GET /api/reviews/my：查詢會員自己撰寫過的商品評價
reviewsRouter.get('/my', async (req, res) => {
  const customerId = req.user.user_id

  const { rows } = await pool.query(
    `SELECT r.review_id, r.orderid, r.productid,
            p.name AS product_name, p.image, p.category,
            r.rating, r.comment, r.created_at
       FROM review r
       JOIN orders o ON o.orderid = r.orderid
       JOIN product p ON p.productid = r.productid
      WHERE o.customer_id = $1
      ORDER BY r.created_at DESC, r.review_id DESC`,
    [customerId],
  )

  res.json({ reviews: rows })
})
