import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { api, ApiError } from '@/api/client'
import { createAppRouter } from '@/router'
import { useAuthStore } from '@/stores/auth'
import AdminOrdersView from '@/views/admin/AdminOrdersView.vue'
import AdminOrderDetailView from '@/views/admin/AdminOrderDetailView.vue'

const sampleOrderSummary = {
  orderid: 101,
  customer_id: 6,
  customer_name: '林小美',
  customer_loginid: 'member01',
  customer_email: 'member01@example.com',
  order_time: '2026-12-29T04:00:00.000Z',
  status: 'received',
  recipient: '林小美',
  recv_phone: '0912-345-678',
  ship_method: 'home_delivery',
  payment_method: 'credit_card',
  payment_status: 'paid',
  subtotal: 9990,
  discount_amt: 0,
  coin_used: 0,
  shipping_fee: 0,
  tax: 500,
  total: 10490,
  item_count: 1,
}

const sampleOrderDetail = {
  ...sampleOrderSummary,
  ship_address: '106 台北市大安區忠孝東路三段 1 號',
  items: [
    {
      line_no: 1,
      productid: 15,
      product_name: 'ASUS DUAL GeForce RTX 4060 O8G 顯示卡',
      image: null,
      category: 'gpu',
      unit_price: 9990,
      quantity: 1,
      item_subtotal: 9990,
      discount_code: null,
      reserved_storeid: 1,
      reserved_store_name: '台北物流中心',
      ship_storeid: null,
      ship_store_name: null,
    },
  ],
  discounts: [],
  payment: {
    payment_id: 1,
    method: 'credit_card',
    amount: 10490,
    status: 'paid',
    txn_no: 'CC-TEST-001',
    created_at: '2026-12-29T04:00:00.000Z',
    paid_at: '2026-12-29T04:00:00.000Z',
  },
  logs: [
    {
      log_id: 1,
      old_status: null,
      new_status: 'received',
      changed_at: '2026-12-29T04:00:00.000Z',
      employee_id: null,
      employee_name: null,
    },
  ],
}

let router
let getSpy

beforeEach(() => {
  window.scrollTo = () => {}
  setActivePinia(createPinia())
  useAuthStore().setSession('token', { user_id: 2, name: '王小明', roles: ['sales'] })
  getSpy = vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/admin/orders') return { orders: [{ ...sampleOrderSummary }] }
    if (path === '/admin/orders/101') return structuredClone(sampleOrderDetail)
    throw new Error(`Unexpected GET ${path}`)
  })
})

afterEach(() => vi.restoreAllMocks())

async function mountAt(path, component) {
  router = createAppRouter(createMemoryHistory())
  await router.push(path)
  const wrapper = mount(component, { global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}

describe('後台訂單列表（OMS-F-002、WMBS-F-013）', () => {
  it('顯示訂單列表、會員與狀態標籤', async () => {
    const wrapper = await mountAt('/admin/orders', AdminOrdersView)
    expect(wrapper.text()).toContain('共 1 筆訂單')
    expect(wrapper.text()).toContain('#101')
    expect(wrapper.text()).toContain('林小美')
    expect(wrapper.text()).toContain('NT$10,490')
    expect(wrapper.text()).toContain('已接收')
  })

  it('依狀態、日期區間與會員篩選送出正確參數，且擋下不合法日期區間', async () => {
    const wrapper = await mountAt('/admin/orders', AdminOrdersView)

    await wrapper.find('input[aria-label="開始日期"]').setValue('2026-12-30')
    await wrapper.find('input[aria-label="結束日期"]').setValue('2026-12-01')
    await wrapper.find('form').trigger('submit')
    expect(wrapper.text()).toContain('開始日期不可晚於結束日期')

    await wrapper.find('input[aria-label="開始日期"]').setValue('2026-12-01')
    await wrapper.find('input[aria-label="結束日期"]').setValue('2026-12-30')
    await wrapper.find('input[type="search"]').setValue('member01')
    await wrapper.find('select[aria-label="篩選訂單狀態"]').setValue('received')
    await flushPromises()

    const lastCall = getSpy.mock.calls.filter(([p]) => p === '/admin/orders').at(-1)
    expect(lastCall[1].query).toEqual({
      customer: 'member01',
      status: 'received',
      from: '2026-12-01',
      to: '2026-12-30',
    })
  })
})

describe('後台訂單明細與狀態更新（OMS-F-003、OMS-F-006、BR-010）', () => {
  it('顯示商品明細、配貨倉庫、付款與狀態異動紀錄', async () => {
    const wrapper = await mountAt('/admin/orders/101', AdminOrderDetailView)
    expect(wrapper.text()).toContain('訂單 #101')
    expect(wrapper.text()).toContain('ASUS DUAL GeForce RTX 4060 O8G 顯示卡')
    expect(wrapper.text()).toContain('台北物流中心')
    expect(wrapper.text()).toContain('CC-TEST-001')
    expect(wrapper.text()).toContain('狀態異動紀錄')
  })

  it('點擊「開始處理」呼叫 PATCH /admin/orders/101/status 並更新畫面', async () => {
    const patchSpy = vi.spyOn(api, 'patch').mockResolvedValue({
      ...structuredClone(sampleOrderDetail),
      status: 'processing',
      logs: [
        ...sampleOrderDetail.logs,
        {
          log_id: 2,
          old_status: 'received',
          new_status: 'processing',
          changed_at: '2026-12-29T05:00:00.000Z',
          employee_id: 2,
          employee_name: '王小明',
        },
      ],
    })

    const wrapper = await mountAt('/admin/orders/101', AdminOrderDetailView)
    await wrapper.findAll('button').find((b) => b.text() === '開始處理').trigger('click')
    await flushPromises()

    expect(patchSpy).toHaveBeenCalledWith('/admin/orders/101/status', { status: 'processing' })
    expect(wrapper.text()).toContain('訂單狀態已更新為「處理中」')
    expect(wrapper.text()).toContain('王小明')
  })

  it('後端回傳 409 BR-010 時顯示錯誤訊息', async () => {
    vi.spyOn(api, 'patch').mockRejectedValue(
      new ApiError(409, '訂單狀態不可由 received 變更為 closed', {
        code: 'BR-010',
        message: '訂單狀態不可由 received 變更為 closed',
      }),
    )
    const wrapper = await mountAt('/admin/orders/101', AdminOrderDetailView)
    await wrapper.findAll('button').find((b) => b.text() === '開始處理').trigger('click')
    await flushPromises()

    expect(wrapper.find('[role="alert"]').text()).toContain('BR-010')
    expect(wrapper.find('[role="alert"]').text()).toContain('訂單狀態不可由 received 變更為 closed')
  })
})
