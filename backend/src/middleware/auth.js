// 登入驗證與角色權限（WMBS-N-502、WMBS-N-503），所有需要登入的 API 都用這裡的 middleware：
//   router.get('/', requireAuth, handler)            只要登入
//   router.get('/', requireRole('sales'), handler)   指定角色（已包含登入檢查）
// 通過後 req.user = { user_id, loginid, name, roles }。
// 會員只能存取自己的資料：查詢時用 req.user.user_id 當條件，不要相信前端傳來的會員編號。
import jwt from 'jsonwebtoken'
import { config } from '../config.js'
import { HttpError } from '../errors.js'
import { findUserById, toPublicUser } from '../users.js'

const STAFF_ROLES = ['admin', 'sales', 'warehouse']

export function signToken(userId) {
  return jwt.sign({}, config.jwt.secret, {
    algorithm: 'HS256',
    subject: String(userId),
    expiresIn: config.jwt.expiresIn,
  })
}

function verifyToken(token) {
  try {
    return jwt.verify(token, config.jwt.secret, { algorithms: ['HS256'] })
  } catch (err) {
    throw new HttpError(401, err.name === 'TokenExpiredError' ? '登入已逾時，請重新登入' : '登入狀態無效，請重新登入')
  }
}

export async function requireAuth(req, res, next) {
  const token = /^Bearer (\S+)$/i.exec(req.get('Authorization') ?? '')?.[1]
  if (!token) throw new HttpError(401, '請先登入')

  // 每次都查資料庫，停權或調整角色後立即生效，舊 token 不能繼續用（BR-021）
  const user = await findUserById(Number(verifyToken(token).sub))
  if (user?.status !== 'active') throw new HttpError(401, '登入狀態無效，請重新登入')

  req.user = toPublicUser(user)
  next()
}

// 管理員可使用全部後台功能，但不等於會員：requireRole('customer') 不會放行管理員
export function requireRole(...allowed) {
  const accepted = allowed.some((role) => STAFF_ROLES.includes(role)) ? [...allowed, 'admin'] : allowed
  return [
    requireAuth,
    (req, res, next) => {
      if (!req.user.roles.some((role) => accepted.includes(role))) throw new HttpError(403, '您沒有權限執行此操作')
      next()
    },
  ]
}
