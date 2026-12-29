import { Router } from 'express'
import { pool, withTransaction } from '../db.js'
import { HttpError } from '../errors.js'
import { requireRole } from '../middleware/auth.js'
import { parseId } from '../products.js'
import { ADDRESS, formatPhone, NAME, parseFields, PHONE, ZIP_CODE } from '../validation.js'

// 會員自己的收件地址，供結帳選擇與會員中心維護（AMS-F-004、WMBS-N-108）
export const addressesRouter = Router()
addressesRouter.use(requireRole('customer'))

const COLUMNS = 'address_id, recipient, recv_phone, zip_code, detail'
const ADDRESS_RULES = { recipient: NAME, recv_phone: PHONE, zip_code: ZIP_CODE, detail: ADDRESS }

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
  const data = parseFields(req.body, ADDRESS_RULES)
  const { rows } = await pool.query(
    `INSERT INTO customer_address (customer_id, recipient, recv_phone, zip_code, detail)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING ${COLUMNS}`,
    [req.user.user_id, data.recipient, formatPhone(data.recv_phone), data.zip_code, data.detail],
  )
  res.status(201).json(rows[0])
})

// PATCH /api/addresses/:id { recipient, recv_phone, zip_code, detail }
addressesRouter.patch('/:id', async (req, res) => {
  const addressId = parseId(req.params.id, '地址編號')
  const data = parseFields(req.body, ADDRESS_RULES)
  const { rows } = await pool.query(
    `UPDATE customer_address
        SET recipient = $1, recv_phone = $2, zip_code = $3, detail = $4
      WHERE address_id = $5 AND customer_id = $6
      RETURNING ${COLUMNS}`,
    [data.recipient, formatPhone(data.recv_phone), data.zip_code, data.detail, addressId, req.user.user_id],
  )
  if (!rows.length) throw new HttpError(404, '找不到收件地址')
  res.json(rows[0])
})

// DELETE /api/addresses/:id：限本人地址，至少保留一筆
addressesRouter.delete('/:id', async (req, res) => {
  const addressId = parseId(req.params.id, '地址編號')
  await withTransaction(async (client) => {
    const { rows } = await client.query(
      'SELECT address_id FROM customer_address WHERE customer_id = $1 ORDER BY address_id FOR UPDATE',
      [req.user.user_id],
    )
    if (!rows.some((r) => r.address_id === addressId)) {
      throw new HttpError(404, '找不到收件地址')
    }
    if (rows.length <= 1) {
      throw new HttpError(409, '至少須保留一筆收件地址')
    }
    await client.query(
      'DELETE FROM customer_address WHERE address_id = $1 AND customer_id = $2',
      [addressId, req.user.user_id],
    )
  })
  res.status(204).end()
})
