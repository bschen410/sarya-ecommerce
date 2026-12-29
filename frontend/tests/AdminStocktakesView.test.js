import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { api } from '@/api/client'
import { createAppRouter } from '@/router'
import { useAuthStore } from '@/stores/auth'
import AdminStocktakesView from '@/views/admin/AdminStocktakesView.vue'

const listResponse = {
  scope: { is_admin: true, storeid: null },
  warehouses: [
    { storeid: 1, name: '台北物流中心', status: 'active' },
    { storeid: 2, name: '台中物流中心', status: 'active' },
  ],
  stocktakes: [
    {
      stocktake_id: 2,
      storeid: 2,
      warehouse_name: '台中物流中心',
      employee_id: 4,
      employee_name: '王倉管',
      stocktake_date: '2026-12-27',
      status: 'pending',
      reviewed_by: null,
      reviewer_name: null,
      reviewed_at: null,
      item_count: 2,
      diff_item_count: 1,
      total_diff: -1,
    },
    {
      stocktake_id: 1,
      storeid: 1,
      warehouse_name: '台北物流中心',
      employee_id: 3,
      employee_name: '李倉管',
      stocktake_date: '2026-12-14',
      status: 'approved',
      reviewed_by: 1,
      reviewer_name: '系統管理員',
      reviewed_at: '2026-12-15T10:00:00Z',
      item_count: 2,
      diff_item_count: 1,
      total_diff: -1,
    },
  ],
}

const detailPendingResponse = {
  stocktake_id: 2,
  storeid: 2,
  warehouse_name: '台中物流中心',
  employee_id: 4,
  employee_name: '王倉管',
  stocktake_date: '2026-12-27',
  status: 'pending',
  reviewed_by: null,
  reviewer_name: null,
  reviewed_at: null,
  item_count: 2,
  diff_item_count: 1,
  total_diff: -1,
  items: [
    {
      productid: 21,
      model: 'MZ-V9P1T0BW',
      product_name: 'Samsung 990 PRO 1TB',
      brand: 'Samsung',
      sn_required: false,
      book_qty: 8,
      actual_qty: 7,
      diff: -1,
      current_on_hand_qty: 8,
      current_reserved_qty: 0,
    },
    {
      productid: 22,
      model: 'CT1000P3PSSD8',
      product_name: 'Crucial P3 Plus 1TB',
      brand: 'Crucial',
      sn_required: false,
      book_qty: 15,
      actual_qty: 15,
      diff: 0,
      current_on_hand_qty: 15,
      current_reserved_qty: 0,
    },
  ],
}

const inventoryResponse = {
  scope: { is_admin: true, storeid: null },
  warehouses: [{ storeid: 1, name: '台北物流中心', status: 'active' }],
  summary: {},
  items: [
    {
      productid: 17,
      model: 'WDS100T2X0E',
      product_name: 'WD Black SN850X 1TB',
      brand: 'WD',
      on_hand_qty: 10,
      reserved_qty: 1,
      available_qty: 9,
    },
  ],
}

let getSpy
let postSpy

beforeEach(() => {
  window.scrollTo = () => {}
  setActivePinia(createPinia())
  useAuthStore().setSession('token', { user_id: 1, name: '系統管理員', roles: ['admin'] })

  getSpy = vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/admin/stocktakes') return structuredClone(listResponse)
    if (path === '/admin/stocktakes/2') return structuredClone(detailPendingResponse)
    if (path === '/admin/inventory') return structuredClone(inventoryResponse)
    throw new Error(`Unexpected GET ${path}`)
  })

  postSpy = vi.spyOn(api, 'post').mockImplementation(async (path) => {
    if (path === '/admin/stocktakes') {
      return { ...structuredClone(detailPendingResponse), stocktake_id: 3 }
    }
    if (path === '/admin/stocktakes/2/approve') {
      return {
        ...structuredClone(detailPendingResponse),
        status: 'approved',
        reviewed_by: 1,
        reviewer_name: '系統管理員',
        reviewed_at: '2026-12-29T12:00:00Z',
      }
    }
    if (path === '/admin/stocktakes/2/reject') {
      return {
        ...structuredClone(detailPendingResponse),
        status: 'rejected',
        reviewed_by: 1,
        reviewer_name: '系統管理員',
        reviewed_at: '2026-12-29T12:00:00Z',
      }
    }
    throw new Error(`Unexpected POST ${path}`)
  })
})

afterEach(() => vi.restoreAllMocks())

async function mountView() {
  const router = createAppRouter(createMemoryHistory())
  await router.push('/admin/stocktakes')
  const wrapper = mount(AdminStocktakesView, { global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}

describe('後台盤點作業與管理員審核（WMS-F-006、WMBS-F-017）', () => {
  it('顯示盤點單列表，管理員可檢視明細並執行核准', async () => {
    const wrapper = await mountView()

    expect(wrapper.text()).toContain('盤點作業與審核')
    expect(wrapper.text()).toContain('台中物流中心')
    expect(wrapper.text()).toContain('待審核')

    await wrapper.findAll('tbody button').find((b) => b.text() === '檢視明細').trigger('click')
    await flushPromises()

    expect(getSpy).toHaveBeenCalledWith('/admin/stocktakes/2')
    const dialog = wrapper.find('[role="dialog"]')
    expect(dialog.text()).toContain('Samsung 990 PRO 1TB')
    expect(dialog.text()).toContain('核准盤點')
    expect(dialog.text()).toContain('駁回盤點')

    await dialog.findAll('button').find((b) => b.text() === '核准盤點').trigger('click')
    await flushPromises()

    expect(postSpy).toHaveBeenCalledWith('/admin/stocktakes/2/approve')
    expect(wrapper.text()).toContain('已核准並完成庫存調整')
  })

  it('可開啟建立盤點單彈窗、加入商品並即時顯示差異後送出', async () => {
    const wrapper = await mountView()

    await wrapper.findAll('button').find((b) => b.text() === '建立盤點單').trigger('click')
    await flushPromises()

    const dialog = wrapper.find('[role="dialog"]')
    expect(getSpy).toHaveBeenCalledWith('/admin/inventory', { query: { storeid: '1' } })

    await dialog.find('select[aria-label="選擇盤點商品"]').setValue('17')
    await dialog.findAll('button').find((b) => b.text() === '加入商品').trigger('click')
    await flushPromises()

    expect(dialog.text()).toContain('WD Black SN850X 1TB')
    const qtyInput = dialog.find('input[aria-label="WD Black SN850X 1TB實盤數量"]')
    await qtyInput.setValue('13')
    expect(dialog.text()).toContain('+3')

    await dialog.find('form').trigger('submit')
    await flushPromises()

    expect(postSpy).toHaveBeenCalledWith('/admin/stocktakes', {
      storeid: 1,
      items: [{ productid: 17, actual_qty: 13 }],
    })
    expect(wrapper.text()).toContain('已建立盤點單 #3')
  })

  it('清空實盤數量時不可靜默當成 0 件送出', async () => {
    const wrapper = await mountView()

    await wrapper.findAll('button').find((b) => b.text() === '建立盤點單').trigger('click')
    await flushPromises()

    const dialog = wrapper.find('[role="dialog"]')
    await dialog.find('select[aria-label="選擇盤點商品"]').setValue('17')
    await dialog.findAll('button').find((b) => b.text() === '加入商品').trigger('click')
    await flushPromises()

    const qtyInput = dialog.find('input[aria-label="WD Black SN850X 1TB實盤數量"]')
    await qtyInput.setValue('')
    await dialog.find('form').trigger('submit')
    await flushPromises()

    expect(postSpy).not.toHaveBeenCalled()
    expect(dialog.find('[role="alert"]').text()).toContain('請填寫商品「WD Black SN850X 1TB」的實盤數量')
  })

  it('倉管人員不可見倉庫篩選下拉選單，且明細內不可見核准／駁回按鈕', async () => {
    useAuthStore().setSession('token', { user_id: 3, name: '李倉管', roles: ['warehouse'] })
    getSpy.mockImplementation(async (path) => {
      if (path === '/admin/stocktakes') {
        return {
          scope: { is_admin: false, storeid: 1 },
          warehouses: [{ storeid: 1, name: '台北物流中心', status: 'active' }],
          stocktakes: [structuredClone(listResponse.stocktakes[0])],
        }
      }
      if (path === '/admin/stocktakes/2') return structuredClone(detailPendingResponse)
      throw new Error(`Unexpected GET ${path}`)
    })

    const wrapper = await mountView()
    expect(wrapper.text()).toContain('所屬倉庫：台北物流中心')
    expect(wrapper.find('select[aria-label="篩選倉庫"]').exists()).toBe(false)

    await wrapper.findAll('tbody button').find((b) => b.text() === '檢視明細').trigger('click')
    await flushPromises()

    const dialog = wrapper.find('[role="dialog"]')
    expect(dialog.text()).not.toContain('核准盤點')
    expect(dialog.text()).not.toContain('駁回盤點')
  })
})
