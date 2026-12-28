import bcrypt from 'bcryptjs'
import { Router } from 'express'
import { withTransaction } from '../db.js'
import { HttpError } from '../errors.js'
import { requireAuth, signToken } from '../middleware/auth.js'
import { findUserById, findUserForLogin, toPublicUser } from '../users.js'

export const authRouter = Router()

const BCRYPT_COST = 10
// 帳號不存在時也比對一次，避免從回應時間猜出帳號是否存在
const DUMMY_HASH = bcrypt.hashSync('no-such-user', BCRYPT_COST)

const INACTIVE_MESSAGES = {
  unverified: '帳號尚未啟用',
  suspended: '帳號已被停權，請聯絡客服',
  disabled: '帳號已停用，請聯絡系統管理員',
}

// POST /api/auth/login：以帳號或 Email 登入（AMS-F-002）
authRouter.post('/login', async (req, res) => {
  const { loginid, password } = req.body ?? {}
  if (typeof loginid !== 'string' || typeof password !== 'string' || !loginid.trim() || !password) {
    throw new HttpError(400, '請輸入帳號與密碼')
  }

  const found = await findUserForLogin(loginid.trim())
  const passwordOk = await bcrypt.compare(password, found?.password_hash ?? DUMMY_HASH)
  if (!found || !passwordOk) throw new HttpError(401, '帳號或密碼錯誤')

  // 密碼正確才說明帳號狀態，不讓外人查出誰被停權（BR-021）
  const user = await findUserById(found.user_id)
  if (user.status !== 'active') throw new HttpError(403, INACTIVE_MESSAGES[user.status])

  res.json({ token: signToken(user.user_id), user: toPublicUser(user) })
})

// 各欄位的格式與錯誤訊息；前端 utils/validators.js 有相同規則，修改時要一起改
const REGISTER_RULES = {
  loginid: [/^[A-Za-z0-9_]{4,50}$/, '帳號須為 4 至 50 個英文、數字或底線'],
  name: [/^\P{Cc}{1,100}$/u, '請填寫姓名（最多 100 字）'],
  email: [/^(?=.{1,255}$)[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Email 格式不正確'],
  phone: [/^09\d{2}-?\d{3}-?\d{3}$/, '手機格式不正確，例如 0912-345-678'],
  zip_code: [/^(\d{3}|\d{5}|\d{6})$/, '郵遞區號須為 3、5 或 6 碼數字'],
  address: [/^\P{Cc}{1,255}$/u, '請填寫地址（最多 255 字）'],
}

function parseRegistration(body = {}) {
  const data = {}
  for (const [field, [pattern, message]] of Object.entries(REGISTER_RULES)) {
    const value = typeof body[field] === 'string' ? body[field].trim() : ''
    if (!pattern.test(value)) throw new HttpError(400, message)
    data[field] = value
  }

  const { password } = body
  if (typeof password !== 'string' || !/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/.test(password)) {
    throw new HttpError(400, '密碼至少 8 碼，且須包含大小寫英文與數字')
  }
  if (bcrypt.truncates(password)) throw new HttpError(400, '密碼過長') // bcrypt 只處理前 72 bytes

  data.password = password
  data.email = data.email.toLowerCase()
  data.phone = data.phone.replace(/^(\d{4})-?(\d{3})-?(\d{3})$/, '$1-$2-$3')
  return data
}

const DUPLICATE_MESSAGES = {
  users_loginid_key: '此帳號已被使用',
  users_email_key: '此 Email 已被註冊',
}

// POST /api/auth/register：註冊會員（AMS-F-001），成功後直接視為登入。
// Email 驗證信（AMS-F-008）尚未實作，因此帳號直接設為 active。
authRouter.post('/register', async (req, res) => {
  const data = parseRegistration(req.body)
  const passwordHash = await bcrypt.hash(data.password, BCRYPT_COST)

  let userId
  try {
    userId = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `INSERT INTO users (loginid, password_hash, name, email, status)
         VALUES ($1, $2, $3, $4, 'active')
         RETURNING user_id`,
        [data.loginid, passwordHash, data.name, data.email],
      )
      const id = rows[0].user_id
      await client.query('INSERT INTO customer (customer_id, phone) VALUES ($1, $2)', [id, data.phone])
      await client.query(
        `INSERT INTO customer_address (customer_id, recipient, recv_phone, zip_code, detail)
         VALUES ($1, $2, $3, $4, $5)`,
        [id, data.name, data.phone, data.zip_code, data.address],
      )
      await client.query('INSERT INTO cart (customer_id) VALUES ($1)', [id])
      return id
    })
  } catch (err) {
    // 由 UNIQUE 限制判斷重複，兩人同時註冊同一帳號時也只有一人成功（BR-001）
    const message = err.code === '23505' && DUPLICATE_MESSAGES[err.constraint]
    if (message) throw new HttpError(409, message)
    throw err
  }

  const user = await findUserById(userId)
  res.status(201).json({ token: signToken(userId), user: toPublicUser(user) })
})

// GET /api/auth/me：目前登入的使用者
authRouter.get('/me', requireAuth, (req, res) => {
  res.json(req.user)
})
