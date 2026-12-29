import { api } from './client'

export function fetchInboundMeta() {
  return api.get('/admin/inbound/meta')
}

export function fetchInboundRecords(query) {
  return api.get('/admin/inbound', { query })
}

export function createInboundRecord(payload) {
  return api.post('/admin/inbound', payload)
}

export function fetchSerialHistory(sn) {
  return api.get(`/admin/inbound/serials/${encodeURIComponent(sn.trim())}`)
}
