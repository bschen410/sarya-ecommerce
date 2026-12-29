import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { createAppRouter } from '@/router'
import ProductDetailView from '@/views/ProductDetailView.vue'
import StorefrontLayout from '@/layouts/StorefrontLayout.vue'
import { useAuthStore } from '@/stores/auth'
import { useCartStore } from '@/stores/cart'
import { useCatalogStore } from '@/stores/catalog'
import { api, ApiError } from '@/api/client'
import { mockCartApi } from './fixtures/cartApi'
import { mockProductApi } from './fixtures/productApi'

beforeEach(() => {
  mockCartApi()
})
afterEach(() => vi.restoreAllMocks())

async function mountAt(path) {
  const router = createAppRouter(createMemoryHistory())
  await router.push(path)
  const wrapper = mount(ProductDetailView, { global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}

describe('商品詳情頁', () => {
  beforeEach(() => {
    window.scrollTo = () => {}
    setActivePinia(createPinia())
  })

  it('依網址 id 顯示對應商品', async () => {
    const wrapper = await mountAt('/products/12')
    expect(wrapper.find('h1').text()).toBe('ASUS TUF Gaming GeForce RTX 5070 Ti 16GB 顯示卡')
  })

  it('id 不存在時顯示商品不存在', async () => {
    const wrapper = await mountAt('/products/9999')
    expect(wrapper.text()).toContain('商品不存在')
  })

  it('id 不是數字時顯示商品不存在', async () => {
    const wrapper = await mountAt('/products/abc')
    expect(wrapper.text()).toContain('商品不存在')
  })

  it('載入完成前顯示載入中', async () => {
    const router = createAppRouter(createMemoryHistory())
    await router.push('/products/12')
    const wrapper = mount(ProductDetailView, { global: { plugins: [router] } })
    expect(wrapper.text()).toContain('載入中')
    await flushPromises()
    expect(wrapper.text()).not.toContain('載入中')
  })

  it('伺服器錯誤時顯示載入失敗而不是商品不存在，可以重新載入', async () => {
    api.get.mockRejectedValueOnce(new ApiError(500, '伺服器發生錯誤'))
    const wrapper = await mountAt('/products/12')
    expect(wrapper.text()).toContain('商品載入失敗')
    expect(wrapper.text()).not.toContain('商品不存在')
    await wrapper.findAll('button').find((b) => b.text() === '重新載入').trigger('click')
    await flushPromises()
    expect(wrapper.find('h1').text()).toContain('RTX 5070 Ti')
  })
})

describe('商品詳情頁麵包屑', () => {
  beforeEach(() => {
    window.scrollTo = () => {}
    setActivePinia(createPinia())
  })

  it('顯示各層分類並連回該分類的商品列表', async () => {
    await useCatalogStore().fetchCategories()
    const wrapper = await mountAt('/products/12')
    const links = wrapper.findAll('nav a')
    expect(links.map((a) => a.text())).toEqual(['首頁', '電腦零組件', '顯示卡'])
    expect(links[1].attributes('href')).toBe('/products?category=components')
    expect(links[2].attributes('href')).toBe('/products?category=gpu')
  })
})

describe('商品詳情頁主圖', () => {
  beforeEach(() => {
    window.scrollTo = () => {}
    setActivePinia(createPinia())
  })

  it('商品沒有圖片時顯示佔位圖示，不產生壞掉的 <img>', async () => {
    const wrapper = await mountAt('/products/12')
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.find('svg').exists()).toBe(true)
  })
})

describe('商品詳情頁價格', () => {
  beforeEach(() => {
    window.scrollTo = () => {}
    setActivePinia(createPinia())
  })

  it('特價商品顯示特價、原價、省下金額與折數', async () => {
    const wrapper = await mountAt('/products/12') // 29990 → 26391
    const text = wrapper.text()
    expect(text).toContain('NT$26,391')
    expect(text).toContain('NT$29,990')
    expect(text).toContain('省 NT$3,599')
    expect(text).toContain('限時 88 折')
  })

  it('沒有特價只顯示售價，不顯示折扣', async () => {
    const wrapper = await mountAt('/products/13') // 15490，無特價
    const text = wrapper.text()
    expect(text).toContain('NT$15,490')
    expect(text).not.toContain('限時')
    expect(text).not.toContain('省 NT$')
  })

  it('買一送一顯示活動說明，售價維持原價', async () => {
    const text = (await mountAt('/products/29')).text()
    expect(text).toContain('NT$2,590')
    expect(text).toContain('ARGB 風扇買一送一')
    expect(text).not.toContain('省 NT$')
  })
})

describe('商品詳情頁購買', () => {
  beforeEach(() => {
    window.scrollTo = () => {}
    localStorage.clear()
    setActivePinia(createPinia())
  })

  const buttonByText = (wrapper, text) => wrapper.findAll('button').find((b) => b.text() === text)

  it('未登入按加入購物車導向登入頁，登入後回到本頁', async () => {
    const wrapper = await mountAt('/products/12')
    await buttonByText(wrapper, '加入購物車').trigger('click')
    // 登入頁是延遲載入，要等動態 import 完成路由才會切換
    await vi.waitFor(() => expect(wrapper.vm.$router.currentRoute.value.name).toBe('login'))
    const route = wrapper.vm.$router.currentRoute.value
    expect(route.query.redirect).toBe('/products/12')
    expect(useCartStore().count).toBe(0)
  })

  it('會員加入購物車後數量重設為 1 並顯示提示', async () => {
    useAuthStore().setSession('token', { user_id: 1, name: 'test', roles: ['customer'] })
    const wrapper = await mountAt('/products/12')
    await wrapper.findAll('button').find((b) => b.attributes('aria-label') === '增加數量').trigger('click')
    await buttonByText(wrapper, '加入購物車').trigger('click')
    await flushPromises()
    expect(api.post).toHaveBeenCalledWith('/cart/items', { productid: 12, quantity: 2 })
    expect(useCartStore().qtyOf(12)).toBe(2)
    expect(wrapper.find('input').element.value).toBe('1')
    expect(wrapper.text()).toContain('已加入購物車')
  })

  it('員工帳號不能加入購物車', async () => {
    useAuthStore().setSession('token', { user_id: 2, name: 'sales', roles: ['sales'] })
    const wrapper = await mountAt('/products/12')
    await buttonByText(wrapper, '加入購物車').trigger('click')
    expect(useCartStore().count).toBe(0)
    expect(wrapper.text()).toContain('只有會員帳號可以購物')
  })

  it('購物車已有全部可售數量時不能再加入', async () => {
    useAuthStore().setSession('token', { user_id: 1, name: 'test', roles: ['customer'] })
    mockCartApi({ 1: 3 }) // 商品 1 可售 3 件
    const wrapper = await mountAt('/products/1')
    expect(buttonByText(wrapper, '加入購物車').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('購物車裡已有全部可售數量')
  })

  it('買一送一的數量上限為可售數量的一半', async () => {
    const wrapper = await mountAt('/products/29') // 可售 40 件
    await wrapper.find('input').setValue(99)
    expect(wrapper.find('input').element.value).toBe('20')
  })

  it('加入失敗時顯示後端訊息，不顯示已加入', async () => {
    useAuthStore().setSession('token', { user_id: 1, name: 'test', roles: ['customer'] })
    const wrapper = await mountAt('/products/12')
    api.post.mockRejectedValueOnce(new ApiError(409, '', { message: '超過可售數量，請減少購買數量' }))
    await buttonByText(wrapper, '直接購買').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('超過可售數量，請減少購買數量')
    expect(wrapper.text()).not.toContain('已加入購物車')
    expect(wrapper.vm.$router.currentRoute.value.name).toBe('product-detail')
  })

  it.each([
    [12, '現貨'],
    [1, '少量'],
    [31, '缺貨'],
  ])('商品 %i 的可售狀態為%s（PCS-F-004）', async (id, label) => {
    const wrapper = await mountAt(`/products/${id}`)
    const shown = wrapper.findAll('p').map((p) => p.text()).filter((t) => ['現貨', '少量', '缺貨'].includes(t))
    expect(shown[0]).toBe(label)
  })

  it('缺貨商品顯示缺貨並停用購買按鈕', async () => {
    const wrapper = await mountAt('/products/31')
    expect(wrapper.text()).toContain('缺貨')
    expect(buttonByText(wrapper, '加入購物車').attributes('disabled')).toBeDefined()
    expect(buttonByText(wrapper, '直接購買').attributes('disabled')).toBeDefined()
  })
})

describe('商品詳情頁分頁', () => {
  beforeEach(() => {
    window.scrollTo = () => {}
    setActivePinia(createPinia())
  })

  const clickTab = (wrapper, label) => wrapper.findAll('[role="tab"]').find((t) => t.text() === label).trigger('click')

  it('預設顯示商品介紹', async () => {
    const wrapper = await mountAt('/products/12')
    expect(wrapper.find('[role="tabpanel"]').text()).toBe('軍規用料，三風扇散熱。')
  })

  it('規格分頁包含基本資料與分類規格', async () => {
    const wrapper = await mountAt('/products/12')
    await clickTab(wrapper, '規格')
    const rows = wrapper.findAll('[role="tabpanel"] dl > div').map((row) => [row.find('dt').text(), row.find('dd').text()])
    expect(rows).toEqual([
      ['品牌', 'ASUS'],
      ['型號', 'TUF-RTX5070TI-O16G-GAMING'],
      ['晶片', 'GeForce RTX 5070 Ti'],
      ['顯存容量', '16 GB'],
      ['建議電源', '750 W'],
      ['保固', '36 個月'],
      ['序號管理', '是'],
    ])
  })

  it('切到評價分頁時只顯示評價內容', async () => {
    const wrapper = await mountAt('/products/12')
    await clickTab(wrapper, '評價')
    expect(wrapper.find('[aria-selected="true"]').text()).toBe('評價')
    expect(wrapper.findAll('[role="tabpanel"]')).toHaveLength(1)
    expect(wrapper.text()).toContain('目前還沒有評價')
  })

  it('有評價時顯示平均評分與評價列表，內容會跳脫', async () => {
    api.get.mockRestore()
    mockProductApi({
      detail: {
        avg_rating: 4,
        review_count: 1,
        reviews: [{ review_id: 1, rating: 4, comment: '<b>很涼</b>', created_at: '2026-12-01T04:00:00.000Z' }],
      },
    })
    const wrapper = await mountAt('/products/12')
    expect(wrapper.text()).toContain('★ 4.0')
    expect(wrapper.text()).toContain('1 則評價')
    await clickTab(wrapper, '評價')
    const panel = wrapper.find('[role="tabpanel"]')
    expect(panel.text()).toContain('★★★★☆')
    expect(panel.text()).toContain('<b>很涼</b>')
    expect(panel.find('b').exists()).toBe(false)
  })
})

describe('商品詳情頁購物資訊', () => {
  beforeEach(() => {
    window.scrollTo = () => {}
    setActivePinia(createPinia())
  })

  it('顯示保固、配送與付款方式', async () => {
    const wrapper = await mountAt('/products/12')
    const text = wrapper.text()
    expect(text).toContain('36 個月')
    expect(text).toContain('宅配、超商取貨')
    expect(text).toContain('信用卡、ATM 轉帳')
  })
})

describe('商品詳情頁同類商品', () => {
  beforeEach(() => {
    window.scrollTo = () => {}
    setActivePinia(createPinia())
  })

  it('顯示同分類的其他商品，不含自己', async () => {
    const wrapper = await mountAt('/products/12')
    const names = wrapper.findAll('section section li').map((li) => li.find('[title]').text())
    expect(names).toHaveLength(3)
    expect(names.every((n) => n.includes('顯示卡'))).toBe(true)
    expect(names).not.toContain('ASUS TUF Gaming GeForce RTX 5070 Ti 16GB 顯示卡')
  })

  it('從同類商品跳到另一個商品時，數量與分頁重設', async () => {
    const router = createAppRouter(createMemoryHistory())
    await router.push('/products/12')
    // 掛載整個前台版面，才會用到 RouterView 的 key；分類選單會呼叫 API，先換成空元件
    const wrapper = mount(StorefrontLayout, { global: { plugins: [router], stubs: { CategoryMenu: true } } })
    await vi.waitFor(() => expect(wrapper.find('h1').exists()).toBe(true))

    await wrapper.find('[aria-label="增加數量"]').trigger('click')
    await wrapper.findAll('[role="tab"]').find((t) => t.text() === '規格').trigger('click')
    expect(wrapper.find('[aria-label="數量"]').element.value).toBe('2')

    await wrapper.find('section section li a').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.params.id).not.toBe('12'))
    await flushPromises()
    expect(wrapper.find('[aria-label="數量"]').element.value).toBe('1')
    expect(wrapper.find('[aria-selected="true"]').text()).toBe('商品介紹')
  })
})
