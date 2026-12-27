import request from 'supertest'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { app } from '../src/app.js'
import { pool } from '../src/db.js'

afterEach(() => vi.restoreAllMocks())
afterAll(() => pool.end())

describe('GET /api/health', () => {
  it('資料庫正常時回 200 與 connected', async () => {
    const res = await request(app).get('/api/health')
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ status: 'ok', database: 'connected' })
  })

  it('資料庫無法連線時回 503，且不洩漏錯誤細節', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(pool, 'query').mockRejectedValueOnce(new Error('connect ECONNREFUSED 10.0.0.1:5432'))
    const res = await request(app).get('/api/health')
    expect(res.status).toBe(503)
    expect(res.body.database).toBe('disconnected')
    expect(res.text).not.toContain('10.0.0.1')
  })
})
