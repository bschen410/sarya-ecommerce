// 購物車 API。每支都回傳整台購物車，修改後不必再查一次。
import { api } from './client'
import { toProduct } from './products'

export function toCart({ items, discounts }) {
  return {
    items: items.map((row) => ({
      productid: row.productid,
      qty: row.quantity,
      issue: row.issue, // 不能結帳的原因：off_shelf / out_of_stock / insufficient_stock，可購買時為 null
      product: toProduct(row),
    })),
    discounts, // 進行中的免運與季節折扣：{ code, type, description, threshold, rate }
  }
}

export const fetchCart = async () => toCart(await api.get('/cart'))
export const addCartItem = async (productid, quantity) => toCart(await api.post('/cart/items', { productid, quantity }))
export const updateCartItem = async (productid, quantity) => toCart(await api.patch(`/cart/items/${productid}`, { quantity }))
export const removeCartItem = async (productid) => toCart(await api.delete(`/cart/items/${productid}`))
