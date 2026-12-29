import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { api } from '@/api/client'
import { createAppRouter } from '@/router'
import { useAuthStore } from '@/stores/auth'
import AdminInventoryView from '@/views/admin/AdminInventoryView.vue'

const adminInventoryResponse = {
  scope: { is_admin: true, storeid: null },
  warehouses: [
    { storeid: 1, name: '台北物流中心', status: 'active' },
    { storeid: 2, name: '台中物流中心', status: 'active' },
  ],
  summary: {
    total_records: 2,
    total_on_hand: 12,
    total_reserved: 2,
    total_available: 10,
    low_stock_count: 1,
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
      on_hand_qty: 2,
      reserved_qty: 0,
      available_qty: 2,
      bin_id: 1,
      bin_code: 'A-1-1',
    },
    {
      productid: 17,
      model: 'WDS100T2X0E',
      product_name: 'WD Black SN850X 1TB',
      brand: 'WD',
      category: 'ssd',
      product_status: 'on_shelf',
      sn_required: false,
      storeid: 2,
      warehouse_name: '台中物流中心',
      warehouse_status: 'active',
      on_hand_qty: 10,
      reserved_qty: 2,
      available_qty: 8,
      bin_id: 30,
      bin_code: 'B-2-1',
    },
  ],
}

const distributionResponse = {
  product: {
    productid: 1,
    model: '100-100001084WOF',
    name: 'AMD Ryzen 7 9800X3D',
    brand: 'AMD',
    category: 'cpu',
    status: 'on_shelf',
    sn_required: false,
  },
  scope: { is_admin: true, storeid: null },
  totals: { on_hand_qty: 3, reserved_qty: 0, available_qty: 3 },
  warehouses: [
    {
      storeid: 1,
      warehouse_name: '台北物流中心',
      warehouse_status: 'active',
      on_hand_qty: 2,
      reserved_qty: 0,
      available_qty: 2,
      bin_id: 1,
      bin_code: 'A-1-1',
    },
    {
      storeid: 2,
      warehouse_name: '台中物流中心',
      warehouse_status: 'active',
      on_hand_qty: 1,
      reserved_qty: 0,
      available_qty: 1,
      bin_id: 28,
      bin_code: 'A-1-2',
    },
  ],
  recent_logs: [
    {
      log_id: 101,
      storeid: 1,
      warehouse_name: '台北物流中心',
      productid: 1,
      model: '100-100001084WOF',
      product_name: 'AMD Ryzen 7 9800X3D',
      employee_id: 3,
      employee_name: '李倉管',
      type: 'inbound',
      quantity: 2,
      qty_after: 2,
      source_type: 'purchase',
      source_id: null,
      logged_at: '2026-12-01T08:00:00Z',
    },
  ],
}

const logsResponse = {
  scope: { is_admin: true, storeid: null },
  logs: [
    {
      log_id: 201,
      storeid: 1,
      warehouse_name: '台北物流中心',
      productid: 17,
      model: 'WDS100T2X0E',
      product_name: 'WD Black SN850X 1TB',
      employee_id: 1,
      employee_name: '系統管理員',
      type: 'adjustment',
      quantity: -1,
      qty_after: 10,
      source_type: 'stocktake',
      source_id: 1,
      logged_at: '2026-12-15T10:00:00Z',
    },
  ],
}

let getSpy

beforeEach(() => {
  window.scrollTo = () => {}
  setActivePinia(createPinia())
  useAuthStore().setSession('token', { user_id: 1, name: '系統管理員', roles: ['admin'] })

  getSpy = vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/admin/inventory') return structuredClone(adminInventoryResponse)
    if (path === '/admin/inventory/products/1') return structuredClone(distributionResponse)
    if (path === '/admin/inventory/logs') return structuredClone(logsResponse)
    throw new Error(`Unexpected GET ${path}`)
  })
})

afterEach(() => vi.restoreAllMocks())

async function mountView() {
  const router = createAppRouter(createMemoryHistory())
  await router.push('/admin/inventory')
  const wrapper = mount(AdminInventoryView, { global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}

describe('後台庫存查詢與異動明細（WMS-F-003、WMS-F-008、WMBS-F-015）', () => {
  it('顯示庫存總覽統計與商品清單，並支援查看單一商品各倉分布與近期異動', async () => {
    const wrapper = await mountView()

    expect(wrapper.text()).toContain('庫存查詢與異動明細')
    expect(wrapper.text()).toContain('AMD Ryzen 7 9800X3D')
    expect(wrapper.text()).toContain('WD Black SN850X 1TB')
    expect(wrapper.text()).toContain('A-1-1')

    // 開啟單一商品分布與異動彈窗
    await wrapper.findAll('tbody button').find((b) => b.text() === '分布與異動').trigger('click')
    await flushPromises()

    expect(getSpy).toHaveBeenCalledWith('/admin/inventory/products/1')
    const dialog = wrapper.find('[role="dialog"]')
    expect(dialog.exists()).toBe(true)
    expect(dialog.text()).toContain('各倉庫存分布')
    expect(dialog.text()).toContain('李倉管')
    expect(dialog.text()).toContain('進貨入庫')
  })

  it('可切換至異動明細頁籤並依異動類型篩選 wh_log', async () => {
    const wrapper = await mountView()

    await wrapper.findAll('[role="tab"]').find((b) => b.text() === '庫存異動明細').trigger('click')
    await flushPromises()

    expect(getSpy).toHaveBeenCalledWith('/admin/inventory/logs', {
      query: { storeid: undefined, type: undefined, source_type: undefined },
    })
    expect(wrapper.text()).toContain('盤點調整')
    expect(wrapper.text()).toContain('盤點單 #1')

    await wrapper.find('select[aria-label="篩選異動類型"]').setValue('adjustment')
    await flushPromises()
    expect(getSpy.mock.calls.at(-1)).toEqual([
      '/admin/inventory/logs',
      { query: { storeid: undefined, type: 'adjustment', source_type: undefined } },
    ])
  })

  it('倉管人員模式隱藏倉庫下拉選單並顯示所屬倉庫提示', async () => {
    getSpy.mockImplementation(async (path) => {
      if (path === '/admin/inventory') {
        return {
          ...structuredClone(adminInventoryResponse),
          scope: { is_admin: false, storeid: 1 },
          warehouses: [{ storeid: 1, name: '台北物流中心', status: 'active' }],
          items: [structuredClone(adminInventoryResponse.items[0])],
        }
      }
      throw new Error(`Unexpected GET ${path}`)
    })

    const wrapper = await mountView()
    expect(wrapper.text()).toContain('所屬倉庫：台北物流中心')
    expect(wrapper.find('select[aria-label="篩選倉庫"]').exists()).toBe(false)
  })
})
