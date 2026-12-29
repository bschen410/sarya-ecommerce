import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { api, ApiError } from '@/api/client'
import AdminDiscountsView from '@/views/admin/AdminDiscountsView.vue'

const sampleDiscounts = [
  {
    code: 'FREESHIP3000',
    type: 'shipping',
    description: '全站滿 NT$3,000 免運',
    start_date: '2026-11-01',
    end_date: '2027-08-31',
    threshold: 3000,
    method: 'free_shipping',
    rate: null,
    state: 'active',
    products: [],
  },
  {
    code: 'SPCGPU88',
    type: 'special',
    description: '顯示卡限時特價 88 折',
    start_date: '2026-12-20',
    end_date: '2027-01-20',
    threshold: null,
    method: 'rate',
    rate: 0.88,
    state: 'active',
    products: [{ productid: 12, name: 'ASUS RTX 5070 Ti', brand: 'ASUS', price: 29990 }],
  },
]

const sampleProducts = [
  { productid: 1, name: 'AMD Ryzen 7 9800X3D', brand: 'AMD', model: '9800X3D', price: 15990 },
  { productid: 12, name: 'ASUS RTX 5070 Ti', brand: 'ASUS', model: 'RTX5070TI', price: 29990 },
]

let getSpy

beforeEach(() => {
  getSpy = vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/admin/discounts') return { discounts: structuredClone(sampleDiscounts) }
    if (path === '/admin/products') return { products: sampleProducts, brands: ['AMD', 'ASUS'] }
    throw new Error(`Unexpected GET ${path}`)
  })
})

afterEach(() => vi.restoreAllMocks())

async function mountView() {
  const wrapper = mount(AdminDiscountsView)
  await flushPromises()
  return wrapper
}

describe('後台優惠活動管理（DPS-F-001~003、WMBS-F-014、BR-007）', () => {
  it('顯示活動列表、類型與優惠內容摘要', async () => {
    const wrapper = await mountView()
    expect(wrapper.text()).toContain('共 2 個活動')
    expect(wrapper.text()).toContain('FREESHIP3000')
    expect(wrapper.text()).toContain('滿 NT$3,000 免運')
    expect(wrapper.text()).toContain('SPCGPU88')
    expect(wrapper.text()).toContain('特價 88 折（1 項商品）')
  })

  it('篩選類型與狀態送出正確參數', async () => {
    const wrapper = await mountView()
    await wrapper.find('select[aria-label="篩選活動類型"]').setValue('special')
    await wrapper.find('select[aria-label="篩選活動狀態"]').setValue('active')
    await flushPromises()

    const lastCall = getSpy.mock.calls.filter(([p]) => p === '/admin/discounts').at(-1)
    expect(lastCall[1].query).toEqual({ keyword: undefined, type: 'special', state: 'active' })
  })

  it('新增特價活動（留空自動產生折扣碼）並送出 POST /admin/discounts', async () => {
    const postSpy = vi.spyOn(api, 'post').mockResolvedValue({ code: 'SPECABC123' })
    const wrapper = await mountView()

    await wrapper.findAll('button').find((b) => b.text().includes('新增活動')).trigger('click')
    const dialog = wrapper.find('[role="dialog"]')

    await dialog.find('#disc-desc').setValue('處理器 9 折特價')
    await dialog.find('#disc-start').setValue('2027-03-01')
    await dialog.find('#disc-end').setValue('2027-03-15')
    await dialog.find('#disc-special-rate').setValue('0.9')
    await dialog.find('input[type="checkbox"]').setValue(true)
    await dialog.find('form').trigger('submit')
    await flushPromises()

    expect(postSpy).toHaveBeenCalledWith(
      '/admin/discounts',
      expect.objectContaining({
        type: 'special',
        description: '處理器 9 折特價',
        method: 'rate',
        rate: 0.9,
        productids: [1],
      }),
    )
    expect(wrapper.text()).toContain('SPECABC123')
  })

  it('特價期間重疊回傳 409 BR-007 時於表單顯示錯誤訊息', async () => {
    vi.spyOn(api, 'post').mockRejectedValue(
      new ApiError(409, '商品 12 已參加期間重疊的特價活動 SPCGPU88', {
        code: 'BR-007',
        message: '商品 12 已參加期間重疊的特價活動 SPCGPU88',
      }),
    )
    const wrapper = await mountView()
    await wrapper.findAll('button').find((b) => b.text().includes('新增活動')).trigger('click')
    const dialog = wrapper.find('[role="dialog"]')

    await dialog.find('#disc-desc').setValue('衝突活動')
    await dialog.find('#disc-start').setValue('2027-01-01')
    await dialog.find('#disc-end').setValue('2027-01-10')
    await dialog.find('#disc-special-rate').setValue('0.85')
    await dialog.findAll('input[type="checkbox"]')[1].setValue(true)
    await dialog.find('form').trigger('submit')
    await flushPromises()

    expect(dialog.find('[role="alert"]').text()).toContain('BR-007')
    expect(dialog.find('[role="alert"]').text()).toContain('SPCGPU88')
  })

  it('刪除活動呼叫 DELETE /admin/discounts/:code', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const delSpy = vi.spyOn(api, 'delete').mockResolvedValue({ message: '折扣活動已刪除', code: 'FREESHIP3000' })
    const wrapper = await mountView()

    await wrapper.findAll('button').find((b) => b.text() === '刪除').trigger('click')
    await flushPromises()

    expect(delSpy).toHaveBeenCalledWith('/admin/discounts/FREESHIP3000')
    expect(wrapper.text()).toContain('折扣活動已刪除')
  })
})
