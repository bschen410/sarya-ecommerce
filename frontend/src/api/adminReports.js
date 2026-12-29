import { api } from './client'

export function fetchSalesReport(query) {
  return api.get('/admin/reports/sales', { query })
}

export function getStockReport(params) {
  return api.get('/admin/reports/stock', { query: params })
}

export function getProductSalesReport(params) {
  return api.get('/admin/reports/products', { query: params })
}
