// 結帳、訂單與收件地址 API。金額都由後端計算，前端只負責顯示。
import { api } from './client'

export const fetchAddresses = () => api.get('/addresses')
export const createAddress = (form) => api.post('/addresses', form)

// request：{ productids, ship_method, coin_used, discount_code }
export const previewCheckout = (request) => api.post('/checkout/preview', request)
// 另加 { address_id, payment_method, expected_total }；不可傳入信用卡資料
export const createOrder = (request) => api.post('/orders', request)
export const fetchOrder = (id) => api.get(`/orders/${encodeURIComponent(id)}`)
