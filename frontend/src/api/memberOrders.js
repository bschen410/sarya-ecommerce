import { api } from './client'

export function fetchMemberOrders(query) {
  return api.get('/me/orders', { query })
}

export function fetchMemberOrder(id) {
  return api.get(`/me/orders/${encodeURIComponent(id)}`)
}

export function cancelMemberOrder(id) {
  return api.post(`/me/orders/${encodeURIComponent(id)}/cancel`)
}
