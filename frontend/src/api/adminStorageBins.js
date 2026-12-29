import { api } from './client'

export function fetchAdminStorageBins(query) {
  return api.get('/admin/storage-bins', { query })
}

export function createAdminStorageBin(payload) {
  return api.post('/admin/storage-bins', payload)
}

export function updateAdminStorageBin(binId, payload) {
  return api.patch(`/admin/storage-bins/${binId}`, payload)
}

export function deleteAdminStorageBin(binId) {
  return api.delete(`/admin/storage-bins/${binId}`)
}

export function assignInventoryBin(payload) {
  return api.patch('/admin/storage-bins/inventory-bin', payload)
}
