import { api } from './client'

export function fetchAdminOrders(query) {
  return api.get('/admin/orders', { query })
}

export function fetchAdminOrder(id) {
  return api.get(`/admin/orders/${encodeURIComponent(id)}`)
}

export function updateAdminOrderStatus(id, status) {
  return api.patch(`/admin/orders/${encodeURIComponent(id)}/status`, { status })
}
