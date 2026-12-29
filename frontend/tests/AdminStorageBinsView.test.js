import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { api, ApiError } from '@/api/client'
import { createAppRouter } from '@/router'
import { useAuthStore } from '@/stores/auth'
import AdminStorageBinsView from '@/views/admin/AdminStorageBinsView.vue'

const adminBinsResponse = {
  scope: { is_admin: true, storeid: null },
  warehouses: [
    { storeid: 1, name: '台北物流中心', status: 'active' },
    { storeid: 2, name: '台中物流中心', status: 'active' },
  ],
  bins: [
    {
      bin_id: 1,
      storeid: 1,
      warehouse_name: '台北物流中心',
      warehouse_status: 'active',
      zone: 'A',
      row_no: '1',
      level: '1',
      code: 'A-1-1',
      assigned_count: 2,
    },
    {
      bin_id: 2,
      storeid: 1,
      warehouse_name: '台北物流中心',
      warehouse_status: 'active',
      zone: 'B',
      row_no: '2',
      level: '3',
      code: 'B-2-3',
      assigned_count: 0,
    },
  ],
}

const inventoryResponse = {
  scope: { is_admin: true, storeid: null },
  warehouses: adminBinsResponse.warehouses,
  summary: {
    total_records: 1,
    total_on_hand: 10,
    total_reserved: 0,
    total_available: 10,
    low_stock_count: 0,
    out_of_stock_count: 0,
    low_stock_threshold: 5,
  },
  items: [
    {
      productid: 1,
      model: '100-100001084WOF',
      product_name: 'AMD Ryzen 7 9800X3D',
      brand: 'AMD',
      category: 'cpu',
      product_status: 'on_shelf',
      sn_required: false,
      storeid: 1,
      warehouse_name: '台北物流中心',
      warehouse_status: 'active',
      on_hand_qty: 10,
      reserved_qty: 0,
      available_qty: 10,
      bin_id: 1,
      bin_code: 'A-1-1',
    },
  ],
}

describe('AdminStorageBinsView（WMS-F-002 儲位維護與庫存綁定）', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('載入儲位列表並支援新增、編輯、刪除（含 409 錯誤顯示）', async () => {
    const getSpy = vi.spyOn(api, 'get').mockResolvedValue(adminBinsResponse)
    const postSpy = vi.spyOn(api, 'post').mockResolvedValue({
      bin_id: 99,
      storeid: 1,
      warehouse_name: '台北物流中心',
      warehouse_status: 'active',
      zone: 'C',
      row_no: '4',
      level: '2',
      code: 'C-4-2',
      assigned_count: 0,
    })
    const patchSpy = vi.spyOn(api, 'patch').mockResolvedValue({
      bin_id: 2,
      storeid: 1,
      warehouse_name: '台北物流中心',
      warehouse_status: 'active',
      zone: 'B',
      row_no: '5',
      level: '1',
      code: 'B-5-1',
      assigned_count: 0,
    })
    const deleteSpy = vi
      .spyOn(api, 'delete')
      .mockRejectedValueOnce(
        new ApiError(409, '此儲位目前綁定 2 筆商品庫存，請先解除綁定後再刪除', {
          message: '此儲位目前綁定 2 筆商品庫存，請先解除綁定後再刪除',
        }),
      )
      .mockResolvedValueOnce({ action: 'deleted', message: '儲位已刪除', bin_id: 2 })

    const wrapper = mount(AdminStorageBinsView)
    await flushPromises()

    expect(getSpy).toHaveBeenCalledWith('/admin/storage-bins', {
      query: { storeid: undefined, keyword: undefined },
    })
    expect(wrapper.text()).toContain('A-1-1')
    expect(wrapper.text()).toContain('B-2-3')

    // 新增儲位
    await wrapper.find('#create-zone').setValue('C')
    await wrapper.find('#create-row-no').setValue('4')
    await wrapper.find('#create-level').setValue('2')
    await wrapper.find('form[aria-label="新增儲位表單"]').trigger('submit')
    await flushPromises()

    expect(postSpy).toHaveBeenCalledWith('/admin/storage-bins', {
      storeid: 1,
      zone: 'C',
      row_no: '4',
      level: '2',
    })
    expect(wrapper.find('[role="status"]').text()).toContain('已新增儲位 C-4-2')

    // 編輯第二筆儲位 (B-2-3)
    const rows = wrapper.findAll('tbody tr')
    await rows[1].findAll('button').find((b) => b.text() === '編輯').trigger('click')
    await rows[1].find('input[aria-label="編輯排號"]').setValue('5')
    await rows[1].find('input[aria-label="編輯層號"]').setValue('1')
    await rows[1].findAll('button').find((b) => b.text() === '儲存').trigger('click')
    await flushPromises()

    expect(patchSpy).toHaveBeenCalledWith('/admin/storage-bins/2', {
      zone: 'B',
      row_no: '5',
      level: '1',
    })
    expect(wrapper.find('[role="status"]').text()).toContain('已更新儲位為 B-5-1')

    // 刪除已綁定的第一筆儲位 -> 顯示 409 錯誤
    const rowsAfterEdit = wrapper.findAll('tbody tr')
    await rowsAfterEdit[0].findAll('button').find((b) => b.text() === '刪除').trigger('click')
    await flushPromises()
    expect(deleteSpy).toHaveBeenCalledWith('/admin/storage-bins/1')
    expect(wrapper.find('[role="alert"]').text()).toContain('此儲位目前綁定 2 筆商品庫存')

    // 刪除未綁定的第二筆儲位 -> 成功
    await rowsAfterEdit[1].findAll('button').find((b) => b.text() === '刪除').trigger('click')
    await flushPromises()
    expect(deleteSpy).toHaveBeenCalledWith('/admin/storage-bins/2')
    expect(wrapper.find('[role="status"]').text()).toContain('已刪除儲位 B-2-3')
  })

  it('切換至庫存儲位指派分頁可即時綁定與解除儲位', async () => {
    vi.spyOn(api, 'get').mockImplementation((path) => {
      if (path === '/admin/storage-bins') return Promise.resolve(adminBinsResponse)
      if (path === '/admin/inventory') return Promise.resolve(inventoryResponse)
      return Promise.reject(new Error(`unexpected ${path}`))
    })
    const patchSpy = vi
      .spyOn(api, 'patch')
      .mockResolvedValueOnce({ productid: 1, storeid: 1, bin_id: 2, bin_code: 'B-2-3' })
      .mockResolvedValueOnce({ productid: 1, storeid: 1, bin_id: null, bin_code: null })

    const wrapper = mount(AdminStorageBinsView)
    await flushPromises()

    // 切到庫存儲位指派分頁
    const assignTab = wrapper.findAll('[role="tab"]').find((b) => b.text().includes('庫存儲位指派'))
    await assignTab.trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('AMD Ryzen 7 9800X3D')

    const select = wrapper.find('select[aria-label="指派 AMD Ryzen 7 9800X3D 儲位"]')
    expect(select.element.value).toBe('1')

    // 改綁至 B-2-3 (bin_id=2)
    await select.setValue('2')
    await flushPromises()
    expect(patchSpy).toHaveBeenCalledWith('/admin/storage-bins/inventory-bin', {
      storeid: 1,
      productid: 1,
      bin_id: 2,
    })
    expect(wrapper.find('[role="status"]').text()).toContain('綁定至儲位 B-2-3')

    // 解除綁定 (value = '')
    await select.setValue('')
    await flushPromises()
    expect(patchSpy).toHaveBeenCalledWith('/admin/storage-bins/inventory-bin', {
      storeid: 1,
      productid: 1,
      bin_id: null,
    })
    expect(wrapper.find('[role="status"]').text()).toContain('已解除')
  })

  it('路由權限：倉管與管理員可進入 /admin/storage-bins，銷售與會員被擋', async () => {
    window.scrollTo = () => {}
    localStorage.clear()
    const router = createAppRouter(createMemoryHistory())
    const auth = useAuthStore()

    auth.setSession('tok', { user_id: 3, name: '李倉管', roles: ['warehouse'] })
    await router.push('/admin/storage-bins')
    expect(router.currentRoute.value.name).toBe('admin-storage-bins')

    await router.push('/')
    auth.setSession('tok', { user_id: 1, name: '管理員', roles: ['admin'] })
    await router.push('/admin/storage-bins')
    expect(router.currentRoute.value.name).toBe('admin-storage-bins')

    await router.push('/')
    auth.setSession('tok', { user_id: 2, name: '王小明', roles: ['sales'] })
    await router.push('/admin/storage-bins')
    expect(router.currentRoute.value.name).toBe('forbidden')
  })
})
