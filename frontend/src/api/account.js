// 會員中心 API：個人資料、修改密碼、收件地址維護、沙幣紀錄（AMS-F-004、DPS-F-005、WMBS-F-010）
import { api } from './client'

export const fetchProfile = () => api.get('/account/profile')
export const updateProfile = (form) => api.patch('/account/profile', form)
export const changePassword = (form) => api.patch('/account/password', form)
export const getAccountCoins = (query) => api.get('/account/coins', { query })

export const fetchAddresses = () => api.get('/addresses')
export const createAddress = (form) => api.post('/addresses', form)
export const updateAddress = (id, form) => api.patch(`/addresses/${encodeURIComponent(id)}`, form)
export const deleteAddress = (id) => api.delete(`/addresses/${encodeURIComponent(id)}`)
