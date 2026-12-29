import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { api, ApiError } from '@/api/client'
import { createAppRouter } from '@/router'
import { useAuthStore } from '@/stores/auth'
import MemberOrderDetailView from '@/views/MemberOrderDetailView.vue'
import AdminReviewsView from '@/views/admin/AdminReviewsView.vue'

const closedOrderDetail = {
  orderid: 1,
  order_time: '2026-11-20T04:00:00.000Z',
  status: 'closed',
  recipient: '林小美',
  recv_phone: '0912-345-678',
  ship_address: '106 台北市大安區忠孝東路三段 1 號',
  ship_method: 'home_delivery',
  payment_method: 'credit_card',
  subtotal: 14780,
  discount_amt: 0,
  coin_used: 0,
  shipping_fee: 0,
  tax: 739,
  total: 15519,
  items_total: 14780,
  seasonal_discount: 0,
  items: [
    {
      productid: 3,
      product_name: 'Intel Core Ultra 7 265K 20核 處理器',
      image: null,
      category: 'cpu',
      unit_price: 11490,
      discount_code: null,
      quantity: 1,
      item_subtotal: 11490,
      reviewed: true,
      review: {
        review_id: 1,
        rating: 5,
        comment: '效能強大',
        created_at: '2026-11-25T04:00:00.000Z',
      },
    },
    {
      productid: 9,
      product_name: 'Kingston FURY Beast DDR5-6000 32GB 記憶體',
      image: null,
      category: 'ram',
      unit_price: 3290,
      discount_code: null,
      quantity: 1,
      item_subtotal: 3290,
      reviewed: false,
      review: null,
    },
  ],
  discounts: [],
  payment: {
    payment_id: 1,
    method: 'credit_card',
    amount: 15519,
    status: 'paid',
    txn_no: 'CC-SEED-0001',
    created_at: '2026-11-20T04:00:00.000Z',
    paid_at: '2026-11-20T04:00:00.000Z',
  },
  shipments: [],
  logs: [
    { log_id: 1, old_status: null, new_status: 'received', changed_at: '2026-11-20T04:00:00.000Z' },
    { log_id: 4, old_status: 'shipping', new_status: 'closed', changed_at: '2026-11-24T04:00:00.000Z' },
  ],
}

const sampleAdminReviews = [
  {
    review_id: 1,
    orderid: 1,
    productid: 3,
    product_name: 'Intel Core Ultra 7 265K 20核 處理器',
    product_brand: 'Intel',
    product_model: 'BX80768265K',
    customer_id: 6,
    customer_name: '林小美',
    customer_loginid: 'member01',
    rating: 5,
    comment: '<b>效能強大</b>',
    created_at: '2026-11-25T04:00:00.000Z',
  },
  {
    review_id: 2,
    orderid: 2,
    productid: 13,
    product_name: 'MSI GeForce RTX 5060 Ti 顯示卡',
    product_brand: 'MSI',
    product_model: 'RTX5060TI-16G',
    customer_id: 7,
    customer_name: '黃大華',
    customer_loginid: 'member02',
    rating: 4,
    comment: null,
    created_at: '2026-12-01T04:00:00.000Z',
  },
]

async function mountAt(path, component) {
  const router = createAppRouter(createMemoryHistory())
  await router.push(path)
  const wrapper = mount(component, { global: { plugins: [router] } })
  await flushPromises()
  return { wrapper, router }
}

afterEach(() => vi.restoreAllMocks())

describe('會員訂單明細頁撰寫評價 MemberOrderDetailView（RVS-F-001、BR-019）', () => {
  beforeEach(() => {
    window.scrollTo = () => {}
    setActivePinia(createPinia())
    useAuthStore().setSession('token', { user_id: 6, name: '林小美', roles: ['customer'] })
  })

  it('已結案訂單顯示已評價狀態與撰寫評價按鈕，送出後更新為已評價', async () => {
    vi.spyOn(api, 'get').mockResolvedValue(structuredClone(closedOrderDetail))
    const postSpy = vi.spyOn(api, 'post').mockResolvedValue({
      review_id: 99,
      orderid: 1,
      productid: 9,
      rating: 4,
      comment: '記憶體穩定好用',
      created_at: '2026-12-29T08:00:00.000Z',
    })

    const { wrapper } = await mountAt('/account/orders/1', MemberOrderDetailView)
    expect(wrapper.text()).toContain('已評價')
    expect(wrapper.text()).toContain('★★★★★')

    const writeBtn = wrapper.findAll('button').find((b) => b.text() === '撰寫評價')
    expect(writeBtn).toBeTruthy()
    await writeBtn.trigger('click')

    // 選擇 4 星並填寫評論
    await wrapper.find('button[aria-label="4 星"]').trigger('click')
    await wrapper.find('textarea#review-comment').setValue('記憶體穩定好用')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(postSpy).toHaveBeenCalledWith('/reviews', {
      orderid: 1,
      productid: 9,
      rating: 4,
      comment: '記憶體穩定好用',
    })
    expect(wrapper.text()).toContain('已完成「Kingston FURY Beast DDR5-6000 32GB 記憶體」的商品評價')
    expect(wrapper.text()).toContain('★★★★☆')
    expect(wrapper.findAll('button').find((b) => b.text() === '撰寫評價')).toBeUndefined()
  })

  it('評價送出失敗時顯示錯誤訊息，維持未評價狀態', async () => {
    vi.spyOn(api, 'get').mockResolvedValue(structuredClone(closedOrderDetail))
    vi.spyOn(api, 'post').mockRejectedValue(new ApiError(409, '', { message: '此訂單商品已評價過，無法重複評價' }))

    const { wrapper } = await mountAt('/account/orders/1', MemberOrderDetailView)
    await wrapper.findAll('button').find((b) => b.text() === '撰寫評價').trigger('click')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(wrapper.find('[role="alert"]').text()).toContain('此訂單商品已評價過，無法重複評價')
  })

  it('非已結案訂單不顯示撰寫評價按鈕', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ ...structuredClone(closedOrderDetail), status: 'shipping' })
    const { wrapper } = await mountAt('/account/orders/1', MemberOrderDetailView)
    expect(wrapper.findAll('button').find((b) => b.text() === '撰寫評價')).toBeUndefined()
  })
})

describe('後台評價管理頁 AdminReviewsView（RVS-F-002、WMBS-N-503）', () => {
  beforeEach(() => {
    window.scrollTo = () => {}
    setActivePinia(createPinia())
    useAuthStore().setSession('token', { user_id: 2, name: '王業務', roles: ['sales'] })
  })

  it('載入評價列表、顯示平均星等並跳脫評論內容', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({
      reviews: structuredClone(sampleAdminReviews),
      summary: { total: 2, avg_rating: 4.5 },
    })

    const { wrapper } = await mountAt('/admin/reviews', AdminReviewsView)
    expect(wrapper.text()).toContain('共 2 則評價')
    expect(wrapper.text()).toContain('★ 4.5')
    expect(wrapper.text()).toContain('Intel Core Ultra 7 265K 20核 處理器')
    expect(wrapper.text()).toContain('林小美')
    expect(wrapper.text()).toContain('訂單 #1')
    expect(wrapper.text()).toContain('<b>效能強大</b>')
    expect(wrapper.find('td b').exists()).toBe(false)
    expect(wrapper.text()).toContain('（無文字評論）')
  })

  it('可依評分與關鍵字篩選評價，並驗證商品編號格式', async () => {
    const getSpy = vi.spyOn(api, 'get').mockResolvedValue({
      reviews: structuredClone(sampleAdminReviews),
      summary: { total: 2, avg_rating: 4.5 },
    })

    const { wrapper } = await mountAt('/admin/reviews', AdminReviewsView)

    await wrapper.find('input[aria-label="搜尋關鍵字"]').setValue('Intel')
    await wrapper.find('select[aria-label="篩選評分"]').setValue('5')
    await flushPromises()

    const lastCall = getSpy.mock.calls.at(-1)
    expect(lastCall[0]).toBe('/admin/reviews')
    expect(lastCall[1].query).toMatchObject({ keyword: 'Intel', rating: '5' })

    // 非法商品編號不應送出請求
    const callsBefore = getSpy.mock.calls.length
    await wrapper.find('input[aria-label="商品編號"]').setValue('abc')
    await wrapper.find('form').trigger('submit')
    expect(wrapper.find('[role="alert"]').text()).toContain('商品編號必須為正整數')
    expect(getSpy.mock.calls.length).toBe(callsBefore)
  })

  it('後台評價管理路由限銷售人員與管理員存取', async () => {
    for (const [roles, expected] of [
      [['sales'], 'admin-reviews'],
      [['warehouse'], 'forbidden'],
      [['customer'], 'forbidden'],
      [['admin'], 'admin-reviews'],
    ]) {
      const router = createAppRouter(createMemoryHistory())
      useAuthStore().setSession('token', { user_id: 1, name: 'user', roles })
      await router.push('/admin/reviews')
      expect(router.currentRoute.value.name).toBe(expected)
    }
  })
})
