import request from 'supertest'
import { afterAll, describe, expect, it } from 'vitest'
import { app } from '../src/app.js'
import { pool } from '../src/db.js'
import { signToken } from '../src/middleware/auth.js'

const ADMIN_ID = 1
const SALES_ID = 2
const WAREHOUSE_ID = 3
const MEMBER01_ID = 6
const MEMBER03_ID = 8

const authHeader = (userId) => ({ Authorization: `Bearer ${signToken(userId)}` })

afterAll(() => pool.end())

describe('後台帳號管理權限檢查（WMBS-N-503）', () => {
  it.each([
    ['GET', '/api/admin/employees'],
    ['POST', '/api/admin/employees'],
    ['PATCH', '/api/admin/employees/2'],
    ['PATCH', '/api/admin/employees/2/status'],
    ['GET', '/api/admin/members'],
    ['PATCH', '/api/admin/members/6/status'],
  ])('%s %s 限 admin 存取', async (method, path) => {
    const req = (id) => request(app)[method.toLowerCase()](path).set(authHeader(id))
    expect((await request(app)[method.toLowerCase()](path)).status).toBe(401)
    expect((await req(SALES_ID)).status).toBe(403)
    expect((await req(WAREHOUSE_ID)).status).toBe(403)
    expect((await req(MEMBER01_ID)).status).toBe(403)
  })
})

describe('員工帳號管理 /api/admin/employees（AMS-F-006、WMBS-F-019、BR-002、BR-021）', () => {
  it('查詢員工列表與倉庫清單，支援關鍵字、角色、狀態、倉庫篩選', async () => {
    const res = await request(app).get('/api/admin/employees').set(authHeader(ADMIN_ID))
    expect(res.status).toBe(200)
    expect(res.body.warehouses.length).toBeGreaterThanOrEqual(3)
    expect(res.body.employees.length).toBeGreaterThanOrEqual(5)
    for (const emp of res.body.employees) {
      expect(emp.password_hash).toBeUndefined()
    }

    const byRole = await request(app).get('/api/admin/employees?role=warehouse').set(authHeader(ADMIN_ID))
    expect(byRole.status).toBe(200)
    expect(byRole.body.employees.every((e) => e.roles.includes('warehouse'))).toBe(true)

    const byStore = await request(app).get('/api/admin/employees?storeid=1').set(authHeader(ADMIN_ID))
    expect(byStore.status).toBe(200)
    expect(byStore.body.employees.every((e) => e.storeid === 1)).toBe(true)

    const byKeyword = await request(app).get('/api/admin/employees?keyword=sales01').set(authHeader(ADMIN_ID))
    expect(byKeyword.status).toBe(200)
    expect(byKeyword.body.employees.map((e) => e.loginid)).toEqual(['sales01'])
  })

  it('建立員工帳號、更新角色與倉庫、停用後既有 token 與登入立即失效（BR-021）', async () => {
    const created = await request(app)
      .post('/api/admin/employees')
      .set(authHeader(ADMIN_ID))
      .send({
        loginid: 'staff_ams_test',
        password: 'StaffPassword1',
        name: '林測試員工',
        email: 'Staff.AMS@Sarya.Local',
        roles: ['sales'],
        storeid: null,
      })

    expect(created.status).toBe(201)
    expect(created.body).toMatchObject({
      loginid: 'staff_ams_test',
      name: '林測試員工',
      email: 'staff.ams@sarya.local',
      status: 'active',
      storeid: null,
      roles: ['sales'],
      is_admin: false,
    })
    expect(created.body.password_hash).toBeUndefined()
    const empId = created.body.user_id

    try {
      // 重複帳號或 Email 回 409
      const dupLogin = await request(app)
        .post('/api/admin/employees')
        .set(authHeader(ADMIN_ID))
        .send({
          loginid: 'staff_ams_test',
          password: 'StaffPassword1',
          name: '重複',
          email: 'unique_ams@sarya.local',
          roles: ['sales'],
        })
      expect(dupLogin.status).toBe(409)

      const dupEmail = await request(app)
        .post('/api/admin/employees')
        .set(authHeader(ADMIN_ID))
        .send({
          loginid: 'staff_ams_dup',
          password: 'StaffPassword1',
          name: '重複',
          email: 'STAFF.AMS@sarya.local',
          roles: ['sales'],
        })
      expect(dupEmail.status).toBe(409)

      // 新員工可登入並取得 token
      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ loginid: 'staff_ams_test', password: 'StaffPassword1' })
      expect(loginRes.status).toBe(200)
      const empToken = loginRes.body.token
      expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${empToken}`)).status).toBe(200)

      // 更新為兼任銷售與倉管並指派台北倉（storeid = 1）
      const updated = await request(app)
        .patch(`/api/admin/employees/${empId}`)
        .set(authHeader(ADMIN_ID))
        .send({
          name: '林測試倉管',
          email: 'staff.ams.updated@sarya.local',
          roles: ['sales', 'warehouse'],
          storeid: 1,
        })
      expect(updated.status).toBe(200)
      expect(updated.body).toMatchObject({
        name: '林測試倉管',
        email: 'staff.ams.updated@sarya.local',
        storeid: 1,
        store_name: '台北物流中心',
        roles: ['sales', 'warehouse'],
      })

      // 停用員工 -> 既有 token 立即回 401，再次登入回 403（BR-021）
      const disabled = await request(app)
        .patch(`/api/admin/employees/${empId}/status`)
        .set(authHeader(ADMIN_ID))
        .send({ status: 'disabled' })
      expect(disabled.status).toBe(200)
      expect(disabled.body.status).toBe('disabled')

      expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${empToken}`)).status).toBe(401)
      expect(
        (await request(app).post('/api/auth/login').send({ loginid: 'staff_ams_test', password: 'StaffPassword1' })).status,
      ).toBe(403)

      // 恢復啟用 -> 可再次登入
      const reactivated = await request(app)
        .patch(`/api/admin/employees/${empId}/status`)
        .set(authHeader(ADMIN_ID))
        .send({ status: 'active' })
      expect(reactivated.status).toBe(200)
      expect(reactivated.body.status).toBe('active')
      expect(
        (await request(app).post('/api/auth/login').send({ loginid: 'staff_ams_test', password: 'StaffPassword1' })).status,
      ).toBe(200)
    } finally {
      await pool.query('DELETE FROM employee_role WHERE employee_id = $1', [empId])
      await pool.query('DELETE FROM employee WHERE employee_id = $1', [empId])
      await pool.query('DELETE FROM users WHERE user_id = $1', [empId])
    }
  })

  it('禁止停用自己、帳號含 @、倉管未指派倉庫、無效角色皆回 400', async () => {
    const selfDisable = await request(app)
      .patch(`/api/admin/employees/${ADMIN_ID}/status`)
      .set(authHeader(ADMIN_ID))
      .send({ status: 'disabled' })
    expect(selfDisable.status).toBe(400)
    expect(selfDisable.body.message).toContain('不可停用')

    const atLogin = await request(app)
      .post('/api/admin/employees')
      .set(authHeader(ADMIN_ID))
      .send({ loginid: 'bad@user', password: 'StaffPassword1', name: '測試', email: 'a@b.com', roles: ['sales'] })
    expect(atLogin.status).toBe(400)

    const whNoStore = await request(app)
      .post('/api/admin/employees')
      .set(authHeader(ADMIN_ID))
      .send({ loginid: 'wh_nostore', password: 'StaffPassword1', name: '測試', email: 'b@b.com', roles: ['warehouse'] })
    expect(whNoStore.status).toBe(400)

    const badRole = await request(app)
      .post('/api/admin/employees')
      .set(authHeader(ADMIN_ID))
      .send({ loginid: 'bad_role', password: 'StaffPassword1', name: '測試', email: 'c@b.com', roles: ['admin'] })
    expect(badRole.status).toBe(400)
  })
})

describe('會員管理 /api/admin/members（AMS-F-007、BR-021）', () => {
  it('查詢會員列表含沙幣餘額與搜尋篩選', async () => {
    const res = await request(app).get('/api/admin/members').set(authHeader(ADMIN_ID))
    expect(res.status).toBe(200)
    expect(res.body.members.length).toBeGreaterThanOrEqual(3)
    const m1 = res.body.members.find((m) => m.loginid === 'member01')
    expect(m1).toMatchObject({
      user_id: MEMBER01_ID,
      name: '林小美',
      phone: '0912-345-678',
      sand_coin: 500,
      status: 'active',
    })
    expect(m1.password_hash).toBeUndefined()

    const filtered = await request(app).get('/api/admin/members?keyword=林小美&status=active').set(authHeader(ADMIN_ID))
    expect(filtered.status).toBe(200)
    expect(filtered.body.members.map((m) => m.loginid)).toEqual(['member01'])
  })

  it('停權會員後既有 token 立即失效（401）且不可登入（403），恢復後可正常登入（BR-021）', async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ loginid: 'member03', password: 'Sarya1234' })
    expect(loginRes.status).toBe(200)
    const memberToken = loginRes.body.token

    try {
      const suspended = await request(app)
        .patch(`/api/admin/members/${MEMBER03_ID}/status`)
        .set(authHeader(ADMIN_ID))
        .send({ status: 'suspended' })
      expect(suspended.status).toBe(200)
      expect(suspended.body.status).toBe('suspended')

      // 既有 token 立即失效
      expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${memberToken}`)).status).toBe(401)
      expect((await request(app).get('/api/account/profile').set('Authorization', `Bearer ${memberToken}`)).status).toBe(401)
      // 再次登入被拒
      expect(
        (await request(app).post('/api/auth/login').send({ loginid: 'member03', password: 'Sarya1234' })).status,
      ).toBe(403)

      // 恢復啟用
      const restored = await request(app)
        .patch(`/api/admin/members/${MEMBER03_ID}/status`)
        .set(authHeader(ADMIN_ID))
        .send({ status: 'active' })
      expect(restored.status).toBe(200)
      expect(restored.body.status).toBe('active')

      expect(
        (await request(app).post('/api/auth/login').send({ loginid: 'member03', password: 'Sarya1234' })).status,
      ).toBe(200)
    } finally {
      await pool.query('UPDATE users SET status = $1 WHERE user_id = $2', ['active', MEMBER03_ID])
    }
  })

  it('不存在的會員回 404，無效狀態回 400', async () => {
    const badStatus = await request(app)
      .patch(`/api/admin/members/${MEMBER03_ID}/status`)
      .set(authHeader(ADMIN_ID))
      .send({ status: 'disabled' })
    expect(badStatus.status).toBe(400)

    const notFound = await request(app)
      .patch('/api/admin/members/999999/status')
      .set(authHeader(ADMIN_ID))
      .send({ status: 'suspended' })
    expect(notFound.status).toBe(404)
  })
})
