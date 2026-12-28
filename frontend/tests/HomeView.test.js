import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { ApiError } from '@/api/client'
import { createAppRouter } from '@/router'
import { useAuthStore } from '@/stores/auth'
import { useCartStore } from '@/stores/cart'
import HomeView from '@/views/HomeView.vue'
import { mockProductApi } from './fixtures/productApi'

let router
let get

async function mountHome() {
  router = createAppRouter(createMemoryHistory())
  await router.push('/')
  const wrapper = mount(HomeView, { global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  window.scrollTo = () => {}
  setActivePinia(createPinia())
  get = mockProductApi()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('首頁（WMBS-N-101）', () => {
  it('顯示 Hero 區塊與主要區段，不包含多餘統計與底部特色列', async () => {
    const wrapper = await mountHome()
    expect(wrapper.find('h1').text()).toContain('把每一個零件')
    expect(wrapper.text()).toContain('SEASON90')
    expect(wrapper.text()).toContain('商品分類')
    expect(wrapper.text()).toContain('限時特價')
    expect(wrapper.text()).toContain('新品上架')
    expect(wrapper.text()).toContain('自己的電腦，自己配。')
    expect(wrapper.text()).not.toContain('上架商品')
    expect(wrapper.text()).not.toContain('物流中心')
    expect(wrapper.text()).not.toContain('滿 NT$3,000 免運')
  })

  it('Hero 右側輪播會自動切換商品並支援手動切換', async () => {
    vi.useFakeTimers()
    const wrapper = await mountHome()
    const carousel = wrapper.find('[aria-roledescription="carousel"]')
    expect(carousel.text()).toContain('RTX 5070 Ti')

    await vi.advanceTimersByTimeAsync(4000)
    expect(carousel.text()).toContain('RX 9070 XT')

    await carousel.find('button[aria-label="上一個商品"]').trigger('click')
    expect(carousel.text()).toContain('RTX 5070 Ti')
  })

  it('顯示 12 個商品分類並計算各分類商品數', async () => {
    const wrapper = await mountHome()
    const catSection = wrapper.findAll('section')[1]
    const tiles = catSection.findAll('li')
    expect(tiles).toHaveLength(12)
    const gpuTile = tiles.find((t) => t.text().includes('顯示卡'))
    expect(gpuTile.text()).toContain('4 項商品')
    const cpuTile = tiles.find((t) => t.text().includes('CPU'))
    expect(cpuTile.text()).toContain('1 項商品')
  })

  it('限時特價區塊顯示特價與買一送一商品、活動摘要與倒數', async () => {
    const wrapper = await mountHome()
    const saleSection = wrapper.findAll('section')[2]
    expect(saleSection.text()).toContain('88 折')
    expect(saleSection.text()).toContain('買一送一')
    expect(saleSection.text()).toContain('顯示卡限時特價 88 折')
    expect(saleSection.text()).toContain('ARGB 風扇買一送一')
    expect(saleSection.text()).toContain('最快結束')
  })

  it('新品上架區塊顯示新品標籤，且缺貨商品不可點快速加入', async () => {
    const wrapper = await mountHome()
    const newSection = wrapper.findAll('section')[3]
    expect(newSection.findAll('article')).toHaveLength(7)
    expect(newSection.text()).toContain('新品')
    const outOfStockBtn = newSection.find('button[aria-label*="27GR93U"]')
    expect(outOfStockBtn.attributes('disabled')).toBeDefined()
  })

  it('未登入時點擊快速加入會導向登入頁', async () => {
    const wrapper = await mountHome()
    const addBtn = wrapper.find('button[aria-label*="RTX 5070 Ti"]')
    await addBtn.trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('login'))
    expect(router.currentRoute.value.query.redirect).toBe('/')
  })

  it('會員登入後點擊快速加入會呼叫購物車 API', async () => {
    const auth = useAuthStore()
    auth.user = { user_id: 6, loginid: 'member01', name: '林小美', roles: ['customer'] }
    auth.token = 'test-token'
    const cart = useCartStore()
    const addSpy = vi.spyOn(cart, 'addItem').mockResolvedValue()

    const wrapper = await mountHome()
    const addBtn = wrapper.find('button[aria-label*="RTX 5070 Ti"]')
    await addBtn.trigger('click')
    await flushPromises()
    expect(addSpy).toHaveBeenCalledWith(12, 1)
  })

  it('載入失敗時顯示錯誤並可重新載入', async () => {
    get.mockImplementationOnce(async (path) => {
      if (path === '/categories') return []
      throw new ApiError(500, '伺服器錯誤')
    })
    get.mockImplementationOnce(async () => {
      throw new ApiError(500, '伺服器錯誤')
    })

    const wrapper = await mountHome()
    expect(wrapper.text()).toContain('商品載入失敗')
    await wrapper.find('button').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('RTX 5070 Ti')
  })
})
