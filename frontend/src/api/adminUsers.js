// 管理員帳號管理 API：員工帳號與會員管理（AMS-F-006、AMS-F-007、WMBS-F-019）
import { api } from './client'

export const fetchAdminEmployees = (query) => api.get('/admin/employees', { query })
export const createAdminEmployee = (payload) => api.post('/admin/employees', payload)
export const updateAdminEmployee = (id, payload) => api.patch(`/admin/employees/${encodeURIComponent(id)}`, payload)
export const updateAdminEmployeeStatus = (id, status) =>
  api.patch(`/admin/employees/${encodeURIComponent(id)}/status`, { status })

export const fetchAdminMembers = (query) => api.get('/admin/members', { query })
export const updateAdminMemberStatus = (id, status) =>
  api.patch(`/admin/members/${encodeURIComponent(id)}/status`, { status })
