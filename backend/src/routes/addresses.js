import { Router } from 'express'
import { pool } from '../db.js'
import { requireRole } from '../middleware/auth.js'
import { ADDRESS, formatPhone, NAME, parseFields, PHONE, ZIP_CODE } from '../validation.js'

// 會員自己的收件地址，供結帳選擇；修改與刪除屬於會員中心（WMBS-N-108），尚未實作
export const addressesRouter = Router()
addressesRouter.use(requireRole('customer'))

const COLUMNS = 'address_id, recipient, recv_phone, zip_code, detail'

// GET /api/addresses：依建立順序，第一筆是註冊時填的地址
addressesRouter.get('/', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT ${COLUMNS} FROM customer_address WHERE customer_id = $1 ORDER BY address_id`,
    [req.user.user_id],
  )
  res.json(rows)
})

// POST /api/addresses { recipient, recv_phone, zip_code, detail }
addressesRouter.post('/', async (req, res) => {
  const data = parseFields(req.body, { recipient: NAME, recv_phone: PHONE, zip_code: ZIP_CODE, detail: ADDRESS })
  const { rows } = await pool.query(
    `INSERT INTO customer_address (customer_id, recipient, recv_phone, zip_code, detail)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING ${COLUMNS}`,
    [req.user.user_id, data.recipient, formatPhone(data.recv_phone), data.zip_code, data.detail],
  )
  res.status(201).json(rows[0])
})
