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
  it('分類維護：右上角按鈕開啟新增 Modal，送出後關閉並刷新 catalog store', async () => {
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
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('電腦零組件')

    await findButton(wrapper, '+ 新增分類').trigger('click')
    const dialog = wrapper.find('[role="dialog"]')
    expect(dialog.exists()).toBe(true)
    expect(dialog.attributes('aria-label')).toBe('新增分類')

    // 未填代碼直接送出在 Modal 內顯示錯誤
    await dialog.find('form').trigger('submit')
    expect(dialog.text()).toContain('請輸入分類代碼')
    expect(postSpy).not.toHaveBeenCalled()

    await dialog.find('#cat-code').setValue('cooler')
    await dialog.find('#cat-name').setValue('散熱器')
    await dialog.find('#cat-parent').setValue('components')
    await dialog.find('#cat-sort').setValue('3')
    await dialog.find('form').trigger('submit')
    await flushPromises()

    expect(postSpy).toHaveBeenCalledWith('/admin/catalog/categories', {
      code: 'cooler',
      name: '散熱器',
      parent_code: 'components',
      sort_order: 3,
    })
    expect(refreshSpy).toHaveBeenCalledWith(true)
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('已新增分類「散熱器」')
  })

  it('分類維護：編輯 Modal 鎖定代碼並支援錯誤顯示與關閉，刪除失敗顯示錯誤', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const patchSpy = vi
      .spyOn(api, 'patch')
      .mockRejectedValueOnce(new ApiError(400, '不可將上層分類設為自己的子孫分類', { message: '不可將上層分類設為自己的子孫分類' }))
      .mockResolvedValueOnce({ ...sampleCategories[1], name: '處理器 CPU' })
    const delSpy = vi
      .spyOn(api, 'delete')
      .mockRejectedValueOnce(new ApiError(409, '此分類仍有商品使用，無法刪除', { message: '此分類仍有商品使用，無法刪除' }))

    const wrapper = await mountView()
    const rows = wrapper.findAll('tbody tr')
    await rows[1].findAll('button').find((b) => b.text() === '編輯').trigger('click')

    const dialog = wrapper.find('[role="dialog"]')
    expect(dialog.exists()).toBe(true)
    expect(dialog.find('#cat-code').element.disabled).toBe(true)

    // 第一次送出失敗，錯誤顯示於 Modal 內且 Modal 維持開啟
    await dialog.find('#cat-name').setValue('處理器 CPU')
    await dialog.find('form').trigger('submit')
    await flushPromises()
    expect(dialog.text()).toContain('不可將上層分類設為自己的子孫分類')
    expect(wrapper.find('[role="dialog"]').exists()).toBe(true)

    // 第二次送出成功
    await dialog.find('form').trigger('submit')
    await flushPromises()
    expect(patchSpy).toHaveBeenCalledWith('/admin/catalog/categories/cpu', {
      name: '處理器 CPU',
      parent_code: 'components',
      sort_order: 1,
    })
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)

    // 刪除失敗顯示錯誤訊息
    await rows[1].findAll('button').find((b) => b.text() === '刪除').trigger('click')
    await flushPromises()
    expect(delSpy).toHaveBeenCalledWith('/admin/catalog/categories/cpu')
    expect(wrapper.text()).toContain('此分類仍有商品使用，無法刪除')
  })

  it('品牌維護：切換頁籤後右上角按鈕改為新增品牌，並以 Modal 完成新增與更名', async () => {
    const postSpy = vi.spyOn(api, 'post').mockResolvedValue({ name: 'NVIDIA', product_count: 0 })
    const patchSpy = vi.spyOn(api, 'patch').mockResolvedValue({ name: 'AMD Ryzen', product_count: 2 })
    const delSpy = vi.spyOn(api, 'delete').mockResolvedValue({ action: 'deleted' })
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    const wrapper = await mountView()
    await findButton(wrapper, '品牌維護').trigger('click')
    expect(findButton(wrapper, '+ 新增品牌')).toBeTruthy()

    // 新增品牌 Modal
    await findButton(wrapper, '+ 新增品牌').trigger('click')
    let dialog = wrapper.find('[role="dialog"]')
    expect(dialog.attributes('aria-label')).toBe('新增品牌')
    await dialog.find('#brand-name-input').setValue('NVIDIA')
    await dialog.find('form').trigger('submit')
    await flushPromises()
    expect(postSpy).toHaveBeenCalledWith('/admin/catalog/brands', { name: 'NVIDIA' })
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)

    // 更名品牌 Modal（含取消關閉測試）
    const rows = wrapper.findAll('tbody tr')
    await rows[0].findAll('button').find((b) => b.text() === '更名').trigger('click')
    dialog = wrapper.find('[role="dialog"]')
    expect(dialog.attributes('aria-label')).toBe('更名品牌')
    await dialog.find('button[aria-label="關閉視窗"]').trigger('click')
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)

    await rows[0].findAll('button').find((b) => b.text() === '更名').trigger('click')
    dialog = wrapper.find('[role="dialog"]')
    await dialog.find('#brand-name-input').setValue('AMD Ryzen')
    await dialog.find('form').trigger('submit')
    await flushPromises()
    expect(patchSpy).toHaveBeenCalledWith('/admin/catalog/brands/AMD', { new_name: 'AMD Ryzen' })

    // 刪除品牌
    await rows[1].findAll('button').find((b) => b.text() === '刪除').trigger('click')
    await flushPromises()
    expect(delSpy).toHaveBeenCalledWith('/admin/catalog/brands/UnusedBrand')
  })

  it('規格欄位維護：依分類篩選並預帶分類至新增 Modal，編輯 Modal 鎖定分類，強制刪除帶 force=true', async () => {
    const postSpy = vi.spyOn(api, 'post').mockResolvedValue({
      field_id: 99,
      category: 'cpu',
      category_name: 'CPU 處理器',
      name: '快取',
      unit: 'MB',
      value_count: 0,
    })
    const patchSpy = vi.spyOn(api, 'patch').mockResolvedValue({
      field_id: 1,
      category: 'cpu',
      category_name: 'CPU 處理器',
      name: 'CPU 腳位',
      unit: null,
      value_count: 4,
    })
    const delSpy = vi.spyOn(api, 'delete').mockResolvedValue({ action: 'deleted' })
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    const wrapper = await mountView()
    await findButton(wrapper, '規格欄位維護').trigger('click')
    expect(findButton(wrapper, '+ 新增規格欄位')).toBeTruthy()

    await wrapper.find('#spec-filter-cat').setValue('cpu')
    await flushPromises()
    const specCalls = getSpy.mock.calls.filter(([p]) => p === '/admin/catalog/spec-fields')
    expect(specCalls.at(-1)[1].query).toEqual({ category: 'cpu' })

    // 新增 Modal 應預帶目前篩選的 cpu 分類
    await findButton(wrapper, '+ 新增規格欄位').trigger('click')
    let dialog = wrapper.find('[role="dialog"]')
    expect(dialog.find('#spec-cat').element.value).toBe('cpu')
    expect(dialog.find('#spec-cat').element.disabled).toBe(false)
    await dialog.find('#spec-name').setValue('快取')
    await dialog.find('#spec-unit').setValue('MB')
    await dialog.find('form').trigger('submit')
    await flushPromises()
    expect(postSpy).toHaveBeenCalledWith('/admin/catalog/spec-fields', {
      category: 'cpu',
      name: '快取',
      unit: 'MB',
    })

    // 編輯 Modal 應鎖定所屬分類
    const rows = wrapper.findAll('tbody tr')
    await rows[0].findAll('button').find((b) => b.text() === '編輯').trigger('click')
    dialog = wrapper.find('[role="dialog"]')
    expect(dialog.find('#spec-cat').element.disabled).toBe(true)
    await dialog.find('#spec-name').setValue('CPU 腳位')
    await dialog.find('form').trigger('submit')
    await flushPromises()
    expect(patchSpy).toHaveBeenCalledWith('/admin/catalog/spec-fields/1', { name: 'CPU 腳位', unit: null })

    // 第一列「腳位」有 value_count = 4，應帶 force=true
    await rows[0].findAll('button').find((b) => b.text() === '刪除').trigger('click')
    await flushPromises()
    expect(delSpy).toHaveBeenCalledWith('/admin/catalog/spec-fields/1', { query: { force: 'true' } })
  })
})
