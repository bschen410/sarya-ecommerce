import express from 'express'
import request from 'supertest'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { app } from '../src/app.js'
import { pool } from '../src/db.js'
import { HttpError } from '../src/errors.js'
import { errorHandler } from '../src/middleware/errorHandler.js'

// 建立一個只會丟出指定錯誤的 app，用來測試錯誤轉換
function appThatThrows(run) {
  const testApp = express()
  testApp.get('/', async () => run())
  testApp.use(errorHandler)
  return testApp
}

afterEach(() => vi.restoreAllMocks())
afterAll(() => pool.end())

describe('統一錯誤處理', () => {
  it('不存在的 API 回 404 JSON', async () => {
    const res = await request(app).get('/api/nope')
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ message: '找不到此 API' })
  })

  it('JSON 格式錯誤回 400', async () => {
    const res = await request(app).post('/api/categories').type('json').send('{bad')
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ message: '請求格式錯誤' })
  })

  it('HttpError 使用指定的狀態碼與訊息', async () => {
    const res = await request(appThatThrows(() => { throw new HttpError(403, '權限不足') })).get('/')
    expect(res.status).toBe(403)
    expect(res.body).toEqual({ message: '權限不足' })
  })

  it('資料庫 trigger 的商業規則錯誤轉成 409 與 BR 編號', async () => {
    // 訂單內沒有這個商品，會觸發 002_rules_views.sql 的 BR-019
    const res = await request(
      appThatThrows(() => pool.query('INSERT INTO review (orderid, productid, rating) VALUES ($1, $2, $3)', [0, 1, 5])),
    ).get('/')
    expect(res.status).toBe(409)
    expect(res.body).toEqual({ code: 'BR-019', message: '只能評價已結案訂單中購買的商品' })
  })

  it('未預期的錯誤回 500，只寫 log 不洩漏細節', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await request(appThatThrows(() => pool.query('SELECT * FROM no_such_table'))).get('/')
    expect(res.status).toBe(500)
    expect(res.body).toEqual({ message: '伺服器發生錯誤，請稍後再試' })
    expect(log).toHaveBeenCalledOnce()
  })
})
