import { api } from './client'

export function fetchPickingLists({ storeid, orderid } = {}) {
  return api.get('/admin/shipments/picking-lists', {
    query: { storeid, orderid },
  })
}

export function fetchShipments({ storeid, orderid, limit } = {}) {
  return api.get('/admin/shipments', {
    query: { storeid, orderid, limit },
  })
}

export function createShipment(payload) {
  return api.post('/admin/shipments', payload)
}
