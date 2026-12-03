import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useCartStore } from '@/stores/cart'

describe('cart store', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('同一商品再加入時累加數量', () => {
    const cart = useCartStore()
    cart.addItem(12, 1)
    cart.addItem(12, 2)
    cart.addItem(13, 1)
    expect(cart.items).toEqual([
      { productid: 12, qty: 3 },
      { productid: 13, qty: 1 },
    ])
    expect(cart.count).toBe(4)
    expect(cart.qtyOf(12)).toBe(3)
    expect(cart.qtyOf(99)).toBe(0)
  })
})
