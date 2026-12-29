import { api } from './client'

export function fetchAdminWarehouses(query) {
  return api.get('/admin/warehouses', { query })
}

export function createAdminWarehouse(payload) {
  return api.post('/admin/warehouses', payload)
}

export function updateAdminWarehouse(storeid, payload) {
  return api.put(`/admin/warehouses/${storeid}`, payload)
}

export function patchAdminWarehouse(storeid, payload) {
  return api.patch(`/admin/warehouses/${storeid}`, payload)
}

export function deleteAdminWarehouse(storeid) {
  return api.delete(`/admin/warehouses/${storeid}`)
}

export function fetchAdminInventory(query) {
  return api.get('/admin/inventory', { query })
}

export function fetchProductInventoryDistribution(productid) {
  return api.get(`/admin/inventory/products/${productid}`)
}

export function fetchInventoryLogs(query) {
  return api.get('/admin/inventory/logs', { query })
}
