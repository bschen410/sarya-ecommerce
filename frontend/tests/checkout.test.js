import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { api, ApiError } from '@/api/client'
import { createAppRouter } from '@/router'
import { useAuthStore } from '@/stores/auth'
import { validateCard } from '@/utils/validators'
import CartView from '@/views/CartView.vue'
import CheckoutView from '@/views/CheckoutView.vue'
import OrderCompleteView from '@/views/OrderCompleteView.vue'
import { mockCartApi } from './fixtures/cartApi'

const ADDRESSES = [
  { address_id: 1, recipient: '林小美', recv_phone: '0912-345-678', zip_code: '106', detail: '台北市大安區 1 號' },
  { address_id: 2, recipient: '林小美（公司）', recv_phone: '0912-345-678', zip_code: '110', detail: '台北市信義區 7 號' },
]
const quoteFor = ({ ship_method, coin_used }) => {
  const shipping_fee = { home_delivery: 100, store_pickup: 60 }[ship_method]
  return {
    items: [{ productid: 29, name: 'Lian Li UNI FAN', image: null, category: 'fan', quantity: 1, gift_quantity: 1, final_price: 2590 }],
    items_total: 2590, seasonal_discount: 0, coin_used, shipping_fee, tax: 130, total: 2720 + shipping_fee - coin_used,
    shipping_fees: { home_delivery: 100, store_pickup: 60 }, coin_balance: 500, max_coin: 500,
    discounts: [{ code: 'SPCFANBOGO', type: 'special', description: 'ARGB 風扇買一送一' }],
  }
}
const ORDER = {
  orderid: 77, order_time: '2026-12-28T06:00:00Z', status: 'received', recipient: '林小美', recv_phone: '0912-345-678',
  ship_address: '106 台北市大安區 1 號', ship_method: 'home_delivery', payment_method: 'atm',
  items_total: 2590, seasonal_discount: 0, coin_used: 0, shipping_fee: 100, tax: 130, total: 2820,
  items: [
    { productid: 29, product_name: 'Lian Li UNI FAN', category: 'fan', image: null, unit_price: 2590, quantity: 1, item_subtotal: 2590 },
    { productid: 29, product_name: 'Lian Li UNI FAN', category: 'fan', image: null, unit_price: 0, quantity: 1, item_subtotal: 0 },
  ],
  discounts: [],
  payment: { method: 'atm', amount: 2820, status: 'pending', txn_no: '9881234567890123', created_at: '2026-12-28T06:00:00Z', paid_at: null },
}

let router
let handlers // 各 API 的回應，測試可個別覆寫

async function open(View, path) {
  router = createAppRouter(createMemoryHistory())
  await router.push(path)
  const wrapper = mount(View, { global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}
const openCheckout = () => open(CheckoutView, '/checkout?items=29')
const calls = (path) => api.post.mock.calls.filter(([p]) => p === path).map(([, body]) => body)
const field = (wrapper, label) =>
  wrapper.get(`#${wrapper.findAll('label').find((l) => l.text() === label).attributes('for')}`)
const option = (wrapper, value) => wrapper.get(`input[type="radio"][value="${value}"]`)
const checkbox = (wrapper, text) => wrapper.findAll('label').find((l) => l.text().includes(text)).get('input')
async function clickText(wrapper, text) {
  await wrapper.findAll('button').find((b) => b.text() === text).trigger('click')
  await flushPromises()
}
async function applyCode(wrapper, code) {
  await field(wrapper, '折扣碼').setValue(code)
  await wrapper.get('form').trigger('submit')
  await flushPromises()
}

beforeEach(() => {
  window.scrollTo = () => {}
  localStorage.clear()
  sessionStorage.clear()
  setActivePinia(createPinia())
  mockCartApi({ 29: 1 })
  handlers = {
    'GET /addresses': () => ADDRESSES.map((a) => ({ ...a })),
    'POST /addresses': (body) => ({ address_id: 9, ...body }),
    'POST /checkout/preview': quoteFor,
    'POST /orders': () => ORDER,
    'GET /orders/77': () => ORDER,
  }
  for (const method of ['get', 'post']) {
    const original = api[method].getMockImplementation()
    api[method].mockImplementation(async (path, ...args) => {
      const handler = handlers[`${method.toUpperCase()} ${path}`]
      return handler ? handler(...args) : original(path, ...args)
    })
  }
  useAuthStore().setSession('token', { user_id: 6, name: '林小美', roles: ['customer'] })
})
afterEach(() => vi.restoreAllMocks())

describe('從購物車前往結帳', () => {
  it('帶上勾選的商品；沒有勾選時不能結帳', async () => {
    mockCartApi({ 13: 1, 29: 1 })
    const wrapper = await open(CartView, '/cart')
    const button = wrapper.findAll('button').find((b) => b.text() === '前往結帳')
    await wrapper.get('input[aria-label^="選擇 MSI"]').setValue(false)
    await wrapper.get('input[aria-label^="選擇 Lian Li"]').setValue(false)
    expect(button.attributes('disabled')).toBeDefined()
    await wrapper.get('input[aria-label^="選擇 Lian Li"]').setValue(true)
    await button.trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/checkout?items=29'))
  })
})

describe('結帳頁（WMBS-N-106）', () => {
  it('未登入導向登入頁；沒有指定商品時回購物車', async () => {
    await openCheckout()
    await router.push('/')
    useAuthStore().logout()
    await router.push('/checkout?items=29')
    expect(router.currentRoute.value.name).toBe('login')

    useAuthStore().setSession('token', { user_id: 6, name: '林小美', roles: ['customer'] })
    await open(CheckoutView, '/checkout')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('cart'))
  })

  it('顯示後端試算的金額，改變配送方式時重新試算', async () => {
    const wrapper = await openCheckout()
    expect(calls('/checkout/preview')).toEqual([{ productids: [29], ship_method: 'home_delivery', coin_used: 0, discount_code: '' }])
    expect(wrapper.text()).toContain('應付總額NT$2,820')
    expect(wrapper.text()).toContain('稅額（5%）NT$130')
    expect(wrapper.text()).toContain('另贈 1 件')
    expect(wrapper.text()).toContain('SPCFANBOGO ARGB 風扇買一送一')

    await option(wrapper, 'store_pickup').setValue()
    await flushPromises()
    expect(wrapper.text()).toContain('應付總額NT$2,780')
  })

  it('沙幣預設折抵上限，超過時修正為上限', async () => {
    const wrapper = await openCheckout()
    await checkbox(wrapper, '使用沙幣折抵').setValue(true)
    await flushPromises()
    expect(wrapper.text()).toContain('應付總額NT$2,320')
    const input = wrapper.get('input[aria-label="沙幣折抵數量"]')
    await input.setValue('200')
    await flushPromises()
    expect(calls('/checkout/preview').at(-1).coin_used).toBe(200)
    await input.setValue('9999')
    expect(input.element.value).toBe('500')
    await input.setValue('-5')
    expect(input.element.value).toBe('0')
  })

  it('折扣碼：有效時顯示已套用，無效時顯示原因且不影響金額', async () => {
    const wrapper = await openCheckout()
    await applyCode(wrapper, 'spcfanbogo')
    expect(wrapper.text()).toContain('已套用 SPCFANBOGO：ARGB 風扇買一送一')
    expect(calls('/checkout/preview').at(-1).discount_code).toBe('SPCFANBOGO')

    handlers['POST /checkout/preview'] = (body) => {
      if (body.discount_code) throw new ApiError(409, '', { message: '折扣碼已過期' })
      return quoteFor(body)
    }
    await applyCode(wrapper, 'OLD')
    expect(wrapper.text()).toContain('折扣碼已過期')
    expect(wrapper.text()).not.toContain('已套用 SPCFANBOGO')
    expect(wrapper.text()).toContain('應付總額NT$2,820')
  })

  it('送出訂單後到完成頁；信用卡資料不會送到後端', async () => {
    const wrapper = await openCheckout()
    await option(wrapper, '2').setValue()
    await field(wrapper, '卡號').setValue('4111 1111 1111 1111')
    await field(wrapper, '有效期限').setValue('12 / 99')
    await field(wrapper, '安全碼').setValue('987')
    await checkbox(wrapper, '我已閱讀並同意').setValue(true)
    await clickText(wrapper, '確認下單')

    expect(calls('/orders')).toEqual([{
      productids: [29], ship_method: 'home_delivery', coin_used: 0, discount_code: '',
      address_id: 2, payment_method: 'credit_card', expected_total: 2820,
    }])
    expect(JSON.stringify(api.post.mock.calls)).not.toMatch(/4111|987/)
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toContain('4111')
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/orders/77/complete'))
  })

  it('卡片資料錯誤或未同意條款時不送出；ATM 不需要卡片資料', async () => {
    const wrapper = await openCheckout()
    await clickText(wrapper, '確認下單')
    expect(wrapper.text()).toContain('卡號須為 16 碼數字')
    await option(wrapper, 'atm').setValue()
    await clickText(wrapper, '確認下單')
    expect(wrapper.text()).toContain('請先同意購物條款與隱私權政策')
    expect(calls('/orders')).toEqual([])

    await checkbox(wrapper, '我已閱讀並同意').setValue(true)
    await clickText(wrapper, '確認下單')
    expect(calls('/orders')[0].payment_method).toBe('atm')
  })

  it('連點確認下單只送出一次', async () => {
    const wrapper = await openCheckout()
    let respond
    handlers['POST /orders'] = () => new Promise((resolve) => { respond = resolve })
    await option(wrapper, 'atm').setValue()
    await checkbox(wrapper, '我已閱讀並同意').setValue(true)
    const button = wrapper.findAll('button').find((b) => b.text() === '確認下單')
    button.trigger('click')
    button.trigger('click')
    await flushPromises()
    expect(calls('/orders')).toHaveLength(1)
    respond(ORDER)
  })

  it('金額已變更（409）時更新金額並留在本頁，再次確認後才用新金額送出', async () => {
    const wrapper = await openCheckout()
    await option(wrapper, 'atm').setValue()
    await checkbox(wrapper, '我已閱讀並同意').setValue(true)
    handlers['POST /checkout/preview'] = (body) => ({ ...quoteFor(body), total: 3000 })
    handlers['POST /orders'] = ({ expected_total }) => {
      if (expected_total !== 3000) throw new ApiError(409, '', { message: '訂單金額已變更，請重新確認後再送出' })
      return ORDER
    }
    await clickText(wrapper, '確認下單')
    expect(wrapper.text()).toContain('訂單金額已變更，請重新確認後再送出')
    expect(wrapper.text()).toContain('應付總額NT$3,000')
    expect(router.currentRoute.value.name).toBe('checkout')
    await clickText(wrapper, '確認下單')
    expect(calls('/orders').map((b) => b.expected_total)).toEqual([2820, 3000])
  })

  it('商品不能購買時顯示原因並可回購物車', async () => {
    handlers['POST /checkout/preview'] = () => { throw new ApiError(409, '', { message: '「風扇」庫存不足，請回購物車調整' }) }
    const wrapper = await openCheckout()
    expect(wrapper.get('[role="alert"]').text()).toContain('「風扇」庫存不足')
    expect(wrapper.findAll('a').some((a) => a.text() === '回購物車')).toBe(true)
  })

  it('沙幣餘額在其他地方用掉時，取消折抵並重新試算', async () => {
    const wrapper = await openCheckout()
    handlers['POST /checkout/preview'] = (body) => {
      if (body.coin_used) throw new ApiError(409, '', { message: '沙幣餘額不足' })
      return quoteFor(body)
    }
    await checkbox(wrapper, '使用沙幣折抵').setValue(true)
    await flushPromises()
    expect(wrapper.text()).toContain('沙幣餘額不足，已取消沙幣折抵與折扣碼')
    expect(wrapper.text()).toContain('應付總額NT$2,820')
  })

  it('沒有地址時直接顯示新增表單，儲存後自動選取', async () => {
    handlers['GET /addresses'] = () => []
    const wrapper = await openCheckout()
    await field(wrapper, '收件人').setValue('王小美')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.text()).toContain('手機格式不正確')
    expect(calls('/addresses')).toEqual([])

    await field(wrapper, '收件電話').setValue('0912345678')
    await field(wrapper, '郵遞區號').setValue('106')
    await field(wrapper, '地址').setValue('台北市 1 號')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(option(wrapper, '9').element.checked).toBe(true)
    expect(wrapper.text()).not.toContain('儲存地址')
  })
})

describe('完成訂單', () => {
  it('ATM 顯示虛擬帳號、金額與期限，贈品另外標示', async () => {
    const text = (await open(OrderCompleteView, '/orders/77/complete')).text()
    expect(text).toContain('訂單已成立')
    expect(text).toContain('9881 2345 6789 0123')
    expect(text).toContain('轉帳金額NT$2,820')
    expect(text).toContain('付款期限')
    expect(text).toContain('贈品')
  })

  it('信用卡顯示已付款，不顯示轉帳資訊', async () => {
    handlers['GET /orders/77'] = () => ({ ...ORDER, payment: { ...ORDER.payment, method: 'credit_card', status: 'paid' } })
    const text = (await open(OrderCompleteView, '/orders/77/complete')).text()
    expect(text).toContain('信用卡（已付款）')
    expect(text).not.toContain('虛擬帳號')
  })

  it('找不到訂單（包括別人的訂單）與伺服器錯誤', async () => {
    handlers['GET /orders/77'] = () => { throw new ApiError(404, '找不到訂單') }
    expect((await open(OrderCompleteView, '/orders/77/complete')).text()).toContain('找不到訂單')
    handlers['GET /orders/77'] = () => { throw new ApiError(500, '') }
    expect((await open(OrderCompleteView, '/orders/77/complete')).text()).toContain('訂單載入失敗')
  })
})

describe('validateCard()', () => {
  const now = new Date(2026, 11, 28)
  const check = (fields) => validateCard({ number: '4111-1111 11111111', expiry: '12/26', cvc: '123', ...fields }, now)

  it('有效期限到當月底為止', () => {
    expect(check()).toEqual({ number: '', expiry: '', cvc: '' })
    expect(check({ expiry: '11 / 26' }).expiry).toBe('卡片已過期')
    expect(check({ expiry: '13/27' }).expiry).toBe('格式為 MM / YY')
  })

  it('卡號與安全碼的格式', () => {
    expect(check({ number: '4111' }).number).not.toBe('')
    expect(check({ cvc: '12a' }).cvc).not.toBe('')
  })
})
