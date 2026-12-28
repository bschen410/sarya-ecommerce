import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { api, ApiError } from '@/api/client'
import { createAppRouter } from '@/router'
import { useAuthStore } from '@/stores/auth'
import { useCartStore } from '@/stores/cart'
import StorefrontLayout from '@/layouts/StorefrontLayout.vue'
import CartView from '@/views/CartView.vue'
import { mockCartApi } from './fixtures/cartApi'

const MEMBER = { user_id: 6, name: '林小美', roles: ['customer'] }
const loginAs = (user) => useAuthStore().setSession('token', user)

async function mountCart(component = CartView) {
  const router = createAppRouter(createMemoryHistory())
  await router.push('/cart')
  const wrapper = mount(component, { global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}
const button = (wrapper, label) => wrapper.get(`button[aria-label^="${label}"]`)
async function click(wrapper, label) {
  await button(wrapper, label).trigger('click')
  await flushPromises()
}

beforeEach(() => {
  window.scrollTo = () => {}
  localStorage.clear()
  sessionStorage.clear()
  setActivePinia(createPinia())
})
afterEach(() => vi.restoreAllMocks())

describe('cart store', () => {
  it('登入後載入，登出後清空；員工與未登入不呼叫 API', async () => {
    mockCartApi({ 12: 2, 13: 1 })
    const cart = useCartStore()
    expect(cart.status).toBe('idle')
    loginAs({ user_id: 2, name: '王小明', roles: ['sales'] })
    await flushPromises()
    expect(api.get).not.toHaveBeenCalled()

    loginAs(MEMBER)
    await flushPromises()
    expect(cart.count).toBe(3)
    expect(cart.qtyOf(12)).toBe(2)
    expect(cart.qtyOf(99)).toBe(0)

    useAuthStore().logout()
    expect(cart.count).toBe(0)
    expect(cart.status).toBe('idle')
  })

  it('登出後才收到的回應會被忽略，不會顯示前一位會員的購物車', async () => {
    mockCartApi({ 12: 2 })
    const cart = useCartStore()
    loginAs(MEMBER)
    useAuthStore().logout()
    await flushPromises()
    expect(cart.items).toEqual([])
    expect(cart.status).toBe('idle')
  })

  it('較早送出的查詢較晚回來時，不會蓋掉加入商品後的內容', async () => {
    mockCartApi()
    let respond
    api.get.mockImplementationOnce(() => new Promise((resolve) => { respond = resolve }))
    const cart = useCartStore()
    loginAs(MEMBER)
    await cart.addItem(12, 1)
    respond({ items: [], discounts: [] })
    await flushPromises()
    expect(cart.count).toBe(1)
  })
})

describe('購物車頁（WMBS-N-105）', () => {
  it('未登入導向登入頁，員工不能進入', async () => {
    const router = createAppRouter(createMemoryHistory())
    await router.push('/cart')
    expect(router.currentRoute.value.fullPath).toBe('/login?redirect=/cart')
    loginAs({ user_id: 2, name: '王小明', roles: ['sales'] })
    await router.push('/cart')
    expect(router.currentRoute.value.name).toBe('forbidden')
  })

  it('顯示價格、特價與贈品，修改數量和勾選會更新摘要與頁首數量', async () => {
    mockCartApi({ 14: 1, 29: 1 })
    loginAs(MEMBER)
    const wrapper = await mountCart(StorefrontLayout)
    await vi.waitFor(() => expect(wrapper.text()).toContain('NT$22,821')) // 特價 20,231 + 2,590
    expect(wrapper.text()).toContain('NT$22,990') // 原價
    expect(wrapper.text()).toContain('ARGB 風扇買一送一')
    expect(wrapper.text()).toContain('另贈 1 件')
    expect(wrapper.get('a[aria-label="購物車"]').text()).toBe('2')

    await click(wrapper, '增加 Lian Li')
    expect(api.patch).toHaveBeenCalledWith('/cart/items/29', { quantity: 2 })
    expect(wrapper.get('a[aria-label="購物車"]').text()).toBe('3')
    expect(wrapper.text()).toContain('NT$25,411')
    expect(wrapper.text()).toContain('另贈 2 件')

    await wrapper.get('input[aria-label^="選擇 GIGABYTE"]').setValue(false)
    expect(wrapper.text()).toContain('商品小計（2 件）NT$5,180')
  })

  it('依進行中的活動提示免運與季節折扣門檻', async () => {
    mockCartApi({ 29: 1 })
    loginAs(MEMBER)
    const wrapper = await mountCart()
    expect(wrapper.text()).toContain('再買 NT$410 可享免運，再買 NT$17,410 可享 SEASON90 整筆 9 折')
    expect(wrapper.text()).toContain('運費結帳時計算')
    await click(wrapper, '增加 Lian Li')
    expect(wrapper.text()).toContain('已達免運門檻')
    expect(wrapper.text()).toContain('運費免運')
  })

  it('下架、庫存不足的商品標示原因，不能勾選也不計入小計', async () => {
    mockCartApi({ 1: 5, 12: 1, 13: 1 }, { 1: 'insufficient_stock', 12: 'off_shelf' })
    loginAs(MEMBER)
    const wrapper = await mountCart()
    expect(wrapper.text()).toContain('庫存不足，請減少數量')
    expect(wrapper.text()).toContain('已下架，請移除')
    expect(wrapper.text()).toContain('商品小計（1 件）NT$15,490')
    expect(wrapper.get('input[aria-label^="選擇 AMD"]').attributes('disabled')).toBeDefined()
    expect(button(wrapper, '減少 ASUS').attributes('disabled')).toBeDefined()

    await click(wrapper, '減少 AMD') // 可售 3 件，直接降到 3
    expect(api.patch).toHaveBeenCalledWith('/cart/items/1', { quantity: 3 })
  })

  it('數量達可購買上限時不能再增加', async () => {
    mockCartApi({ 29: 20 })
    loginAs(MEMBER)
    expect(button(await mountCart(), '增加 Lian Li').attributes('disabled')).toBeDefined()
  })

  it('修改失敗時顯示後端訊息並重新載入', async () => {
    mockCartApi({ 13: 1 })
    loginAs(MEMBER)
    const wrapper = await mountCart()
    api.patch.mockRejectedValueOnce(new ApiError(409, '', { message: '超過可售數量，請減少購買數量' }))
    api.get.mockClear()
    await click(wrapper, '增加 MSI')
    expect(wrapper.get('[role="alert"]').text()).toBe('超過可售數量，請減少購買數量')
    expect(api.get).toHaveBeenCalledWith('/cart')
    expect(button(wrapper, '增加 MSI').attributes('disabled')).toBeUndefined()
  })

  it('推薦購物車沒有的零組件，加入後預設勾選；移除全部後顯示空購物車', async () => {
    mockCartApi({ 1: 1 })
    loginAs(MEMBER)
    api.get.mockImplementation(((original) => async (path, options) => {
      if (path !== '/products') return original(path, options)
      expect(options.query).toEqual({ category: 'components', in_stock: true })
      return original(path, {}) // 假資料沒有分類階層，直接回傳全部
    })(api.get.getMockImplementation()))
    const wrapper = await mountCart()
    const names = wrapper.findAll('section section li [title]').map((p) => p.text())
    expect(names.some((name) => name.includes('9800X3D'))).toBe(false) // 購物車已有 CPU
    expect(names.filter((name) => name.includes('顯示卡'))).toHaveLength(1) // 每個分類一項
    expect(names.some((name) => name.includes('LG'))).toBe(false) // 缺貨

    await click(wrapper, '加入購物車：Lian Li')
    expect(wrapper.text()).toContain('商品小計（2 件）NT$18,580')
    await click(wrapper, '移除 AMD')
    await click(wrapper, '移除 Lian Li')
    expect(wrapper.text()).toContain('購物車目前沒有商品')
  })

  it('載入失敗時可以重新載入', async () => {
    mockCartApi({ 13: 1 })
    api.get.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    loginAs(MEMBER)
    useCartStore()
    await flushPromises()
    api.get.mockRejectedValueOnce(new TypeError('Failed to fetch')) // 進入頁面時的 load
    const wrapper = await mountCart()
    await vi.waitFor(() => expect(wrapper.findAll('button').some((b) => b.text() === '重新載入')).toBe(true))
    await wrapper.findAll('button').find((b) => b.text() === '重新載入').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('MSI GeForce RTX 5060 Ti')
  })
})
