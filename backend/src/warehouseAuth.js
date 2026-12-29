// 倉管所屬倉庫查詢與權限驗證（WMBS-N-503），供庫存查詢、進貨、出貨、盤點等 WMS 路由共用。
// 管理員（admin）可存取全部倉庫；倉管人員（warehouse）只能存取 employee.storeid 指定的倉庫。
import { pool } from './db.js'
import { HttpError } from './errors.js'

export function isAdminUser(user) {
  return Boolean(user?.roles?.includes('admin'))
}

/**
 * 查詢目前使用者的倉庫存取範圍。
 * 管理員回傳 { isAdmin: true, storeid: null }；
 * 倉管人員回傳 { isAdmin: false, storeid: <number> }，若未指派倉庫則回 403。
 */
export async function getWarehouseScope(user, client = pool) {
  if (isAdminUser(user)) {
    return { isAdmin: true, storeid: null }
  }

  const { rows } = await client.query(
    'SELECT storeid FROM employee WHERE employee_id = $1',
    [user.user_id],
  )
  const storeid = rows[0]?.storeid
  if (storeid === null || storeid === undefined) {
    throw new HttpError(403, '您的帳號尚未指派所屬倉庫，請聯絡系統管理員')
  }

  return { isAdmin: false, storeid: Number(storeid) }
}

/**
 * 驗證使用者是否有權限存取指定倉庫；倉管跨倉時回 403。
 */
export async function assertWarehouseAccess(user, targetStoreid, client = pool) {
  const scope = await getWarehouseScope(user, client)
  if (!scope.isAdmin && scope.storeid !== Number(targetStoreid)) {
    throw new HttpError(403, '倉管人員僅能查詢或操作所屬倉庫的資料')
  }
  return scope
}

/**
 * 解析列表查詢的 storeid 篩選條件：
 * - 管理員：回傳 requestedStoreid（可為 null 表示全部倉庫）
 * - 倉管人員：若指定其他倉庫回 403，否則固定回傳所屬倉庫 storeid
 */
export async function resolveStoreidFilter(user, requestedStoreid, client = pool) {
  const scope = await getWarehouseScope(user, client)
  if (scope.isAdmin) {
    return { ...scope, effectiveStoreid: requestedStoreid }
  }
  if (requestedStoreid !== null && requestedStoreid !== scope.storeid) {
    throw new HttpError(403, '倉管人員僅能查詢或操作所屬倉庫的資料')
  }
  return { ...scope, effectiveStoreid: scope.storeid }
}
