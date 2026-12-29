import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { api, ApiError } from '@/api/client'
import { createAppRouter } from '@/router'
import { useAuthStore } from '@/stores/auth'
import AccountView from '@/views/AccountView.vue'
import MemberOrderDetailView from '@/views/MemberOrderDetailView.vue'

const sampleOrderSummary = {
  orderid: 201,
  order_time: '2026-12-29T04:00:00.000Z',
  status: 'shipping',
  recipient: '林小美',
  ship_method: 'home_delivery',
  payment_method: 'credit_card',
  payment_status: 'paid',
  subtotal: 12780,
  discount_amt: 823,
  coin_used: 100,
  shipping_fee: 0,
  tax: 598,
  total: 12455,
  item_count: 2,
  distinct_item_count: 2,
  first_item_name: 'AMD Ryzen 5 7600 處理器',
  first_item_image: null,
  first_item_category: 'cpu',
}

const sampleOrderDetail = {
  ...sampleOrderSummary,
  recv_phone: '0912-345-678',
  ship_address: '106 台北市大安區忠孝東路三段 1 號',
  items_total: 11957,
  seasonal_discount: 0,
  items: [
    {
      productid: 2,
      product_name: 'AMD Ryzen 5 7600 處理器',
      image: null,
      category: 'cpu',
      unit_price: 7290,
      discount_code: null,
      quantity: 1,
      item_subtotal: 7290,
    },
    {
      productid: 16,
      product_name: 'Samsung 990 PRO 2TB SSD',
      image: null,
      category: 'ssd',
      unit_price: 5490,
      discount_code: 'SPCSSD85',
      quantity: 1,
      item_subtotal: 4667,
    },
  ],
  discounts: [
    { code: 'FREESHIP3000', type: 'shipping', description: '滿 3,000 元免運' },
    { code: 'SPCSSD85', type: 'special', description: 'SSD 85 折特價' },
  ],
  payment: {
    payment_id: 10,
    method: 'credit_card',
    amount: 12455,
    status: 'paid',
    txn_no: 'CC-TEST-201',
    created_at: '2026-12-29T04:00:00.000Z',
    paid_at: '2026-12-29T04:00:00.000Z',
  },
  shipments: [
    {
      shipment_id: 5,
      storeid: 1,
      store_name: '台北物流中心',
      carrier: '黑貓宅急便',
      tracking_no: 'TCAT-20261229-201',
      shipped_at: '2026-12-29T06:00:00.000Z',
      delivered_at: null,
    },
  ],
  logs: [
    { log_id: 1, old_status: null, new_status: 'received', changed_at: '2026-12-29T04:00:00.000Z' },
    { log_id: 2, old_status: 'received', new_status: 'processing', changed_at: '2026-12-29T05:00:00.000Z' },
    { log_id: 3, old_status: 'processing', new_status: 'shipping', changed_at: '2026-12-29T06:00:00.000Z' },
  ],
}

let router
let getSpy

beforeEach(() => {
  window.scrollTo = () => {}
  setActivePinia(createPinia())
  useAuthStore().setSession('token', { user_id: 6, name: '林小美', roles: ['customer'] })
  getSpy = vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/me/orders') {
      return {
        orders: [{ ...sampleOrderSummary }],
        pagination: { page: 1, limit: 20, total: 1, total_pages: 1 },
      }
    }
    if (path === '/me/orders/201') return structuredClone(sampleOrderDetail)
    throw new ApiError(404, '找不到訂單')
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

describe('會員訂單列表 AccountView（OMS-F-004、WMBS-F-008、WMBS-N-108）', () => {
  it('顯示會員訂單摘要、狀態徽章、金額與明細連結', async () => {
    const wrapper = await mountAt('/account', AccountView)
    expect(wrapper.text()).toContain('林小美，您好')
    expect(wrapper.text()).toContain('共 1 筆訂單')
    expect(wrapper.text()).toContain('訂單 #201')
    expect(wrapper.text()).toContain('AMD Ryzen 5 7600 處理器 等共 2 件商品')
    expect(wrapper.text()).toContain('出貨中')
    expect(wrapper.text()).toContain('NT$12,455')
    const link = wrapper.find('a[href="/account/orders/201"]')
    expect(link.exists()).toBe(true)
  })

  it('點擊狀態篩選標籤時重新查詢對應狀態', async () => {
    const wrapper = await mountAt('/account', AccountView)
    const tab = wrapper.findAll('button[role="tab"]').find((b) => b.text() === '出貨中')
    await tab.trigger('click')
    await flushPromises()

    const lastCall = getSpy.mock.calls.filter(([p]) => p === '/me/orders').at(-1)
    expect(lastCall[1].query).toEqual({ status: 'shipping', page: 1 })
  })
})

describe('會員訂單明細 MemberOrderDetailView（OMS-F-004、WMBS-N-108）', () => {
  it('顯示商品明細、金額拆解、付款資訊、出貨物流單號與狀態時間軸', async () => {
    const wrapper = await mountAt('/account/orders/201', MemberOrderDetailView)
    expect(wrapper.text()).toContain('訂單 #201')
    expect(wrapper.text()).toContain('訂單狀態追蹤')
    expect(wrapper.text()).toContain('AMD Ryzen 5 7600 處理器')
    expect(wrapper.text()).toContain('Samsung 990 PRO 2TB SSD')
    expect(wrapper.text()).toContain('黑貓宅急便')
    expect(wrapper.text()).toContain('TCAT-20261229-201')
    expect(wrapper.text()).toContain('CC-TEST-201')
    expect(wrapper.text()).toContain('滿 3,000 元免運')
    expect(wrapper.text()).toContain('由「處理中」變更')
  })

  it('查無訂單（404）時顯示找不到訂單提示', async () => {
    const wrapper = await mountAt('/account/orders/999', MemberOrderDetailView)
    expect(wrapper.text()).toContain('找不到訂單')
  })

  it.each(['received', 'processing'])('狀態為 %s 時顯示取消訂單按鈕，確認後呼叫 API 並更新訂單狀態', async (status) => {
    const cancellable = { ...structuredClone(sampleOrderDetail), status, shipments: [] }
    const cancelled = {
      ...structuredClone(cancellable),
      status: 'cancelled',
      payment: { ...cancellable.payment, status: 'refunded' },
      logs: [
        ...cancellable.logs,
        { log_id: 99, old_status: status, new_status: 'cancelled', changed_at: '2026-12-29T07:00:00.000Z' },
      ],
    }

    getSpy.mockImplementation(async (path) => {
      if (path === '/me/orders/201') return cancellable
      throw new ApiError(404, '找不到訂單')
    })
    const postSpy = vi.spyOn(api, 'post').mockResolvedValue(cancelled)

    const wrapper = await mountAt('/account/orders/201', MemberOrderDetailView)
    const cancelBtn = wrapper.findAll('button').find((b) => b.text() === '取消訂單')
    expect(cancelBtn).toBeTruthy()

    await cancelBtn.trigger('click')
    expect(wrapper.find('[role="dialog"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('確認取消訂單 #201？')
    expect(wrapper.text()).toContain('100 沙幣')

    const confirmBtn = wrapper.findAll('button').find((b) => b.text() === '確認取消訂單')
    await confirmBtn.trigger('click')
    await flushPromises()

    expect(postSpy).toHaveBeenCalledWith('/me/orders/201/cancel')
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('訂單已取消，預扣庫存已釋放')
    expect(wrapper.text()).toContain('已退還 100 沙幣')
    expect(wrapper.text()).toContain('已取消')
    expect(wrapper.findAll('button').some((b) => b.text() === '取消訂單')).toBe(false)
  })

  it.each(['shipping', 'closed', 'cancelled'])('狀態為 %s 時不顯示取消訂單按鈕', async (status) => {
    getSpy.mockImplementation(async (path) => {
      if (path === '/me/orders/201') return { ...structuredClone(sampleOrderDetail), status }
      throw new ApiError(404, '找不到訂單')
    })

    const wrapper = await mountAt('/account/orders/201', MemberOrderDetailView)
    expect(wrapper.findAll('button').some((b) => b.text() === '取消訂單')).toBe(false)
  })

  it('processing 但已有部分出貨紀錄時不顯示取消訂單按鈕；ATM 訂單取消後隱藏待付款提醒', async () => {
    const partialShipped = {
      ...structuredClone(sampleOrderDetail),
      status: 'processing',
      shipments: [{ shipment_id: 1, store_name: '台北物流中心', carrier: '黑貓宅急便', tracking_no: 'TCAT001', shipped_at: '2026-12-29T06:00:00.000Z' }],
    }
    getSpy.mockImplementation(async (path) => {
      if (path === '/me/orders/201') return partialShipped
      throw new ApiError(404, '找不到訂單')
    })

    const wrapper1 = await mountAt('/account/orders/201', MemberOrderDetailView)
    expect(wrapper1.findAll('button').some((b) => b.text() === '取消訂單')).toBe(false)

    const cancelledAtm = {
      ...structuredClone(sampleOrderDetail),
      status: 'cancelled',
      payment_method: 'atm',
      payment: {
        payment_id: 2,
        method: 'atm',
        amount: 4688,
        txn_no: '1234567890123456',
        status: 'pending',
        created_at: '2026-12-29T05:00:00.000Z',
        paid_at: null,
      },
    }
    getSpy.mockImplementation(async (path) => {
      if (path === '/me/orders/201') return cancelledAtm
      throw new ApiError(404, '找不到訂單')
    })

    const wrapper2 = await mountAt('/account/orders/201', MemberOrderDetailView)
    expect(wrapper2.text()).not.toContain('待付款：請於期限內完成 ATM 轉帳')
  })
})
