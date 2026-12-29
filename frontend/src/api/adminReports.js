import { api } from './client'

export function fetchSalesReport(query) {
  return api.get('/admin/reports/sales', { query })
}
