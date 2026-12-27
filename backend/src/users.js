// 使用者查詢，供登入與 JWT 驗證共用。roles 取自 v_user_roles。
import { pool } from './db.js'

export async function findUserById(userId) {
  const { rows } = await pool.query(
    `SELECT u.user_id, u.loginid, u.name, u.status,
            ARRAY(SELECT r.role FROM v_user_roles r WHERE r.user_id = u.user_id ORDER BY r.role) AS roles
       FROM users u
      WHERE u.user_id = $1`,
    [userId],
  )
  return rows[0] ?? null
}

// 登入用。註冊的帳號不允許 @，因此含 @ 的一律視為 Email，不會同時對到兩個人
export async function findUserForLogin(loginidOrEmail) {
  const isEmail = loginidOrEmail.includes('@')
  const { rows } = await pool.query(
    `SELECT user_id, password_hash
       FROM users
      WHERE CASE WHEN $2 THEN lower(email) = lower($1) ELSE loginid = $1 END`,
    [loginidOrEmail, isEmail],
  )
  return rows[0] ?? null
}

// 回傳給前端的欄位，不含狀態與密碼雜湊
export function toPublicUser({ user_id, loginid, name, roles }) {
  return { user_id, loginid, name, roles }
}
