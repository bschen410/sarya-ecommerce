import { beforeEach, describe, expect, it } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { createAppRouter } from '@/router'
import ProductDetailView from '@/views/ProductDetailView.vue'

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
})

describe('商品詳情頁麵包屑', () => {
  beforeEach(() => {
    window.scrollTo = () => {}
    setActivePinia(createPinia())
  })

  it('顯示商品分類並連回該分類的商品列表', async () => {
    const wrapper = await mountAt('/products/12')
    const links = wrapper.findAll('nav a')
    expect(links.map((a) => a.text())).toEqual(['首頁', '顯示卡'])
    expect(links[1].attributes('href')).toBe('/products?category=gpu')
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
    expect(text).not.toContain('折')
    expect(text).not.toContain('省')
  })
})
