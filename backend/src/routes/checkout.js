import { Router } from 'express'
import { parseCheckout, quote } from '../checkout.js'
import { pool } from '../db.js'
import { requireRole } from '../middleware/auth.js'

export const checkoutRouter = Router()

// POST /api/checkout/preview { productids, ship_method, coin_used, discount_code }：
// 試算金額（WMBS-F-006），不寫入資料
checkoutRouter.post('/preview', requireRole('customer'), async (req, res) => {
  res.json(await quote(pool, req.user.user_id, parseCheckout(req.body)))
})
