import { Router } from 'express'
import { pool } from '../db.js'

export const healthRouter = Router()

// GET /api/health：回報服務與資料庫連線狀態
healthRouter.get('/', async (req, res) => {
  try {
    await pool.query('SELECT 1')
    res.json({ status: 'ok', database: 'connected' })
  } catch (err) {
    console.error('資料庫連線失敗：', err.message)
    res.status(503).json({ status: 'error', database: 'disconnected', message: '資料庫無法連線' })
  }
})
