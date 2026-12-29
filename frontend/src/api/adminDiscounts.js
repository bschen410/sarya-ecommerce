import { api } from './client'

export function fetchAdminDiscounts(query) {
  return api.get('/admin/discounts', { query })
}

export function createAdminDiscount(payload) {
  return api.post('/admin/discounts', payload)
}

export function updateAdminDiscount(code, payload) {
  return api.put(`/admin/discounts/${encodeURIComponent(code)}`, payload)
}

export function deleteAdminDiscount(code) {
  return api.delete(`/admin/discounts/${encodeURIComponent(code)}`)
}
