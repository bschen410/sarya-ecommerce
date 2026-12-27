import request from 'supertest'
import { afterAll, describe, expect, it } from 'vitest'
import { app } from '../src/app.js'
import { pool } from '../src/db.js'

afterAll(() => pool.end())

describe('GET /api/categories', () => {
  it('回傳 category 表的所有列，且只有約定的欄位', async () => {
    const res = await request(app).get('/api/categories')
    expect(res.status).toBe(200)

    const { rows } = await pool.query('SELECT count(*)::int AS total FROM category')
    expect(res.body).toHaveLength(rows[0].total)
    expect(res.body[0]).toEqual({ code: 'components', name: '電腦零組件', parent_code: null, sort_order: 1 })
    expect(res.body).toContainEqual({ code: 'ssd', name: 'SSD 固態硬碟', parent_code: 'storage', sort_order: 1 })
  })

  it('最上層分類在前，並依 sort_order 排序', async () => {
    const res = await request(app).get('/api/categories')
    expect(res.body.slice(0, 3).map((c) => c.code)).toEqual(['components', 'peripherals', 'laptop'])
  })
})
