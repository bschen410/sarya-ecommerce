import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { api, ApiError } from '@/api/client'
import { createAppRouter } from '@/router'
import { useAuthStore } from '@/stores/auth'
import { useCartStore } from '@/stores/cart'
import StorefrontLayout from '@/layouts/StorefrontLayout.vue'
import QuotationView from '@/views/QuotationView.vue'

const MEMBER = { user_id: 6, name: '林小美', roles: ['customer'] }
const loginAs = (user) => useAuthStore().setSession('token', user)

const MOCK_PARTS_RESPONSE = {
  categories: [
    {
      code: 'cpu',
      name: 'CPU 處理器',
      products: [
        {
          productid: 1,
          model: '100-100001084WOF',
          name: 'AMD Ryzen 7 9800X3D 處理器',
          image: null,
          brand: 'AMD',
          category: 'cpu',
          price: 15990,
          sale_price: null,
          promotion: null,
          available_qty: 3,
          max_qty: 3,
          warranty_months: 36,
          sn_required: false,
          specs: [
            { field_id: 1, name: '腳位', value: 'AM5', unit: null },
            { field_id: 2, name: '核心數', value: '8', unit: '核' },
          ],
        },
        {
          productid: 2,
          model: '100-100001405WOF',
          name: 'AMD Ryzen 5 9600X 處理器',
          image: null,
          brand: 'AMD',
          category: 'cpu',
          price: 7290,
          sale_price: null,
          promotion: null,
          available_qty: 20,
          max_qty: 20,
          warranty_months: 36,
          sn_required: false,
          specs: [{ field_id: 1, name: '腳位', value: 'AM5', unit: null }],
        },
      ],
    },
    {
      code: 'gpu',
      name: '顯示卡',
      products: [
        {
          productid: 12,
          model: 'TUF-RTX5070TI',
          name: 'ASUS TUF RTX 5070 Ti 顯示卡',
          image: null,
          brand: 'ASUS',
          category: 'gpu',
          price: 29990,
          sale_price: 26391,
          promotion: { code: 'SPCGPU88', method: 'rate', description: '顯示卡限時特價 88 折', end_date: '2027-01-01' },
          available_qty: 10,
          max_qty: 10,
          warranty_months: 36,
          sn_required: true,
          specs: [{ field_id: 14, name: '顯存容量', value: '16', unit: 'GB' }],
        },
        {
          productid: 99,
          model: 'OUT-OF-STOCK',
          name: '缺貨測試顯示卡',
          image: null,
          brand: 'MSI',
          category: 'gpu',
          price: 19990,
          sale_price: null,
          promotion: null,
          available_qty: 0,
          max_qty: 0,
          warranty_months: 36,
          sn_required: true,
          specs: [],
        },
      ],
    },
    {
      code: 'storage',
      name: '儲存裝置',
      products: [
        {
          productid: 16,
          model: 'MZ-V9P2T0BW',
          name: 'Samsung 990 PRO 2TB SSD',
          image: null,
          brand: 'Samsung',
          category: 'ssd',
          price: 5490,
          sale_price: 4667,
          promotion: { code: 'SPCSSD85', method: 'rate', description: 'SSD 週年慶 85 折', end_date: '2027-01-01' },
          available_qty: 15,
          max_qty: 15,
          warranty_months: 60,
          sn_required: false,
          specs: [{ field_id: 16, name: '容量', value: '2000', unit: 'GB' }],
        },
      ],
    },
  ],
}

function setupApiMock() {
  vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/quotation/parts') return MOCK_PARTS_RESPONSE
    if (path === '/cart') return { items: [], discounts: [] }
    if (path === '/categories') return []
    throw new Error(`Unexpected GET ${path}`)
  })
  vi.spyOn(api, 'post').mockImplementation(async (path, body) => {
    if (path === '/quotation/to-cart') {
      const items = body.items.map(({ productid, quantity }) => {
        const all = MOCK_PARTS_RESPONSE.categories.flatMap((c) => c.products)
        const p = all.find((x) => x.productid === productid)
        return { ...p, quantity, issue: null }
      })
      return { items, discounts: [] }
    }
    throw new Error(`Unexpected POST ${path}`)
  })
}

async function mountQuotation(component = QuotationView) {
  const router = createAppRouter(createMemoryHistory())
  await router.push('/quotation')
  const wrapper = mount(component, { global: { plugins: [router] } })
  await flushPromises()
  return { wrapper, router }
}

beforeEach(() => {
  window.scrollTo = () => {}
  localStorage.clear()
  sessionStorage.clear()
  setActivePinia(createPinia())
  setupApiMock()
})
afterEach(() => vi.restoreAllMocks())

describe('線上估價頁（SCS-F-006～008、WMBS-N-104）', () => {
  it('公開可瀏覽，頁首導覽列顯示「線上估價」連結', async () => {
    const { wrapper, router } = await mountQuotation(StorefrontLayout)
    expect(router.currentRoute.value.name).toBe('quotation')
    expect(wrapper.findAll('a').some((a) => a.text() === '線上估價')).toBe(true)
    expect(wrapper.text()).toContain('線上估價（組裝電腦）')
    expect(wrapper.text()).toContain('尚未選擇任何零件')
  })

  it('挑選零件、調整數量與清除重設時，即時計算原價小計、特價折抵與估價總金額', async () => {
    const { wrapper } = await mountQuotation()

    // 選擇少量庫存 CPU（15,990，無特價）與特價顯示卡（原價 29,990，特價 26,391）
    await wrapper.get('select[aria-label="選擇 CPU 處理器"]').setValue('1')
    await wrapper.get('select[aria-label="選擇 顯示卡"]').setValue('12')

    expect(wrapper.text()).toContain('少量')
    expect(wrapper.text()).toContain('腳位：AM5')
    expect(wrapper.text()).toContain('核心數：8 核')
    expect(wrapper.text()).toContain('88 折')
    expect(wrapper.text()).toContain('原價小計（2 件）NT$45,980')
    expect(wrapper.text()).toContain('特價折抵-NT$3,599')
    expect(wrapper.text()).toContain('估價總金額NT$42,381')

    // 增加 CPU 數量為 2：原價 15990*2 + 29990 = 61970，特價後 31980 + 26391 = 58371
    await wrapper.get('button[aria-label="增加 CPU 處理器 數量"]').trigger('click')
    expect(wrapper.text()).toContain('原價小計（3 件）NT$61,970')
    expect(wrapper.text()).toContain('估價總金額NT$58,371')

    // 單項清除顯示卡
    await wrapper.get('button[aria-label="清除 顯示卡"]').trigger('click')
    expect(wrapper.text()).toContain('原價小計（2 件）NT$31,980')
    expect(wrapper.text()).not.toContain('特價折抵')

    // 全部重設
    await wrapper.findAll('button').find((b) => b.text() === '全部重設').trigger('click')
    expect(wrapper.text()).toContain('尚未選擇任何零件')
  })

  it('未登入點擊全部加入購物車時，暫存選單至 sessionStorage 並導向登入頁，返回後自動還原', async () => {
    const { wrapper, router } = await mountQuotation()
    await wrapper.get('select[aria-label="選擇 CPU 處理器"]').setValue('2')
    await wrapper.get('select[aria-label="選擇 儲存裝置"]').setValue('16')

    await wrapper.findAll('button').find((b) => b.text() === '全部加入購物車').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/login?redirect=/quotation'))
    expect(JSON.parse(sessionStorage.getItem('sarya_quotation_draft'))).toEqual({
      cpu: { productid: 2, qty: 1 },
      storage: { productid: 16, qty: 1 },
    })

    // 模擬登入後回到 /quotation，確認選單已自動還原
    loginAs(MEMBER)
    const { wrapper: restored } = await mountQuotation()
    expect(restored.text()).toContain('AMD Ryzen 5 9600X 處理器')
    expect(restored.text()).toContain('Samsung 990 PRO 2TB SSD')
    expect(restored.text()).toContain('估價總金額NT$11,957')
  })

  it('會員點擊全部加入購物車時，呼叫批次 API、更新購物車並顯示前往購物車連結', async () => {
    loginAs(MEMBER)
    const { wrapper } = await mountQuotation()
    await wrapper.get('select[aria-label="選擇 CPU 處理器"]').setValue('2')
    await wrapper.get('select[aria-label="選擇 儲存裝置"]').setValue('16')
    await wrapper.get('button[aria-label="增加 儲存裝置 數量"]').trigger('click')

    await wrapper.findAll('button').find((b) => b.text() === '全部加入購物車').trigger('click')
    await flushPromises()

    expect(api.post).toHaveBeenCalledWith('/quotation/to-cart', {
      items: [
        { productid: 2, quantity: 1 },
        { productid: 16, quantity: 2 },
      ],
    })
    const cart = useCartStore()
    expect(cart.count).toBe(3)
    expect(wrapper.get('[role="status"]').text()).toContain('已將所選零件全部加入購物車')
    expect(wrapper.findAll('a').some((a) => a.text().includes('前往購物車'))).toBe(true)
  })

  it('批次加入購物車回傳 409 時顯示錯誤訊息', async () => {
    loginAs(MEMBER)
    const { wrapper } = await mountQuotation()
    await wrapper.get('select[aria-label="選擇 CPU 處理器"]').setValue('1')

    api.post.mockRejectedValueOnce(new ApiError(409, '', { message: '「AMD Ryzen 7 9800X3D 處理器」超過可售數量，請減少數量' }))
    await wrapper.findAll('button').find((b) => b.text() === '全部加入購物車').trigger('click')
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toBe('「AMD Ryzen 7 9800X3D 處理器」超過可售數量，請減少數量')
  })
})
