import request from 'supertest'
import { afterAll, describe, expect, it } from 'vitest'
import { app } from '../src/app.js'
import { pool } from '../src/db.js'
import { signToken } from '../src/middleware/auth.js'

const ADMIN_ID = 1
const SALES_ID = 2
const MEMBER01_ID = 6
const MEMBER02_ID = 7

const authHeader = (userId) => ({ Authorization: `Bearer ${signToken(userId)}` })

afterAll(() => pool.end())

describe('會員個人資料 GET/PATCH /api/account/profile（AMS-F-004、WMBS-N-503）', () => {
  it('未登入回 401，非會員角色回 403', async () => {
    expect((await request(app).get('/api/account/profile')).status).toBe(401)
    expect((await request(app).get('/api/account/profile').set(authHeader(ADMIN_ID))).status).toBe(403)
    expect((await request(app).get('/api/account/profile').set(authHeader(SALES_ID))).status).toBe(403)
  })

  it('取得目前登入會員的個人資料，不含密碼雜湊', async () => {
    const res = await request(app).get('/api/account/profile').set(authHeader(MEMBER01_ID))
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      user_id: MEMBER01_ID,
      loginid: 'member01',
      name: '林小美',
      email: 'member01@example.com',
      phone: '0912-345-678',
      sand_coin: 500,
      registered_at: expect.any(String),
    })
    expect(res.body.password_hash).toBeUndefined()
  })

  it('更新姓名、手機、Email（轉小寫並格式化手機），之後可還原', async () => {
    const res = await request(app)
      .patch('/api/account/profile')
      .set(authHeader(MEMBER02_ID))
      .send({ name: '黃大華更新', email: 'Member02.Updated@Example.com', phone: '0922333444' })

    try {
      expect(res.status).toBe(200)
      expect(res.body).toMatchObject({
        user_id: MEMBER02_ID,
        name: '黃大華更新',
        email: 'member02.updated@example.com',
        phone: '0922-333-444',
      })
    } finally {
      await request(app)
        .patch('/api/account/profile')
        .set(authHeader(MEMBER02_ID))
        .send({ name: '黃大華', email: 'member02@example.com', phone: '0922-111-222' })
    }
  })

  it('Email 與其他使用者重複回 409', async () => {
    const res = await request(app)
      .patch('/api/account/profile')
      .set(authHeader(MEMBER02_ID))
      .send({ name: '黃大華', email: 'MEMBER01@example.com', phone: '0922-111-222' })
    expect(res.status).toBe(409)
    expect(res.body.message).toContain('Email')
  })

  it.each([
    ['姓名空白', { name: '  ', email: 'member02@example.com', phone: '0922-111-222' }],
    ['Email 格式錯誤', { name: '黃大華', email: 'bad-email', phone: '0922-111-222' }],
    ['手機格式錯誤', { name: '黃大華', email: 'member02@example.com', phone: '02-1234-5678' }],
  ])('%s回 400', async (_, body) => {
    const res = await request(app).patch('/api/account/profile').set(authHeader(MEMBER02_ID)).send(body)
    expect(res.status).toBe(400)
  })
})

describe('會員修改密碼 PATCH /api/account/password（AMS-F-004）', () => {
  it('舊密碼錯誤回 400（不回 401 以免誤登出）', async () => {
    const res = await request(app)
      .patch('/api/account/password')
      .set(authHeader(MEMBER02_ID))
      .send({ current_password: 'WrongPassword1', new_password: 'NewPassword1' })
    expect(res.status).toBe(400)
    expect(res.body.message).toBe('目前密碼不正確')
  })

  it('新密碼強度不足或與舊密碼相同回 400', async () => {
    const weak = await request(app)
      .patch('/api/account/password')
      .set(authHeader(MEMBER02_ID))
      .send({ current_password: 'Sarya1234', new_password: 'weak' })
    expect(weak.status).toBe(400)

    const same = await request(app)
      .patch('/api/account/password')
      .set(authHeader(MEMBER02_ID))
      .send({ current_password: 'Sarya1234', new_password: 'Sarya1234' })
    expect(same.status).toBe(400)
  })

  it('成功修改密碼後可用新密碼登入，舊密碼失效', async () => {
    const change = await request(app)
      .patch('/api/account/password')
      .set(authHeader(MEMBER02_ID))
      .send({ current_password: 'Sarya1234', new_password: 'NewPass5678' })
    expect(change.status).toBe(200)

    try {
      const oldLogin = await request(app).post('/api/auth/login').send({ loginid: 'member02', password: 'Sarya1234' })
      expect(oldLogin.status).toBe(401)
      const newLogin = await request(app).post('/api/auth/login').send({ loginid: 'member02', password: 'NewPass5678' })
      expect(newLogin.status).toBe(200)
    } finally {
      await request(app)
        .patch('/api/account/password')
        .set(authHeader(MEMBER02_ID))
        .send({ current_password: 'NewPass5678', new_password: 'Sarya1234' })
    }
  })
})

describe('收件地址 CRUD /api/addresses（AMS-F-004、WMBS-N-503）', () => {
  it('可新增、更新、刪除自己的收件地址；不可操作他人地址，不可刪除最後一筆地址', async () => {
    // 取得 member02 原有地址（seed 只有 1 筆）
    const listBefore = await request(app).get('/api/addresses').set(authHeader(MEMBER02_ID))
    expect(listBefore.status).toBe(200)
    expect(listBefore.body.length).toBe(1)
    const onlyAddressId = listBefore.body[0].address_id

    // 不可刪除最後一筆地址 -> 409
    const delLast = await request(app).delete(`/api/addresses/${onlyAddressId}`).set(authHeader(MEMBER02_ID))
    expect(delLast.status).toBe(409)
    expect(delLast.body.message).toContain('至少須保留一筆')

    // 新增第二筆地址
    const created = await request(app)
      .post('/api/addresses')
      .set(authHeader(MEMBER02_ID))
      .send({ recipient: '黃大華（辦公室）', recv_phone: '0922888999', zip_code: '403', detail: '台中市西區公益路 10 號' })
    expect(created.status).toBe(201)
    const newId = created.body.address_id
    expect(created.body.recv_phone).toBe('0922-888-999')

    // 他人不可修改或刪除 -> 404
    const otherPatch = await request(app)
      .patch(`/api/addresses/${newId}`)
      .set(authHeader(MEMBER01_ID))
      .send({ recipient: '駭客', recv_phone: '0911111111', zip_code: '100', detail: '台北市中正區 1 號' })
    expect(otherPatch.status).toBe(404)

    const otherDelete = await request(app).delete(`/api/addresses/${newId}`).set(authHeader(MEMBER01_ID))
    expect(otherDelete.status).toBe(404)

    // 本人修改成功
    const patched = await request(app)
      .patch(`/api/addresses/${newId}`)
      .set(authHeader(MEMBER02_ID))
      .send({ recipient: '黃大華（新址）', recv_phone: '0922777666', zip_code: '408', detail: '台中市南屯區文心路 20 號' })
    expect(patched.status).toBe(200)
    expect(patched.body).toEqual({
      address_id: newId,
      recipient: '黃大華（新址）',
      recv_phone: '0922-777-666',
      zip_code: '408',
      detail: '台中市南屯區文心路 20 號',
    })

    // 非法編號回 400
    expect((await request(app).patch('/api/addresses/abc').set(authHeader(MEMBER02_ID)).send({})).status).toBe(400)
    expect((await request(app).delete('/api/addresses/abc').set(authHeader(MEMBER02_ID))).status).toBe(400)

    // 本人刪除新增的地址成功 -> 204
    const deleted = await request(app).delete(`/api/addresses/${newId}`).set(authHeader(MEMBER02_ID))
    expect(deleted.status).toBe(204)

    const listAfter = await request(app).get('/api/addresses').set(authHeader(MEMBER02_ID))
    expect(listAfter.body.length).toBe(1)
  })
})
