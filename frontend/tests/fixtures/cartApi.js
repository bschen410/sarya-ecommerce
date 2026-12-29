// 模擬購物車 API，回應格式與 backend/src/routes/cart.js 相同；商品資料沿用 productApi.js
import { vi } from 'vitest'
import { api } from '@/api/client'
import { mockProductApi, productRows } from './productApi'

export const discountRows = [
  { code: 'FREESHIP3000', type: 'shipping', description: '全站滿 NT$3,000 免運', threshold: 3000, rate: null },
  { code: 'SEASON90', type: 'seasonal', description: '年終慶：滿 NT$20,000 整筆 9 折', threshold: 20000, rate: 0.9 },
]

// quantities：{ 商品編號: 數量 }；issues：{ 商品編號: 不能結帳的原因 }
export function mockCartApi(quantities = {}, issues = {}) {
  vi.restoreAllMocks()
  const items = new Map(Object.entries(quantities).map(([id, qty]) => [Number(id), qty]))
  const cart = () => ({
    items: [...items].map(([id, quantity]) => ({
      ...productRows.find((p) => p.productid === id), quantity, issue: issues[id] ?? null,
    })),
    discounts: discountRows,
  })
  const idOf = (path) => Number(path.replace('/cart/items/', ''))

  const get = mockProductApi()
  const products = get.getMockImplementation()
  get.mockImplementation(async (path, options) => (path === '/cart' ? cart() : products(path, options)))
  vi.spyOn(api, 'post').mockImplementation(async (path, { productid, quantity }) => {
    items.set(productid, (items.get(productid) ?? 0) + quantity)
    return cart()
  })
  vi.spyOn(api, 'patch').mockImplementation(async (path, { quantity }) => {
    items.set(idOf(path), quantity)
    return cart()
  })
  vi.spyOn(api, 'delete').mockImplementation(async (path) => {
    items.delete(idOf(path))
    return cart()
  })
}
