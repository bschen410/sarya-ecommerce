import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import CartView from '@/views/CartView.vue'
import { useCartStore } from '@/stores/cart'

function mountCart() {
  return mount(CartView, {
    global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
  })
}

describe('購物車示範頁', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('顯示示範商品，數量與勾選變更會更新摘要和導覽數量', async () => {
    const wrapper = mountCart()
    const cart = useCartStore()
    expect(cart.count).toBe(3)
    expect(wrapper.text()).toContain('NT$14,547')

    await wrapper.get('button[aria-label^="增加 AMD"]').trigger('click')
    expect(cart.count).toBe(4)
    expect(wrapper.text()).toContain('NT$21,837')

    await wrapper.get('input[aria-label^="選擇 AMD"]').setValue(false)
    expect(wrapper.text()).toContain('NT$7,257')
    expect(wrapper.text()).toContain('商品小計（2 件）')
  })

  it('可加入推薦商品、移除商品，清空後重新進入不會重設示範資料', async () => {
    const wrapper = mountCart()
    const cart = useCartStore()
    await wrapper.get('button[aria-label^="加入購物車：Kingston FURY Beast DDR5"]').trigger('click')
    expect(cart.count).toBe(4)
    expect(wrapper.text()).toContain('NT$17,837')

    for (const button of wrapper.findAll('button[aria-label^="移除 "]')) {
      await button.trigger('click')
    }
    expect(cart.count).toBe(0)
    expect(wrapper.text()).toContain('購物車目前沒有商品')
    wrapper.unmount()
    expect(mountCart().text()).toContain('購物車目前沒有商品')
  })

  it('可取消全選，未達免運時不將未知運費算進預估金額', async () => {
    const wrapper = mountCart()
    await wrapper.find('input[type="checkbox"]').setValue(false)
    expect(wrapper.text()).toContain('商品小計（0 件）')
    expect(wrapper.text()).toContain('結帳時計算')
    expect(wrapper.text()).toContain('預估商品金額')
    expect(wrapper.findAll('button').find((button) => button.text() === '前往結帳').attributes('disabled')).toBeDefined()
  })
})

describe('從商品頁加入的商品', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('不在示範資料中的商品也能顯示，價格以加入時的 API 資料為準', () => {
    const cart = useCartStore()
    cart.addItem(29, 1, { productid: 29, name: 'Lian Li UNI FAN', price: 2590, salePrice: null, promotion: 'ARGB 風扇買一送一' })
    cart.addItem(14, 1, { productid: 14, name: 'Radeon RX 9070 XT', price: 22990, salePrice: 20231, promotion: null })
    const text = mountCart().text()
    expect(text).toContain('Lian Li UNI FAN')
    expect(text).toContain('ARGB 風扇買一送一')
    expect(text).toContain('NT$20,231')
    expect(text).toContain('NT$22,821') // 2,590 + 20,231
  })
})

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
