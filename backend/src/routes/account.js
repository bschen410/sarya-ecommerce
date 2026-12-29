import bcrypt from 'bcryptjs'
import { Router } from 'express'
import { pool, withTransaction } from '../db.js'
import { HttpError } from '../errors.js'
import { requireRole } from '../middleware/auth.js'
import { BCRYPT_COST, EMAIL, formatPhone, NAME, parseFields, PHONE, validatePassword } from '../validation.js'

// 會員中心個人資料與密碼維護（AMS-F-004、WMBS-N-503）
export const accountRouter = Router()
accountRouter.use(requireRole('customer'))

async function getMemberProfile(client, userId) {
  const { rows } = await client.query(
    `SELECT u.user_id, u.loginid, u.name, u.email, c.phone, c.sand_coin, c.registered_at
       FROM users u
       JOIN customer c ON c.customer_id = u.user_id
      WHERE u.user_id = $1`,
    [userId],
  )
  if (!rows.length) throw new HttpError(404, '找不到會員資料')
  return { ...rows[0], sand_coin: Number(rows[0].sand_coin) }
}

// GET /api/account/profile：取得目前登入會員的個人資料
accountRouter.get('/profile', async (req, res) => {
  const profile = await getMemberProfile(pool, req.user.user_id)
  res.json(profile)
})

// PATCH /api/account/profile { name, email, phone }：更新姓名、Email、手機號碼
accountRouter.patch('/profile', async (req, res) => {
  const data = parseFields(req.body, { name: NAME, email: EMAIL, phone: PHONE })
  const email = data.email.toLowerCase()
  const phone = formatPhone(data.phone)

  try {
    const profile = await withTransaction(async (client) => {
      await client.query(
        'UPDATE users SET name = $1, email = $2 WHERE user_id = $3',
        [data.name, email, req.user.user_id],
      )
      await client.query(
        'UPDATE customer SET phone = $1 WHERE customer_id = $2',
        [phone, req.user.user_id],
      )
      return getMemberProfile(client, req.user.user_id)
    })
    res.json(profile)
  } catch (err) {
    if (err.code === '23505' && err.constraint === 'users_email_key') {
      throw new HttpError(409, '此 Email 已被註冊')
    }
    throw err
  }
})

// PATCH /api/account/password { current_password, new_password }：修改密碼
accountRouter.patch('/password', async (req, res) => {
  const { current_password, new_password } = req.body ?? {}
  if (typeof current_password !== 'string' || !current_password) {
    throw new HttpError(400, '請輸入目前密碼')
  }
  validatePassword(new_password, '新密碼')

  const { rows } = await pool.query('SELECT password_hash FROM users WHERE user_id = $1', [req.user.user_id])
  if (!rows.length) throw new HttpError(404, '找不到會員資料')

  const ok = await bcrypt.compare(current_password, rows[0].password_hash)
  if (!ok) throw new HttpError(400, '目前密碼不正確')
  if (new_password === current_password) {
    throw new HttpError(400, '新密碼不可與目前密碼相同')
  }

  const newHash = await bcrypt.hash(new_password, BCRYPT_COST)
  await pool.query('UPDATE users SET password_hash = $1 WHERE user_id = $2', [newHash, req.user.user_id])
  res.json({ message: '密碼已更新' })
})

const VALID_COIN_TYPES = ['earn', 'redeem', 'refund']

// GET /api/account/coins：查詢目前會員的沙幣餘額與異動紀錄（DPS-F-005、WMBS-F-010、BR-018）
accountRouter.get('/coins', async (req, res) => {
  const rawType = req.query.type
  let type = null
  if (rawType !== undefined) {
    if (typeof rawType !== 'string' || rawType.includes('\0')) {
      throw new HttpError(400, '異動類型格式錯誤')
    }
    const trimmed = rawType.trim()
    if (trimmed) {
      if (!VALID_COIN_TYPES.includes(trimmed)) {
        throw new HttpError(400, '異動類型格式錯誤')
      }
      type = trimmed
    }
  }

  const customerId = req.user.user_id
  const [customerResult, logsResult] = await Promise.all([
    pool.query('SELECT sand_coin FROM customer WHERE customer_id = $1', [customerId]),
    pool.query(
      `SELECT log_id, orderid, points, type, created_at
         FROM coin_log
        WHERE customer_id = $1
          AND ($2::text IS NULL OR type = $2)
        ORDER BY created_at DESC, log_id DESC`,
      [customerId, type],
    ),
  ])

  if (!customerResult.rows.length) throw new HttpError(404, '找不到會員資料')

  res.json({
    sand_coin: Number(customerResult.rows[0].sand_coin),
    logs: logsResult.rows.map((row) => ({
      log_id: Number(row.log_id),
      orderid: row.orderid === null ? null : Number(row.orderid),
      points: Number(row.points),
      type: row.type,
      created_at: row.created_at,
    })),
  })
})
