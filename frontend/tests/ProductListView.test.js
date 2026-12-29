import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { ApiError } from '@/api/client'
import { createAppRouter } from '@/router'
import StorefrontLayout from '@/layouts/StorefrontLayout.vue'
import ProductListView from '@/views/ProductListView.vue'
import { useCatalogStore } from '@/stores/catalog'
import { mockProductApi } from './fixtures/productApi'

let router
let get

async function mountAt(path, component = ProductListView) {
  router = createAppRouter(createMemoryHistory())
  await router.push(path)
  const wrapper = mount(component, { global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}

const query = () => router.currentRoute.value.query
const lastRequest = () => get.mock.calls.filter(([path]) => path === '/products').at(-1)[1].query
const names = (wrapper) => wrapper.findAll('li [title]').map((el) => el.text())
const button = (wrapper, text) => wrapper.findAll('button').find((b) => b.text() === text)

beforeEach(() => {
  window.scrollTo = () => {}
  setActivePinia(createPinia())
  get = mockProductApi()
})
afterEach(() => vi.restoreAllMocks())

describe('商品列表頁', () => {
  it('顯示 API 的商品、特價、買一送一與可售狀態', async () => {
    const wrapper = await mountAt('/products')
    expect(wrapper.find('h1').text()).toBe('全部商品')
    expect(wrapper.text()).toContain('共 7 項商品')
    const card = (name) => wrapper.findAll('article').find((a) => a.text().includes(name)).text()
    expect(card('RTX 5070 Ti')).toContain('NT$26,391')
    expect(card('RX 9070 XT')).toContain('NT$20,231')
    expect(card('UNI FAN')).toContain('買一送一')
    expect(card('RTX 5070 Ti')).toContain('現貨')
    expect(card('9800X3D')).toContain('少量')
    expect(card('27GR93U')).toContain('缺貨')
  })

  it('標題使用 catalog store 的分類名稱', async () => {
    await useCatalogStore().fetchCategories()
    const wrapper = await mountAt('/products?category=gpu')
    expect(wrapper.find('h1').text()).toBe('顯示卡')
    expect(names(wrapper)).toHaveLength(4)
  })

  it('網址的篩選條件會送到 API 並還原到畫面', async () => {
    const wrapper = await mountAt(
      '/products?keyword=RTX&category=gpu&brand=ASUS&brand=MSI&min_price=100&max_price=30000&in_stock=true&sort=price_asc',
    )
    expect(lastRequest()).toEqual({
      keyword: 'RTX', category: 'gpu', brand: ['ASUS', 'MSI'], spec: undefined, min_price: '100', max_price: '30000', in_stock: 'true', sort: 'price_asc',
    })
    const checked = wrapper.findAll('input[type="checkbox"]').filter((i) => i.element.checked)
    expect(checked).toHaveLength(3) // ASUS、MSI、只顯示有庫存
    expect(wrapper.find('[aria-label="最低價"]').element.value).toBe('100')
    expect(wrapper.find('[aria-label="最高價"]').element.value).toBe('30000')
    expect(button(wrapper, '價格低到高').attributes('aria-pressed')).toBe('true')
  })

  it('勾選與取消品牌會更新網址，並保留其他條件', async () => {
    const wrapper = await mountAt('/products?category=gpu')
    await wrapper.find('input[value="MSI"]').setValue(true)
    await flushPromises()
    expect(query()).toEqual({ category: 'gpu', brand: ['MSI'] })
    expect(names(wrapper)).toEqual(['MSI GeForce RTX 5060 Ti VENTUS 2X 16G OC 顯示卡'])

    await wrapper.find('input[value="ASUS"]').setValue(true)
    await flushPromises()
    expect(query().brand).toEqual(['MSI', 'ASUS'])

    await wrapper.find('input[value="MSI"]').setValue(false)
    await flushPromises()
    await wrapper.find('input[value="ASUS"]').setValue(false)
    await flushPromises()
    expect(query().brand ?? []).toEqual([])
    expect(names(wrapper)).toHaveLength(4)
  })

  it('已勾選的品牌沒有符合的商品時仍可取消勾選', async () => {
    const wrapper = await mountAt('/products?category=gpu&brand=Apple')
    expect(wrapper.text()).toContain('沒有符合條件的商品')
    expect(wrapper.find('input[value="Apple"]').element.checked).toBe(true)
  })

  it('規格多選會更新網址、與品牌條件共同作用並可取消', async () => {
    const wrapper = await mountAt('/products?category=gpu&brand=ASUS')
    await wrapper.find('input[value="14:16"]').setValue(true)
    await flushPromises()
    expect(query()).toEqual({ category: 'gpu', brand: 'ASUS', spec: ['14:16'] })
    expect(names(wrapper)).toEqual(['ASUS TUF Gaming GeForce RTX 5070 Ti 16GB 顯示卡'])
    await wrapper.find('input[value="14:8"]').setValue(true)
    await flushPromises()
    expect(names(wrapper)).toHaveLength(2)
    await wrapper.find('input[value="15:750"]').setValue(true)
    await flushPromises()
    expect(names(wrapper)).toHaveLength(1)
    await wrapper.find('input[value="14:16"]').setValue(false)
    await flushPromises()
    expect(wrapper.text()).toContain('沒有符合條件的商品')
  })

  it('網址中的規格能還原，選項消失時仍可取消', async () => {
    const wrapper = await mountAt('/products?category=gpu&spec=14%3A16&spec=999%3Aold')
    expect(lastRequest().spec).toEqual(['14:16', '999:old'])
    expect(wrapper.find('input[value="14:16"]').element.checked).toBe(true)
    expect(wrapper.find('input[value="999:old"]').element.checked).toBe(true)
    await wrapper.find('input[value="999:old"]').setValue(false)
    await flushPromises()
    expect(query().spec).toEqual(['14:16'])
  })

  it('網址含空的規格參數時仍可顯示商品', async () => {
    const wrapper = await mountAt('/products?category=gpu&spec&spec=14%3A16')
    expect(wrapper.find('input[value="14:16"]').element.checked).toBe(true)
    expect(names(wrapper)).toHaveLength(3)
  })

  it('有庫存、排序與價格區間會更新網址', async () => {
    const wrapper = await mountAt('/products')
    await wrapper.findAll('label').find((l) => l.text() === '只顯示有庫存').find('input').setValue(true)
    await flushPromises()
    await button(wrapper, '價格高到低').trigger('click')
    await flushPromises()
    await wrapper.find('[aria-label="最低價"]').setValue('3000')
    await wrapper.find('aside form').trigger('submit')
    await flushPromises()
    expect(query()).toEqual({ in_stock: 'true', sort: 'price_desc', min_price: '3000' })

    await button(wrapper, '3,000 以下').trigger('click')
    await flushPromises()
    expect(query()).toEqual({ in_stock: 'true', sort: 'price_desc', max_price: '3000' })
  })

  it('最低價高於最高價時提示，不送出', async () => {
    const wrapper = await mountAt('/products')
    await wrapper.find('[aria-label="最低價"]').setValue('500')
    await wrapper.find('[aria-label="最高價"]').setValue('100')
    await wrapper.find('aside form').trigger('submit')
    await flushPromises()
    expect(wrapper.text()).toContain('最低價不可高於最高價')
    expect(query()).toEqual({})
  })

  it('載入中與載入失敗的畫面，失敗後可以重試', async () => {
    get.mockRejectedValueOnce(new ApiError(500, '伺服器發生錯誤'))
    router = createAppRouter(createMemoryHistory())
    await router.push('/products')
    const wrapper = mount(ProductListView, { global: { plugins: [router] } })
    expect(wrapper.text()).toContain('載入中')
    await flushPromises()
    expect(wrapper.text()).toContain('商品載入失敗')
    expect(wrapper.text()).not.toContain('沒有符合條件')
    await button(wrapper, '重新載入').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('共 7 項商品')
  })

  it('網址的條件不合法時顯示 API 的說明', async () => {
    get.mockRejectedValueOnce(new ApiError(400, 'min_price 必須是 0 以上的數字'))
    const wrapper = await mountAt('/products?min_price=abc')
    expect(wrapper.text()).toContain('min_price 必須是 0 以上的數字')
    expect(wrapper.text()).toContain('清除篩選條件')
  })

  it('較慢回來的舊結果不會蓋掉新結果', async () => {
    let resolveSlow
    get.mockImplementationOnce(() => new Promise((resolve) => (resolveSlow = resolve)))
    const wrapper = await mountAt('/products')
    await router.push('/products?category=gpu')
    await flushPromises()
    resolveSlow({ products: [], brands: [] })
    await flushPromises()
    expect(names(wrapper)).toHaveLength(4)
  })
})

describe('頁首搜尋框（SFCS-F-001）', () => {
  it('送出後以關鍵字搜尋全站，離開搜尋結果時清空', async () => {
    const wrapper = await mountAt('/products?category=gpu', StorefrontLayout)
    await vi.waitFor(() => expect(wrapper.find('h1').exists()).toBe(true))
    const input = wrapper.find('input[type="search"]')
    await input.setValue('  RTX 5070 ')
    await wrapper.find('form[role="search"]').trigger('submit')
    await flushPromises()
    expect(query()).toEqual({ keyword: 'RTX 5070' })
    expect(lastRequest().keyword).toBe('RTX 5070')
    expect(wrapper.find('h1').text()).toBe('「RTX 5070」的搜尋結果')

    await router.push('/products?category=gpu')
    await flushPromises()
    expect(input.element.value).toBe('')
  })

  it('重新整理後保留關鍵字', async () => {
    const wrapper = await mountAt('/products?keyword=SSD', StorefrontLayout)
    expect(wrapper.find('input[type="search"]').element.value).toBe('SSD')
  })
})
