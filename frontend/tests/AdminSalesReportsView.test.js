import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { api, ApiError } from '@/api/client'
import { createAppRouter } from '@/router'
import { useAuthStore } from '@/stores/auth'
import AdminSalesReportsView from '@/views/admin/AdminSalesReportsView.vue'

const sampleReport = {
  period: 'day',
  from: null,
  to: null,
  summary: {
    total_orders: 4,
    total_sales: 10500,
    avg_order_value: 2625,
  },
  rows: [
    {
      period_start: '2026-12-29',
      storeid: 1,
      warehouse_name: '台北物流中心',
      order_count: 2,
      total_sales: 6300,
    },
    {
      period_start: '2026-12-29',
      storeid: 2,
      warehouse_name: '台中物流中心',
      order_count: 1,
      total_sales: 3150,
    },
    {
      period_start: '2026-12-28',
      storeid: 1,
      warehouse_name: '台北物流中心',
      order_count: 1,
      total_sales: 1050,
    },
  ],
}

let getSpy

beforeEach(() => {
  window.scrollTo = () => {}
  setActivePinia(createPinia())
  useAuthStore().setSession('token', { user_id: 2, name: '王小明', roles: ['sales'] })
  getSpy = vi.spyOn(api, 'get').mockImplementation(async (path, opts) => {
    if (path === '/admin/reports/sales') {
      return {
        ...structuredClone(sampleReport),
        period: opts?.query?.period ?? 'day',
      }
    }
    throw new Error(`Unexpected GET ${path}`)
  })
})

afterEach(() => vi.restoreAllMocks())

async function mountView() {
  const router = createAppRouter(createMemoryHistory())
  await router.push('/admin/reports/sales')
  const wrapper = mount(AdminSalesReportsView, { global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}

describe('後台銷售報表（RPS-F-001、WMBS-F-018）', () => {
  it('顯示總覽統計卡片、視覺化長條圖與期間／倉庫明細表格', async () => {
    const wrapper = await mountView()

    expect(wrapper.text()).toContain('銷售報表')
    expect(wrapper.text()).toContain('NT$10,500')
    expect(wrapper.text()).toContain('4 筆')
    expect(wrapper.text()).toContain('NT$2,625')
    expect(wrapper.find('[data-testid="period-chart"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="warehouse-chart"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('台北物流中心')
    expect(wrapper.text()).toContain('台中物流中心')
    expect(wrapper.text()).toContain('2026-12-29')
  })

  it('切換日／週／月與日期區間送出正確查詢參數，並擋下不合法日期區間', async () => {
    const wrapper = await mountView()

    await wrapper.findAll('button').find((b) => b.text() === '月報表').trigger('click')
    await flushPromises()
    expect(getSpy.mock.calls.at(-1)).toEqual([
      '/admin/reports/sales',
      { query: { period: 'month', from: undefined, to: undefined } },
    ])

    await wrapper.find('input[aria-label="開始日期"]').setValue('2026-12-31')
    await wrapper.find('input[aria-label="結束日期"]').setValue('2026-12-01')
    await wrapper.find('form').trigger('submit')
    expect(wrapper.text()).toContain('開始日期不可晚於結束日期')

    await wrapper.find('input[aria-label="開始日期"]').setValue('2026-12-01')
    await wrapper.find('input[aria-label="結束日期"]').setValue('2026-12-31')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(getSpy.mock.calls.at(-1)).toEqual([
      '/admin/reports/sales',
      { query: { period: 'month', from: '2026-12-01', to: '2026-12-31' } },
    ])
  })

  it('無銷售資料時顯示空狀態，API 失敗時顯示錯誤訊息', async () => {
    getSpy.mockResolvedValueOnce({
      period: 'day',
      from: null,
      to: null,
      summary: { total_orders: 0, total_sales: 0, avg_order_value: 0 },
      rows: [],
    })
    const emptyWrapper = await mountView()
    expect(emptyWrapper.text()).toContain('目前區間內沒有銷售資料')

    getSpy.mockRejectedValueOnce(new ApiError(500, '報表載入失敗', { message: '報表載入失敗' }))
    const errWrapper = await mountView()
    expect(errWrapper.find('[role="alert"]').text()).toContain('報表載入失敗')
  })

  it('可切換至商品銷售統計頁籤檢視各商品銷售排行（RPS-F-003）', async () => {
    getSpy.mockImplementation(async (path, opts) => {
      if (path === '/admin/reports/sales') {
        return { ...structuredClone(sampleReport), period: opts?.query?.period ?? 'day' }
      }
      if (path === '/admin/reports/products') {
        return {
          from: null,
          to: null,
          category: null,
          storeid: null,
          sort: 'revenue_desc',
          summary: { total_products: 1, total_qty: 3, total_revenue: 16470 },
          rows: [
            {
              productid: 16,
              model: 'MZ-V9P2T0BW',
              product_name: 'Samsung 990 PRO 2TB SSD',
              brand: 'Samsung',
              category: 'ssd',
              total_qty: 3,
              paid_qty: 3,
              gift_qty: 0,
              order_count: 2,
              total_revenue: 16470,
            },
          ],
        }
      }
      throw new Error(`Unexpected GET ${path}`)
    })

    const wrapper = await mountView()
    await wrapper.findAll('[role="tab"]').find((b) => b.text() === '商品銷售統計').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="product-sales-panel"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('Samsung 990 PRO 2TB SSD')
    expect(wrapper.text()).toContain('NT$16,470')
  })
})
