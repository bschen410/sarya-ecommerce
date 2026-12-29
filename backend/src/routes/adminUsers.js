import bcrypt from 'bcryptjs'
import { Router } from 'express'
import { pool, withTransaction } from '../db.js'
import { HttpError } from '../errors.js'
import { requireRole } from '../middleware/auth.js'
import { parseId } from '../products.js'
import { BCRYPT_COST, EMAIL, LOGINID, NAME, parseFields, validatePassword } from '../validation.js'

// 管理員帳號管理（AMS-F-006、AMS-F-007、WMBS-F-019、BR-002、BR-021、WMBS-N-503）
export const adminUsersRouter = Router()
const employeesRouter = Router()
const membersRouter = Router()
employeesRouter.use(requireRole('admin'))
membersRouter.use(requireRole('admin'))
adminUsersRouter.use('/employees', employeesRouter)
adminUsersRouter.use('/members', membersRouter)

const ASSIGNABLE_ROLES = ['sales', 'warehouse']
const FILTER_ROLES = ['admin', 'sales', 'warehouse']
const EMPLOYEE_STATUSES = ['active', 'disabled']
const MEMBER_STATUSES = ['active', 'suspended', 'unverified']
const MEMBER_TOGGLE_STATUSES = ['active', 'suspended']

const DUPLICATE_MESSAGES = {
  users_loginid_key: '此帳號已被使用',
  users_email_key: '此 Email 已被註冊',
}

function optionalQuery(query, name) {
  const value = query[name]
  if (value === undefined) return null
  if (typeof value !== 'string' || value.includes('\0')) throw new HttpError(400, `${name} 格式錯誤`)
  return value.trim() || null
}

function likePattern(keyword) {
  return `%${keyword.replace(/[\\%_]/g, '\\$&')}%`
}

function parseEmployeeRoles(rawRoles, { allowEmpty = false } = {}) {
  if (!Array.isArray(rawRoles)) {
    throw new HttpError(400, '角色格式錯誤，請提供角色陣列')
  }
  const unique = [...new Set(rawRoles)]
  for (const role of unique) {
    if (typeof role !== 'string' || !ASSIGNABLE_ROLES.includes(role)) {
      throw new HttpError(400, '員工角色僅能為 sales 或 warehouse')
    }
  }
  if (!allowEmpty && !unique.length) {
    throw new HttpError(400, '請至少指派一個角色（銷售或倉管）')
  }
  return unique
}

function parseStoreId(rawStoreId, required) {
  if (rawStoreId === undefined || rawStoreId === null || rawStoreId === '') {
    if (required) throw new HttpError(400, '倉管人員必須指派所屬倉庫')
    return null
  }
  return parseId(String(rawStoreId), '倉庫編號')
}

async function assertWarehouseExists(client, storeid) {
  if (storeid === null) return
  const { rows } = await client.query('SELECT storeid FROM warehouse WHERE storeid = $1', [storeid])
  if (!rows.length) throw new HttpError(400, '找不到指定的倉庫')
}

async function getEmployeeById(client, userId) {
  const { rows } = await client.query(
    `SELECT u.user_id, u.loginid, u.name, u.email, u.status,
            e.storeid, w.name AS store_name,
            (a.admin_id IS NOT NULL) AS is_admin,
            ARRAY(SELECT r.role FROM v_user_roles r WHERE r.user_id = u.user_id ORDER BY r.role) AS roles
       FROM employee e
       JOIN users u ON u.user_id = e.employee_id
       LEFT JOIN warehouse w ON w.storeid = e.storeid
       LEFT JOIN admin a ON a.admin_id = u.user_id
      WHERE e.employee_id = $1`,
    [userId],
  )
  return rows[0] ?? null
}

async function getMemberById(client, userId) {
  const { rows } = await client.query(
    `SELECT u.user_id, u.loginid, u.name, u.email, u.status,
            c.phone, c.sand_coin, c.registered_at,
            (SELECT COUNT(*)::int FROM orders o WHERE o.customer_id = c.customer_id) AS order_count
       FROM customer c
       JOIN users u ON u.user_id = c.customer_id
      WHERE c.customer_id = $1`,
    [userId],
  )
  if (!rows.length) return null
  return {
    ...rows[0],
    sand_coin: Number(rows[0].sand_coin),
    order_count: Number(rows[0].order_count),
  }
}

// =====================================================================
// 員工帳號管理（AMS-F-006、WMBS-F-019、BR-002、BR-021）
// =====================================================================

// GET /api/admin/employees：員工列表（含角色、倉庫、狀態、搜尋與篩選）
employeesRouter.get('/', async (req, res) => {
  const keyword = optionalQuery(req.query, 'keyword')
  const role = optionalQuery(req.query, 'role')
  const status = optionalQuery(req.query, 'status')
  const storeRaw = optionalQuery(req.query, 'storeid')

  if (role !== null && !FILTER_ROLES.includes(role)) {
    throw new HttpError(400, '角色篩選格式錯誤')
  }
  if (status !== null && !EMPLOYEE_STATUSES.includes(status)) {
    throw new HttpError(400, '狀態篩選格式錯誤')
  }
  const storeid = storeRaw !== null ? parseId(storeRaw, '倉庫編號') : null

  const conditions = []
  const params = []

  if (keyword) {
    params.push(likePattern(keyword))
    const p = `$${params.length}`
    conditions.push(`(u.loginid ILIKE ${p} ESCAPE '\\' OR u.name ILIKE ${p} ESCAPE '\\' OR u.email ILIKE ${p} ESCAPE '\\')`)
  }
  if (role) {
    params.push(role)
    conditions.push(`EXISTS (SELECT 1 FROM v_user_roles r WHERE r.user_id = u.user_id AND r.role = $${params.length})`)
  }
  if (status) {
    params.push(status)
    conditions.push(`u.status = $${params.length}`)
  }
  if (storeid !== null) {
    params.push(storeid)
    conditions.push(`e.storeid = $${params.length}`)
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''

  const [empRes, whRes] = await Promise.all([
    pool.query(
      `SELECT u.user_id, u.loginid, u.name, u.email, u.status,
              e.storeid, w.name AS store_name,
              (a.admin_id IS NOT NULL) AS is_admin,
              ARRAY(SELECT r.role FROM v_user_roles r WHERE r.user_id = u.user_id ORDER BY r.role) AS roles
         FROM employee e
         JOIN users u ON u.user_id = e.employee_id
         LEFT JOIN warehouse w ON w.storeid = e.storeid
         LEFT JOIN admin a ON a.admin_id = u.user_id
         ${where}
        ORDER BY u.user_id ASC`,
      params,
    ),
    pool.query('SELECT storeid, name, status FROM warehouse ORDER BY storeid ASC'),
  ])

  res.json({ employees: empRes.rows, warehouses: whRes.rows })
})

// POST /api/admin/employees：建立員工帳號
employeesRouter.post('/', async (req, res) => {
  const fields = parseFields(req.body, { loginid: LOGINID, name: NAME, email: EMAIL })
  const password = validatePassword(req.body?.password)
  const roles = parseEmployeeRoles(req.body?.roles)
  const storeid = parseStoreId(req.body?.storeid, roles.includes('warehouse'))
  const email = fields.email.toLowerCase()
  const passwordHash = await bcrypt.hash(password, BCRYPT_COST)

  let employee
  try {
    employee = await withTransaction(async (client) => {
      await assertWarehouseExists(client, storeid)
      const { rows } = await client.query(
        `INSERT INTO users (loginid, password_hash, name, email, status)
         VALUES ($1, $2, $3, $4, 'active')
         RETURNING user_id`,
        [fields.loginid, passwordHash, fields.name, email],
      )
      const userId = rows[0].user_id
      await client.query('INSERT INTO employee (employee_id, storeid) VALUES ($1, $2)', [userId, storeid])
      for (const role of roles) {
        await client.query('INSERT INTO employee_role (employee_id, role) VALUES ($1, $2)', [userId, role])
      }
      return getEmployeeById(client, userId)
    })
  } catch (err) {
    const message = err.code === '23505' && DUPLICATE_MESSAGES[err.constraint]
    if (message) throw new HttpError(409, message)
    throw err
  }

  res.status(201).json(employee)
})

// PATCH /api/admin/employees/:id：更新員工姓名、Email、角色與所屬倉庫
employeesRouter.patch('/:id', async (req, res) => {
  const userId = parseId(req.params.id, '員工編號')
  const fields = parseFields(req.body, { name: NAME, email: EMAIL })
  const email = fields.email.toLowerCase()

  let updated
  try {
    updated = await withTransaction(async (client) => {
      const existing = await getEmployeeById(client, userId)
      if (!existing) throw new HttpError(404, '找不到員工帳號')

      const roles = parseEmployeeRoles(req.body?.roles, { allowEmpty: existing.is_admin })
      const storeid = parseStoreId(req.body?.storeid, roles.includes('warehouse'))
      await assertWarehouseExists(client, storeid)

      await client.query('UPDATE users SET name = $1, email = $2 WHERE user_id = $3', [fields.name, email, userId])
      await client.query('UPDATE employee SET storeid = $1 WHERE employee_id = $2', [storeid, userId])
      await client.query('DELETE FROM employee_role WHERE employee_id = $1', [userId])
      for (const role of roles) {
        await client.query('INSERT INTO employee_role (employee_id, role) VALUES ($1, $2)', [userId, role])
      }
      return getEmployeeById(client, userId)
    })
  } catch (err) {
    const message = err.code === '23505' && DUPLICATE_MESSAGES[err.constraint]
    if (message) throw new HttpError(409, message)
    throw err
  }

  res.json(updated)
})

// PATCH /api/admin/employees/:id/status：停用或啟用員工帳號（BR-021）
employeesRouter.patch('/:id/status', async (req, res) => {
  const userId = parseId(req.params.id, '員工編號')
  const status = req.body?.status
  if (typeof status !== 'string' || !EMPLOYEE_STATUSES.includes(status)) {
    throw new HttpError(400, '帳號狀態僅能為 active 或 disabled')
  }
  if (userId === req.user.user_id && status === 'disabled') {
    throw new HttpError(400, '不可停用目前登入的帳號')
  }

  const existing = await getEmployeeById(pool, userId)
  if (!existing) throw new HttpError(404, '找不到員工帳號')

  await pool.query('UPDATE users SET status = $1 WHERE user_id = $2', [status, userId])
  const updated = await getEmployeeById(pool, userId)
  res.json(updated)
})

// =====================================================================
// 會員帳號管理（AMS-F-007、BR-021）
// =====================================================================

// GET /api/admin/members：會員列表（含狀態、沙幣餘額、關鍵字搜尋）
membersRouter.get('/', async (req, res) => {
  const keyword = optionalQuery(req.query, 'keyword')
  const status = optionalQuery(req.query, 'status')

  if (status !== null && !MEMBER_STATUSES.includes(status)) {
    throw new HttpError(400, '會員狀態篩選格式錯誤')
  }

  const conditions = []
  const params = []

  if (keyword) {
    params.push(likePattern(keyword))
    const p = `$${params.length}`
    conditions.push(
      `(u.loginid ILIKE ${p} ESCAPE '\\' OR u.name ILIKE ${p} ESCAPE '\\' OR u.email ILIKE ${p} ESCAPE '\\' OR c.phone ILIKE ${p} ESCAPE '\\')`,
    )
  }
  if (status) {
    params.push(status)
    conditions.push(`u.status = $${params.length}`)
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''

  const { rows } = await pool.query(
    `SELECT u.user_id, u.loginid, u.name, u.email, u.status,
            c.phone, c.sand_coin, c.registered_at,
            (SELECT COUNT(*)::int FROM orders o WHERE o.customer_id = c.customer_id) AS order_count
       FROM customer c
       JOIN users u ON u.user_id = c.customer_id
       ${where}
      ORDER BY c.registered_at DESC, u.user_id DESC`,
    params,
  )

  res.json({
    members: rows.map((r) => ({
      ...r,
      sand_coin: Number(r.sand_coin),
      order_count: Number(r.order_count),
    })),
  })
})

// PATCH /api/admin/members/:id/status：停權或恢復會員帳號（BR-021）
membersRouter.patch('/:id/status', async (req, res) => {
  const userId = parseId(req.params.id, '會員編號')
  const status = req.body?.status
  if (typeof status !== 'string' || !MEMBER_TOGGLE_STATUSES.includes(status)) {
    throw new HttpError(400, '會員狀態僅能為 active 或 suspended')
  }

  const existing = await getMemberById(pool, userId)
  if (!existing) throw new HttpError(404, '找不到會員帳號')

  await pool.query('UPDATE users SET status = $1 WHERE user_id = $2', [status, userId])
  const updated = await getMemberById(pool, userId)
  res.json(updated)
})
