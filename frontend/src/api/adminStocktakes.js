import { api } from './client'

export function fetchAdminStocktakes(query) {
  return api.get('/admin/stocktakes', { query })
}

export function fetchAdminStocktakeDetail(stocktakeId) {
  return api.get(`/admin/stocktakes/${stocktakeId}`)
}

export function createAdminStocktake(payload) {
  return api.post('/admin/stocktakes', payload)
}

export function approveAdminStocktake(stocktakeId) {
  return api.post(`/admin/stocktakes/${stocktakeId}/approve`)
}

export function rejectAdminStocktake(stocktakeId) {
  return api.post(`/admin/stocktakes/${stocktakeId}/reject`)
}
