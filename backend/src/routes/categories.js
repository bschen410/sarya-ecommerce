import { Router } from 'express'
import { pool } from '../db.js'

export const categoriesRouter = Router()

// GET /api/categories：所有商品分類（PCS-F-003），樹狀結構由前端依 parent_code 組成
categoriesRouter.get('/', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT code, name, parent_code, sort_order
       FROM category
      ORDER BY parent_code NULLS FIRST, sort_order, code`,
  )
  res.json(rows)
})
