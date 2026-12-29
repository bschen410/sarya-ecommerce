import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { api, ApiError } from '@/api/client'
import { createAppRouter } from '@/router'
import { useAuthStore } from '@/stores/auth'
import AdminStockReportsView from '@/views/admin/AdminStockReportsView.vue'

const sampleStockReport = {
  scope: { is_admin: true, storeid: null },
  low_stock_threshold: 5,
  summary: {
    total_sku: 2,
    total_on_hand: 25,
    total_reserved: 3,
    total_available: 22,
    total_stock_value: 259750,
    low_stock_count: 1,
  },
  warehouses: [
    { storeid: 1, name: '台北物流中心', status: 'active' },
    { storeid: 2, name: '台中物流中心', status: 'active' },
  ],
  rows: [
    {
      storeid: 1,
      warehouse_name: '台北物流中心',
      productid: 1,
      model: '100-100001084WOF',
      product_name: 'AMD Ryzen 7 9800X3D',
      brand: 'AMD',
      category: 'cpu',
      unit_price: 15990,
      on_hand_qty: 5,
      reserved_qty: 2,
      available_qty: 3,
      stock_value: 79950,
      is_low_stock: true,
    },
    {
      storeid: 2,
      warehouse_name: '台中物流中心',
      productid: 16,
      model: 'MZ-V9P2T0BW',
      product_name: 'Samsung 990 PRO 2TB SSD',
      brand: 'Samsung',
      category: 'ssd',
      unit_price: 5490,
      on_hand_qty: 20,
      reserved_qty: 1,
      available_qty: 19,
      stock_value: 109800,
      is_low_stock: false,
    },
  ],
  low_stock_items: [
    {
      storeid: 1,
      warehouse_name: '台北物流中心',
      productid: 1,
      model: '100-100001084WOF',
      product_name: 'AMD Ryzen 7 9800X3D',
      brand: 'AMD',
      category: 'cpu',
      unit_price: 15990,
      on_hand_qty: 5,
      reserved_qty: 2,
      available_qty: 3,
      stock_value: 79950,
      is_low_stock: true,
    },
  ],
}

const sampleProductSales = {
  from: null,
  to: null,
  category: null,
  storeid: null,
  sort: 'revenue_desc',
  summary: {
    total_products: 2,
    total_qty: 6,
    total_revenue: 32460,
  },
  rows: [
    {
      productid: 16,
      model: 'MZ-V9P2T0BW',
      product_name: 'Samsung 990 PRO 2TB SSD',
      brand: 'Samsung',
      category: 'ssd',
      total_qty: 5,
      paid_qty: 3,
      gift_qty: 2,
      order_count: 2,
      total_revenue: 16470,
    },
    {
      productid: 1,
      model: '100-100001084WOF',
      product_name: 'AMD Ryzen 7 9800X3D',
      brand: 'AMD',
      category: 'cpu',
      total_qty: 1,
      paid_qty: 1,
      gift_qty: 0,
      order_count: 1,
      total_revenue: 15990,
    },
  ],
}

let getSpy

beforeEach(() => {
  window.scrollTo = () => {}
  setActivePinia(createPinia())
  useAuthStore().setSession('token', { user_id: 1, name: '系統管理員', roles: ['admin'] })
  getSpy = vi.spyOn(api, 'get').mockImplementation(async (path, opts) => {
    if (path === '/admin/reports/stock') {
      return structuredClone(sampleStockReport)
    }
    if (path === '/admin/reports/products') {
      return {
        ...structuredClone(sampleProductSales),
        sort: opts?.query?.sort ?? 'revenue_desc',
      }
    }
    throw new Error(`Unexpected GET ${path}`)
  })
})

afterEach(() => vi.restoreAllMocks())

async function mountView() {
  const router = createAppRouter(createMemoryHistory())
  await router.push('/admin/reports/stock')
  const wrapper = mount(AdminStockReportsView, { global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}

describe('後台庫存報表與商品銷售統計（RPS-F-002、RPS-F-003）', () => {
  it('顯示庫存 KPI 卡片、低庫存警示區與完整庫存明細', async () => {
    const wrapper = await mountView()

    expect(wrapper.text()).toContain('庫存報表')
    expect(wrapper.text()).toContain('NT$259,750')
    expect(wrapper.find('[data-testid="low-stock-alert"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('AMD Ryzen 7 9800X3D')
    expect(wrapper.text()).toContain('Samsung 990 PRO 2TB SSD')
    expect(wrapper.text()).toContain('低庫存')
  })

  it('支援倉庫篩選、低庫存門檻與僅顯示低庫存勾選', async () => {
    const wrapper = await mountView()

    await wrapper.find('select[aria-label="篩選倉庫"]').setValue('2')
    await flushPromises()
    expect(getSpy.mock.calls.at(-1)).toEqual([
      '/admin/reports/stock',
      { query: { storeid: 2, low_stock_threshold: 5, only_low_stock: undefined } },
    ])

    await wrapper.find('input[aria-label="低庫存門檻"]').setValue('10')
    await wrapper.find('input[type="checkbox"]').setValue(true)
    await flushPromises()
    expect(getSpy.mock.calls.at(-1)).toEqual([
      '/admin/reports/stock',
      { query: { storeid: 2, low_stock_threshold: 10, only_low_stock: 'true' } },
    ])
  })

  it('倉管人員鎖定所屬倉庫且不顯示倉庫下拉選單', async () => {
    useAuthStore().setSession('token', { user_id: 3, name: '李倉管', roles: ['warehouse'] })
    getSpy.mockResolvedValueOnce({
      ...structuredClone(sampleStockReport),
      scope: { is_admin: false, storeid: 1 },
      warehouses: [{ storeid: 1, name: '台北物流中心', status: 'active' }],
    })

    const wrapper = await mountView()
    expect(wrapper.text()).toContain('所屬倉庫：台北物流中心')
    expect(wrapper.find('select[aria-label="篩選倉庫"]').exists()).toBe(false)
  })

  it('切換至商品銷售統計頁籤可檢視排行、切換排序與驗證日期區間', async () => {
    const wrapper = await mountView()

    await wrapper.findAll('[role="tab"]').find((b) => b.text() === '商品銷售統計').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="product-sales-panel"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('NT$32,460')
    expect(wrapper.text()).toContain('付費 3 / 贈品 2')

    await wrapper.findAll('button').find((b) => b.text() === '依銷量').trigger('click')
    await flushPromises()
    expect(getSpy.mock.calls.at(-1)).toEqual([
      '/admin/reports/products',
      { query: { from: undefined, to: undefined, sort: 'qty_desc', storeid: undefined } },
    ])

    await wrapper.find('input[aria-label="商品銷售開始日期"]').setValue('2024-06-30')
    await wrapper.find('input[aria-label="商品銷售結束日期"]').setValue('2024-06-01')
    await wrapper.find('[data-testid="product-sales-panel"] form').trigger('submit')
    expect(wrapper.text()).toContain('開始日期不可晚於結束日期')
  })

  it('庫存報表 API 失敗時顯示錯誤訊息', async () => {
    getSpy.mockRejectedValueOnce(new ApiError(500, '庫存報表載入失敗', { message: '庫存報表載入失敗' }))
    const wrapper = await mountView()
    expect(wrapper.find('[role="alert"]').text()).toContain('庫存報表載入失敗')
  })
})
