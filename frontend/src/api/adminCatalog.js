import { api } from './client'

// ---------- 分類維護 ----------
export function fetchAdminCategories() {
  return api.get('/admin/catalog/categories')
}

export function createAdminCategory(payload) {
  return api.post('/admin/catalog/categories', payload)
}

export function updateAdminCategory(code, payload) {
  return api.patch(`/admin/catalog/categories/${encodeURIComponent(code)}`, payload)
}

export function deleteAdminCategory(code) {
  return api.delete(`/admin/catalog/categories/${encodeURIComponent(code)}`)
}

// ---------- 品牌維護 ----------
export function fetchAdminBrands() {
  return api.get('/admin/catalog/brands')
}

export function createAdminBrand(payload) {
  return api.post('/admin/catalog/brands', payload)
}

export function renameAdminBrand(name, newName) {
  return api.patch(`/admin/catalog/brands/${encodeURIComponent(name)}`, { new_name: newName })
}

export function deleteAdminBrand(name) {
  return api.delete(`/admin/catalog/brands/${encodeURIComponent(name)}`)
}

// ---------- 規格欄位維護 ----------
export function fetchAdminSpecFields(query) {
  return api.get('/admin/catalog/spec-fields', { query })
}

export function createAdminSpecField(payload) {
  return api.post('/admin/catalog/spec-fields', payload)
}

export function updateAdminSpecField(id, payload) {
  return api.patch(`/admin/catalog/spec-fields/${encodeURIComponent(id)}`, payload)
}

export function deleteAdminSpecField(id, { force = false } = {}) {
  return api.delete(`/admin/catalog/spec-fields/${encodeURIComponent(id)}`, {
    query: force ? { force: 'true' } : undefined,
  })
}
