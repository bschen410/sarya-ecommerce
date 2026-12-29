import express from 'express'
import jwt from 'jsonwebtoken'
import request from 'supertest'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { app } from '../src/app.js'
import { config } from '../src/config.js'
import { pool } from '../src/db.js'
import { errorHandler } from '../src/middleware/errorHandler.js'
import { requireRole, signToken } from '../src/middleware/auth.js'

const PASSWORD = 'Sarya1234' // seed.sql 的示範帳號密碼
const MEMBER01 = { user_id: 6, loginid: 'member01', name: '林小美', roles: ['customer'] }

const login = (loginid, password = PASSWORD) => request(app).post('/api/auth/login').send({ loginid, password })
const me = (token) => request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)
const setStatus = (userId, status) => pool.query('UPDATE users SET status = $2 WHERE user_id = $1', [userId, status])

afterEach(() => vi.restoreAllMocks())
afterAll(() => pool.end())

describe('POST /api/auth/login', () => {
  it('以帳號登入，回傳 2 小時有效的 token 與使用者', async () => {
    const res = await login('member01')
    expect(res.status).toBe(200)
    expect(res.body.user).toEqual(MEMBER01) // toEqual 同時確認沒有多回傳密碼雜湊等欄位

    const payload = jwt.decode(res.body.token)
    expect(payload.sub).toBe('6')
    expect(payload.exp - payload.iat).toBe(2 * 60 * 60)
  })

  it('以 Email 登入，不分大小寫', async () => {
    const res = await login('Member01@Example.com')
    expect(res.status).toBe(200)
    expect(res.body.user.loginid).toBe('member01')
  })

  it.each([
    ['admin', ['admin']],
    ['sales01', ['sales']],
    ['wh_tpe', ['warehouse']],
  ])('%s 的角色取自 v_user_roles', async (loginid, roles) => {
    const res = await login(loginid)
    expect(res.status).toBe(200)
    expect(res.body.user.roles).toEqual(roles)
  })

  it('帳號不存在與密碼錯誤回相同的 401', async () => {
    const wrongPassword = await login('member01', 'Wrong1234')
    const noSuchUser = await login('nobody')
    expect(wrongPassword.status).toBe(401)
    expect(noSuchUser.status).toBe(401)
    expect(wrongPassword.body).toEqual({ message: '帳號或密碼錯誤' })
    expect(noSuchUser.body).toEqual(wrongPassword.body)
  })

  it.each([undefined, {}, { loginid: 'member01' }, { loginid: ['member01'], password: PASSWORD }])(
    '缺少欄位或型別錯誤回 400：%j',
    async (body) => {
      const res = await request(app).post('/api/auth/login').send(body)
      expect(res.status).toBe(400)
    },
  )

  it('SQL injection 字串只被當成一般帳號', async () => {
    expect((await login("' OR '1'='1")).status).toBe(401)
  })

  it.each(['suspended', 'disabled', 'unverified'])('%s 帳號不可登入；密碼錯誤時不透露狀態（BR-021）', async (status) => {
    await setStatus(7, status)
    try {
      const res = await login('member02')
      expect(res.status).toBe(403)
      expect(res.body.token).toBeUndefined()
      expect((await login('member02', 'Wrong1234')).body).toEqual({ message: '帳號或密碼錯誤' })
    } finally {
      await setStatus(7, 'active')
    }
  })
})

describe('GET /api/auth/me 與 JWT 驗證', () => {
  it('回傳目前登入的使用者', async () => {
    const res = await me(signToken(6))
    expect(res.status).toBe(200)
    expect(res.body).toEqual(MEMBER01)
  })

  it('沒有 token 回 401', async () => {
    const res = await request(app).get('/api/auth/me')
    expect(res.status).toBe(401)
    expect(res.body).toEqual({ message: '請先登入' })
  })

  it('過期的 token 回 401', async () => {
    const token = jwt.sign({}, config.jwt.secret, { subject: '6', expiresIn: -1 })
    const res = await me(token)
    expect(res.status).toBe(401)
    expect(res.body).toEqual({ message: '登入已逾時，請重新登入' })
  })

  it('偽造的 token 回 401', async () => {
    const wrongSecret = jwt.sign({}, 'other-secret', { subject: '1' })
    const unsigned = jwt.sign({}, null, { subject: '1', algorithm: 'none' })
    for (const token of ['garbage', wrongSecret, unsigned]) {
      expect((await me(token)).status).toBe(401)
    }
  })

  it('停權後，先前取得的 token 立即失效（BR-021）', async () => {
    const { token } = (await login('member03')).body
    expect((await me(token)).status).toBe(200)

    await setStatus(8, 'suspended')
    try {
      expect((await me(token)).status).toBe(401)
    } finally {
      await setStatus(8, 'active')
    }
  })
})

describe('requireRole（WMBS-N-503）', () => {
  const testApp = express()
  testApp.get('/sales', requireRole('sales'), (req, res) => res.json(req.user))
  testApp.get('/admin', requireRole('admin'), (req, res) => res.json(req.user))
  testApp.get('/customer', requireRole('customer'), (req, res) => res.json(req.user))
  testApp.use(errorHandler)

  const ADMIN = 1
  const SALES = 2
  const WAREHOUSE = 3
  const CUSTOMER = 6

  it.each([
    ['/sales', { [ADMIN]: 200, [SALES]: 200, [WAREHOUSE]: 403, [CUSTOMER]: 403 }],
    ['/admin', { [ADMIN]: 200, [SALES]: 403, [WAREHOUSE]: 403, [CUSTOMER]: 403 }],
    ['/customer', { [ADMIN]: 403, [SALES]: 403, [WAREHOUSE]: 403, [CUSTOMER]: 200 }],
  ])('%s 只放行指定角色，管理員可用所有後台功能', async (path, expected) => {
    for (const [userId, status] of Object.entries(expected)) {
      const res = await request(testApp).get(path).set('Authorization', `Bearer ${signToken(userId)}`)
      expect(res.status, `user ${userId}`).toBe(status)
    }
  })

  it('未登入回 401，不是 403', async () => {
    expect((await request(testApp).get('/sales')).status).toBe(401)
  })
})

describe('POST /api/auth/register', () => {
  const form = (overrides) => ({
    loginid: 'new_member',
    password: 'Abcd1234',
    name: '王新人',
    email: 'New.Member@Example.com',
    phone: '0912345678',
    zip_code: '106',
    address: '台北市大安區忠孝東路三段 1 號',
    ...overrides,
  })
  const register = (body) => request(app).post('/api/auth/register').send(body)

  async function countRows() {
    const { rows } = await pool.query(
      `SELECT (SELECT count(*) FROM users)::int AS users, (SELECT count(*) FROM customer)::int AS customer,
              (SELECT count(*) FROM customer_address)::int AS address, (SELECT count(*) FROM cart)::int AS cart`,
    )
    return rows[0]
  }

  it('建立 users、customer、customer_address、cart，回傳的 token 可直接使用', async () => {
    const before = await countRows()
    const res = await register(form())
    expect(res.status).toBe(201)
    expect(res.body.user).toEqual({
      user_id: expect.any(Number), loginid: 'new_member', name: '王新人', roles: ['customer'],
    })
    expect((await me(res.body.token)).body).toEqual(res.body.user)

    expect(await countRows()).toEqual({
      users: before.users + 1, customer: before.customer + 1, address: before.address + 1, cart: before.cart + 1,
    })
    const { rows } = await pool.query(
      `SELECT u.email, u.status, u.password_hash, c.phone, c.sand_coin,
              a.recipient, a.recv_phone, a.zip_code, a.detail, cart.cart_id
         FROM users u
         JOIN customer c ON c.customer_id = u.user_id
         JOIN customer_address a ON a.customer_id = c.customer_id
         JOIN cart ON cart.customer_id = c.customer_id
        WHERE u.user_id = $1`,
      [res.body.user.user_id],
    )
    expect(rows).toEqual([{
      email: 'new.member@example.com',
      status: 'active',
      password_hash: expect.stringMatching(/^\$2b\$10\$/),
      phone: '0912-345-678',
      sand_coin: 0,
      recipient: '王新人',
      recv_phone: '0912-345-678',
      zip_code: '106',
      detail: '台北市大安區忠孝東路三段 1 號',
      cart_id: expect.any(Number),
    }])
  })

  it('註冊後可用帳號或 Email 登入', async () => {
    expect((await login('new_member', 'Abcd1234')).status).toBe(200)
    expect((await login('new.member@example.com', 'Abcd1234')).status).toBe(200)
  })

  it('帳號或 Email 重複回 409，不留下任何資料', async () => {
    const before = await countRows()
    const sameLoginid = await register(form({ loginid: 'member01', email: 'other@example.com' }))
    expect(sameLoginid.status).toBe(409)
    expect(sameLoginid.body).toEqual({ message: '此帳號已被使用' })

    const sameEmail = await register(form({ loginid: 'other_member', email: 'MEMBER01@example.com' }))
    expect(sameEmail.status).toBe(409)
    expect(sameEmail.body).toEqual({ message: '此 Email 已被註冊' })
    expect(await countRows()).toEqual(before)
  })

  it('同時註冊同一個帳號只有一人成功', async () => {
    const results = await Promise.all(
      [1, 2, 3].map((n) => register(form({ loginid: 'racer', email: `racer${n}@example.com` }))),
    )
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409])
  })

  it('最後一步（建立購物車）失敗時全部 rollback，連線歸還連線池', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const before = await countRows()
    await pool.query(`
      CREATE FUNCTION test_cart_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test'; END $$;
      CREATE TRIGGER test_cart_fail BEFORE INSERT ON cart FOR EACH ROW EXECUTE FUNCTION test_cart_fail();`)
    try {
      const res = await register(form({ loginid: 'rollback', email: 'rollback@example.com' }))
      expect(res.status).toBe(500)
      expect(res.body).toEqual({ message: '伺服器發生錯誤，請稍後再試' })
    } finally {
      await pool.query('DROP FUNCTION test_cart_fail CASCADE')
    }
    expect(await countRows()).toEqual(before)
    expect(pool.idleCount).toBe(pool.totalCount)

    // 失敗後同一組資料仍可重新註冊
    expect((await register(form({ loginid: 'rollback', email: 'rollback@example.com' }))).status).toBe(201)
  })

  it.each([
    ['帳號含 @', { loginid: 'a@b.com' }],
    ['帳號太短', { loginid: 'abc' }],
    ['密碼少於 8 碼', { password: 'Abc1234' }],
    ['密碼沒有大寫', { password: 'abcd1234' }],
    ['密碼沒有小寫', { password: 'ABCD1234' }],
    ['密碼沒有數字', { password: 'Abcdefgh' }],
    ['密碼超過 bcrypt 上限', { password: `Aa1${'x'.repeat(70)}` }],
    ['姓名空白', { name: '   ' }],
    ['Email 格式錯誤', { email: 'not-an-email' }],
    ['手機格式錯誤', { phone: '02-2299-0000' }],
    ['郵遞區號格式錯誤', { zip_code: '1' }],
    ['缺少地址', { address: undefined }],
  ])('%s 回 400', async (_, overrides) => {
    const res = await register(form({ loginid: 'invalid_form', email: 'invalid@example.com', ...overrides }))
    expect(res.status).toBe(400)
    expect(res.body.message).toBeTruthy()
  })
})
