import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { api, ApiError } from '@/api/client'
import { useCatalogStore } from '@/stores/catalog'
import AdminCatalogMetaView from '@/views/admin/AdminCatalogMetaView.vue'

const sampleCategories = [
  { code: 'components', name: '電腦零組件', parent_code: null, sort_order: 1, product_count: 0, child_count: 1, spec_field_count: 0 },
  { code: 'cpu', name: 'CPU 處理器', parent_code: 'components', sort_order: 1, product_count: 4, child_count: 0, spec_field_count: 2 },
]

const sampleBrands = [
  { name: 'AMD', product_count: 2 },
  { name: 'UnusedBrand', product_count: 0 },
]

const sampleSpecFields = [
  { field_id: 1, category: 'cpu', category_name: 'CPU 處理器', name: '腳位', unit: null, value_count: 4 },
  { field_id: 2, category: 'cpu', category_name: 'CPU 處理器', name: '核心數', unit: '核', value_count: 0 },
]

let getSpy

beforeEach(() => {
  setActivePinia(createPinia())
  getSpy = vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/admin/catalog/categories') return { categories: sampleCategories.map((c) => ({ ...c })) }
    if (path === '/admin/catalog/brands') return { brands: sampleBrands.map((b) => ({ ...b })) }
    if (path === '/admin/catalog/spec-fields') return { spec_fields: sampleSpecFields.map((s) => ({ ...s })) }
    if (path === '/categories') return sampleCategories.map(({ code, name, parent_code, sort_order }) => ({ code, name, parent_code, sort_order }))
    throw new Error(`Unexpected GET ${path}`)
  })
})

afterEach(() => vi.restoreAllMocks())

async function mountView() {
  const wrapper = mount(AdminCatalogMetaView)
  await flushPromises()
  return wrapper
}

const findButton = (wrapper, text) => wrapper.findAll('button').find((b) => b.text() === text)

describe('後台分類、品牌與規格欄位維護（PCS-F-003、PCS-F-006）', () => {
  it('分類維護：顯示列表、新增分類並刷新 catalog store', async () => {
    const postSpy = vi.spyOn(api, 'post').mockResolvedValue({
      code: 'cooler',
      name: '散熱器',
      parent_code: 'components',
      sort_order: 3,
      product_count: 0,
      child_count: 0,
      spec_field_count: 0,
    })
    const catalog = useCatalogStore()
    const refreshSpy = vi.spyOn(catalog, 'fetchCategories')

    const wrapper = await mountView()
    expect(wrapper.text()).toContain('電腦零組件')
    expect(wrapper.text()).toContain('CPU 處理器')

    await wrapper.find('#cat-code').setValue('cooler')
    await wrapper.find('#cat-name').setValue('散熱器')
    await wrapper.find('#cat-parent').setValue('components')
    await wrapper.find('#cat-sort').setValue('3')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(postSpy).toHaveBeenCalledWith('/admin/catalog/categories', {
      code: 'cooler',
      name: '散熱器',
      parent_code: 'components',
      sort_order: 3,
    })
    expect(refreshSpy).toHaveBeenCalledWith(true)
    expect(wrapper.text()).toContain('已新增分類「散熱器」')
  })

  it('分類維護：編輯與刪除失敗顯示後端錯誤訊息', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const patchSpy = vi.spyOn(api, 'patch').mockResolvedValue({ ...sampleCategories[1], name: '處理器 CPU' })
    const delSpy = vi
      .spyOn(api, 'delete')
      .mockRejectedValueOnce(new ApiError(409, '此分類仍有商品使用，無法刪除', { message: '此分類仍有商品使用，無法刪除' }))

    const wrapper = await mountView()
    const rows = wrapper.findAll('tbody tr')
    await rows[1].findAll('button').find((b) => b.text() === '編輯').trigger('click')
    expect(wrapper.find('#cat-code').element.disabled).toBe(true)
    await wrapper.find('#cat-name').setValue('處理器 CPU')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(patchSpy).toHaveBeenCalledWith('/admin/catalog/categories/cpu', {
      name: '處理器 CPU',
      parent_code: 'components',
      sort_order: 1,
    })

    await rows[1].findAll('button').find((b) => b.text() === '刪除').trigger('click')
    await flushPromises()
    expect(delSpy).toHaveBeenCalledWith('/admin/catalog/categories/cpu')
    expect(wrapper.text()).toContain('此分類仍有商品使用，無法刪除')
  })

  it('品牌維護：切換頁籤後可新增、更名與刪除品牌', async () => {
    const postSpy = vi.spyOn(api, 'post').mockResolvedValue({ name: 'NVIDIA', product_count: 0 })
    const patchSpy = vi.spyOn(api, 'patch').mockResolvedValue({ name: 'AMD Ryzen', product_count: 2 })
    const delSpy = vi.spyOn(api, 'delete').mockResolvedValue({ action: 'deleted' })
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    const wrapper = await mountView()
    await findButton(wrapper, '品牌維護').trigger('click')
    expect(wrapper.text()).toContain('AMD')

    await wrapper.find('#new-brand-name').setValue('NVIDIA')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(postSpy).toHaveBeenCalledWith('/admin/catalog/brands', { name: 'NVIDIA' })

    const rows = wrapper.findAll('tbody tr')
    await rows[0].findAll('button').find((b) => b.text() === '更名').trigger('click')
    await wrapper.find('input[aria-label="新品牌名稱"]').setValue('AMD Ryzen')
    await findButton(wrapper, '確認更名').trigger('click')
    await flushPromises()
    expect(patchSpy).toHaveBeenCalledWith('/admin/catalog/brands/AMD', { new_name: 'AMD Ryzen' })

    await rows[1].findAll('button').find((b) => b.text() === '刪除').trigger('click')
    await flushPromises()
    expect(delSpy).toHaveBeenCalledWith('/admin/catalog/brands/UnusedBrand')
  })

  it('規格欄位維護：切換分類篩選、新增、編輯與強制刪除有值的規格欄位', async () => {
    const postSpy = vi.spyOn(api, 'post').mockResolvedValue({
      field_id: 99,
      category: 'cpu',
      category_name: 'CPU 處理器',
      name: '快取',
      unit: 'MB',
      value_count: 0,
    })
    const delSpy = vi.spyOn(api, 'delete').mockResolvedValue({ action: 'deleted' })
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    const wrapper = await mountView()
    await findButton(wrapper, '規格欄位維護').trigger('click')
    expect(wrapper.text()).toContain('腳位')

    await wrapper.find('#spec-filter-cat').setValue('cpu')
    await flushPromises()
    const specCalls = getSpy.mock.calls.filter(([p]) => p === '/admin/catalog/spec-fields')
    expect(specCalls.at(-1)[1].query).toEqual({ category: 'cpu' })

    await wrapper.find('#spec-name').setValue('快取')
    await wrapper.find('#spec-unit').setValue('MB')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(postSpy).toHaveBeenCalledWith('/admin/catalog/spec-fields', {
      category: 'cpu',
      name: '快取',
      unit: 'MB',
    })

    // 第一列「腳位」有 value_count = 4，應帶 force=true
    const rows = wrapper.findAll('tbody tr')
    await rows[0].findAll('button').find((b) => b.text() === '刪除').trigger('click')
    await flushPromises()
    expect(delSpy).toHaveBeenCalledWith('/admin/catalog/spec-fields/1', { query: { force: 'true' } })
  })
})
