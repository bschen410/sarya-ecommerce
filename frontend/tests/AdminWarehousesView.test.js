import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { api, ApiError } from '@/api/client'
import { createAppRouter } from '@/router'
import { useAuthStore } from '@/stores/auth'
import AdminWarehousesView from '@/views/admin/AdminWarehousesView.vue'

const sampleWarehouses = [
  {
    storeid: 1,
    name: '台北物流中心',
    address: '新北市五股區五工路 100 號',
    phone: '02-2299-0000',
    email: 'tpe@sarya.local',
    status: 'active',
    sku_count: 35,
    total_on_hand: 320,
    total_reserved: 2,
    total_available: 318,
    staff_count: 1,
  },
  {
    storeid: 2,
    name: '台中物流中心',
    address: '台中市西屯區工業區一路 50 號',
    phone: '04-2359-0000',
    email: 'txg@sarya.local',
    status: 'disabled',
    sku_count: 30,
    total_on_hand: 200,
    total_reserved: 0,
    total_available: 200,
    staff_count: 1,
  },
]

let getSpy
let postSpy
let patchSpy
let deleteSpy

beforeEach(() => {
  window.scrollTo = () => {}
  setActivePinia(createPinia())
  useAuthStore().setSession('token', { user_id: 1, name: '系統管理員', roles: ['admin'] })

  getSpy = vi.spyOn(api, 'get').mockResolvedValue({
    warehouses: structuredClone(sampleWarehouses),
  })
  postSpy = vi.spyOn(api, 'post').mockResolvedValue({
    storeid: 4,
    name: '新竹物流中心',
    address: '新竹市東區 1 號',
    phone: '03-577-0000',
    email: 'hsh@sarya.local',
    status: 'active',
    sku_count: 0,
    total_on_hand: 0,
    total_reserved: 0,
    total_available: 0,
    staff_count: 0,
  })
  patchSpy = vi.spyOn(api, 'patch').mockResolvedValue({
    ...structuredClone(sampleWarehouses[0]),
    status: 'disabled',
  })
  deleteSpy = vi.spyOn(api, 'delete').mockRejectedValue(
    new ApiError(409, '此倉庫已有庫存、交易或關聯紀錄，不可刪除，請改為停用', {
      code: 'BR-020',
      message: '此倉庫已有庫存、交易或關聯紀錄，不可刪除，請改為停用',
    }),
  )
})

afterEach(() => vi.restoreAllMocks())

async function mountView() {
  const router = createAppRouter(createMemoryHistory())
  await router.push('/admin/warehouses')
  const wrapper = mount(AdminWarehousesView, { global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}

describe('後台倉庫資料管理（WMS-F-001、BR-020）', () => {
  it('顯示倉庫列表、統計資訊與狀態標籤', async () => {
    const wrapper = await mountView()

    expect(wrapper.text()).toContain('倉庫資料管理')
    expect(wrapper.text()).toContain('台北物流中心')
    expect(wrapper.text()).toContain('台中物流中心')
    expect(wrapper.text()).toContain('啟用中')
    expect(wrapper.text()).toContain('已停用')
    expect(getSpy).toHaveBeenCalledWith('/admin/warehouses', {
      query: { keyword: undefined, status: undefined },
    })
  })

  it('可透過彈窗新增倉庫與切換停用狀態', async () => {
    const wrapper = await mountView()

    await wrapper.findAll('button').find((b) => b.text().includes('新增倉庫')).trigger('click')
    await wrapper.find('#wh-name').setValue('新竹物流中心')
    await wrapper.find('#wh-address').setValue('新竹市東區 1 號')
    await wrapper.find('#wh-phone').setValue('03-577-0000')
    await wrapper.find('#wh-email').setValue('hsh@sarya.local')
    await wrapper.find('[role="dialog"] form').trigger('submit')
    await flushPromises()

    expect(postSpy).toHaveBeenCalledWith('/admin/warehouses', {
      name: '新竹物流中心',
      address: '新竹市東區 1 號',
      phone: '03-577-0000',
      email: 'hsh@sarya.local',
      status: 'active',
    })
    expect(wrapper.text()).toContain('已新增倉庫「新竹物流中心」')

    // 停用第一座倉庫
    await wrapper.findAll('tbody button').find((b) => b.text() === '停用').trigger('click')
    await flushPromises()
    expect(patchSpy).toHaveBeenCalledWith('/admin/warehouses/1', { status: 'disabled' })
    expect(wrapper.text()).toContain('已停用倉庫「台北物流中心」')
  })

  it('刪除有關聯紀錄之倉庫時顯示 BR-020 錯誤提示', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const wrapper = await mountView()

    await wrapper.findAll('tbody button').find((b) => b.text() === '刪除').trigger('click')
    await flushPromises()

    expect(deleteSpy).toHaveBeenCalledWith('/admin/warehouses/1')
    expect(wrapper.find('[role="alert"]').text()).toContain('不可刪除，請改為停用')
  })
})
