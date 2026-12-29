import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { api } from '@/api/client'
import AdminProductsView from '@/views/admin/AdminProductsView.vue'

const sampleCategories = [
  { code: 'components', name: '電腦零組件', parent_code: null, sort_order: 1 },
  { code: 'gpu', name: '顯示卡', parent_code: 'components', sort_order: 4 },
]

const sampleProducts = [
  {
    productid: 12,
    model: 'TUF-RTX5070TI-O16G-GAMING',
    name: 'ASUS TUF Gaming GeForce RTX 5070 Ti 16GB 顯示卡',
    description: '軍規用料',
    image: null,
    brand: 'ASUS',
    category: 'gpu',
    price: 29990,
    sale_price: 26391,
    warranty_months: 36,
    sn_required: true,
    status: 'on_shelf',
    on_hand_qty: 15,
    reserved_qty: 0,
    available_qty: 15,
  },
  {
    productid: 99,
    model: 'OLD-GPU-01',
    name: '已下架測試顯卡',
    description: null,
    image: null,
    brand: 'MSI',
    category: 'gpu',
    price: 8990,
    sale_price: null,
    warranty_months: 12,
    sn_required: false,
    status: 'off_shelf',
    on_hand_qty: 0,
    reserved_qty: 0,
    available_qty: 0,
  },
]

let getSpy

beforeEach(() => {
  setActivePinia(createPinia())
  getSpy = vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/categories') return sampleCategories
    if (path === '/admin/products') return { products: sampleProducts.map((p) => ({ ...p })), brands: ['ASUS', 'MSI'] }
    throw new Error(`Unexpected GET ${path}`)
  })
})

afterEach(() => vi.restoreAllMocks())

async function mountView() {
  const wrapper = mount(AdminProductsView)
  await flushPromises()
  return wrapper
}

describe('後台商品管理（PCS-F-001/002/005、WMBS-F-012、BR-020）', () => {
  it('顯示上下架商品列表與狀態標籤', async () => {
    const wrapper = await mountView()
    expect(wrapper.text()).toContain('共 2 項商品')
    expect(wrapper.text()).toContain('RTX 5070 Ti')
    expect(wrapper.text()).toContain('已下架測試顯卡')
    expect(wrapper.text()).toContain('上架中')
    expect(wrapper.text()).toContain('已下架')
  })

  it('搜尋關鍵字與切換上架狀態會送出正確查詢參數', async () => {
    const wrapper = await mountView()
    await wrapper.find('input[type="search"]').setValue('RTX')
    await wrapper.find('select[aria-label="篩選上架狀態"]').setValue('on_shelf')
    await flushPromises()

    const lastCall = getSpy.mock.calls.filter(([p]) => p === '/admin/products').at(-1)
    expect(lastCall[1].query).toEqual({ keyword: 'RTX', status: 'on_shelf', category: undefined })
  })

  it('新增商品表單驗證必填並送出 POST /admin/products', async () => {
    const postSpy = vi.spyOn(api, 'post').mockResolvedValue({ ...sampleProducts[0], productid: 100 })
    const wrapper = await mountView()

    await wrapper.findAll('button').find((b) => b.text().includes('新增商品')).trigger('click')
    const dialog = wrapper.find('[role="dialog"]')
    expect(dialog.exists()).toBe(true)

    // 未填名稱直接送出會顯示驗證錯誤
    await dialog.find('form').trigger('submit')
    expect(dialog.text()).toContain('請輸入商品名稱')
    expect(postSpy).not.toHaveBeenCalled()

    await dialog.find('#admin-prod-name').setValue('新顯卡測試')
    await dialog.find('#admin-prod-model').setValue('NEW-GPU-999')
    await dialog.find('#admin-prod-price').setValue('15900')
    await dialog.find('#admin-prod-image').setValue('https://example.com/gpu.png')
    await dialog.find('form').trigger('submit')
    await flushPromises()

    expect(postSpy).toHaveBeenCalledWith(
      '/admin/products',
      expect.objectContaining({
        name: '新顯卡測試',
        model: 'NEW-GPU-999',
        brand: 'ASUS',
        category: 'components',
        price: 15900,
        image: 'https://example.com/gpu.png',
      }),
    )
    expect(wrapper.text()).toContain('已新增商品')
  })

  it('編輯商品帶入原值並送出 PUT /admin/products/:id', async () => {
    const putSpy = vi.spyOn(api, 'put').mockResolvedValue({ ...sampleProducts[0], price: 27990 })
    const wrapper = await mountView()

    await wrapper.findAll('button').find((b) => b.text() === '編輯').trigger('click')
    const dialog = wrapper.find('[role="dialog"]')
    expect(dialog.find('#admin-prod-name').element.value).toBe('ASUS TUF Gaming GeForce RTX 5070 Ti 16GB 顯示卡')

    await dialog.find('#admin-prod-price').setValue('27990')
    await dialog.find('form').trigger('submit')
    await flushPromises()

    expect(putSpy).toHaveBeenCalledWith('/admin/products/12', expect.objectContaining({ price: 27990 }))
    expect(wrapper.text()).toContain('商品資料已更新')
  })

  it('快速下架呼叫 PATCH /admin/products/:id', async () => {
    const patchSpy = vi.spyOn(api, 'patch').mockResolvedValue({ ...sampleProducts[0], status: 'off_shelf' })
    const wrapper = await mountView()

    await wrapper.findAll('button').find((b) => b.text() === '下架').trigger('click')
    await flushPromises()

    expect(patchSpy).toHaveBeenCalledWith('/admin/products/12', { status: 'off_shelf' })
    expect(wrapper.text()).toContain('已下架「ASUS TUF Gaming GeForce RTX 5070 Ti 16GB 顯示卡」')
  })

  it('刪除商品呼叫 DELETE 並顯示後端回傳結果（改為下架或刪除）', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const delSpy = vi.spyOn(api, 'delete').mockResolvedValue({
      action: 'off_shelf',
      message: '此商品已有訂單或庫存等關聯紀錄，已改為下架',
    })
    const wrapper = await mountView()

    await wrapper.findAll('button').find((b) => b.text() === '刪除').trigger('click')
    await flushPromises()

    expect(delSpy).toHaveBeenCalledWith('/admin/products/12')
    expect(wrapper.text()).toContain('此商品已有訂單或庫存等關聯紀錄，已改為下架')
  })
})
