import { api } from './client'

export function fetchAdminProducts(query) {
  return api.get('/admin/products', { query })
}

export function fetchAdminProduct(id) {
  return api.get(`/admin/products/${encodeURIComponent(id)}`)
}

export function createAdminProduct(payload) {
  return api.post('/admin/products', payload)
}

export function updateAdminProduct(id, payload) {
  return api.put(`/admin/products/${encodeURIComponent(id)}`, payload)
}

export function patchAdminProduct(id, payload) {
  return api.patch(`/admin/products/${encodeURIComponent(id)}`, payload)
}

export function deleteAdminProduct(id) {
  return api.delete(`/admin/products/${encodeURIComponent(id)}`)
}
