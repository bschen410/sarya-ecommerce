import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { api, ApiError } from '@/api/client'
import { createAppRouter } from '@/router'
import { useAuthStore } from '@/stores/auth'
import AccountView from '@/views/AccountView.vue'

const sampleLogs = [
  { log_id: 8, orderid: 6, points: -87, type: 'redeem', created_at: '2026-10-10T10:00:00.000Z' },
  { log_id: 7, orderid: 4, points: 332, type: 'earn', created_at: '2026-10-09T10:00:00.000Z' },
  { log_id: 5, orderid: 8, points: 50, type: 'refund', created_at: '2026-10-05T10:00:00.000Z' },
]

beforeEach(() => {
  window.scrollTo = () => {}
  setActivePinia(createPinia())
  useAuthStore().setSession('token', { user_id: 6, loginid: 'member01', name: '林小美', roles: ['customer'] })
})

afterEach(() => vi.restoreAllMocks())

async function mountAccount() {
  const router = createAppRouter(createMemoryHistory())
  await router.push('/account')
  const wrapper = mount(AccountView, { global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}

describe('會員中心沙幣紀錄（DPS-F-005、WMBS-F-010）', () => {
  it('切換至沙幣紀錄顯示餘額、異動明細與訂單明細連結', async () => {
    const getSpy = vi.spyOn(api, 'get').mockImplementation(async (path, opts) => {
      if (path === '/me/orders') {
        return { orders: [], pagination: { page: 1, limit: 20, total: 0, total_pages: 0 } }
      }
      if (path === '/account/coins') {
        const type = opts?.query?.type
        const logs = type ? sampleLogs.filter((l) => l.type === type) : sampleLogs
        return { sand_coin: 500, logs }
      }
      throw new ApiError(404, 'Not found')
    })

    const wrapper = await mountAccount()
    await wrapper.findAll('nav[aria-label="會員中心功能"] button').find((b) => b.text() === '沙幣紀錄').trigger('click')
    await flushPromises()

    expect(getSpy).toHaveBeenCalledWith('/account/coins', { query: { type: undefined } })
    expect(wrapper.text()).toContain('500 點')
    expect(wrapper.text()).toContain('訂單回饋')
    expect(wrapper.text()).toContain('結帳折抵')
    expect(wrapper.text()).toContain('取消退還')
    expect(wrapper.text()).toContain('+332 點')
    expect(wrapper.text()).toContain('-87 點')
    expect(wrapper.text()).toContain('+50 點')

    const orderLinks = wrapper.findAll('tbody a')
    expect(orderLinks).toHaveLength(3)
    expect(orderLinks[0].attributes('href')).toBe('/account/orders/6')
    expect(orderLinks[1].attributes('href')).toBe('/account/orders/4')
    expect(orderLinks[2].attributes('href')).toBe('/account/orders/8')
  })

  it('點擊類型篩選按鈕重新查詢並顯示對應紀錄與空狀態', async () => {
    const getSpy = vi.spyOn(api, 'get').mockImplementation(async (path, opts) => {
      if (path === '/me/orders') {
        return { orders: [], pagination: { page: 1, limit: 20, total: 0, total_pages: 0 } }
      }
      if (path === '/account/coins') {
        const type = opts?.query?.type
        if (type === 'refund') return { sand_coin: 500, logs: [] }
        const logs = type ? sampleLogs.filter((l) => l.type === type) : sampleLogs
        return { sand_coin: 500, logs }
      }
      throw new ApiError(404, 'Not found')
    })

    const wrapper = await mountAccount()
    await wrapper.findAll('nav[aria-label="會員中心功能"] button').find((b) => b.text() === '沙幣紀錄').trigger('click')
    await flushPromises()

    const filterButtons = wrapper.findAll('[aria-label="沙幣異動類型篩選"] button')
    await filterButtons.find((b) => b.text() === '訂單回饋').trigger('click')
    await flushPromises()

    expect(getSpy).toHaveBeenCalledWith('/account/coins', { query: { type: 'earn' } })
    expect(wrapper.findAll('tbody tr')).toHaveLength(1)
    expect(wrapper.text()).toContain('+332 點')
    expect(wrapper.text()).not.toContain('-87 點')

    await filterButtons.find((b) => b.text() === '取消退還').trigger('click')
    await flushPromises()

    expect(getSpy).toHaveBeenCalledWith('/account/coins', { query: { type: 'refund' } })
    expect(wrapper.text()).toContain('此類型目前沒有沙幣異動紀錄。')
  })

  it('載入失敗時顯示錯誤訊息與重新載入按鈕', async () => {
    let failOnce = true
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/me/orders') {
        return { orders: [], pagination: { page: 1, limit: 20, total: 0, total_pages: 0 } }
      }
      if (path === '/account/coins') {
        if (failOnce) {
          failOnce = false
          throw new ApiError(500, '載入沙幣失敗', { message: '載入沙幣失敗' })
        }
        return { sand_coin: 500, logs: sampleLogs }
      }
      throw new ApiError(404, 'Not found')
    })

    const wrapper = await mountAccount()
    await wrapper.findAll('nav[aria-label="會員中心功能"] button').find((b) => b.text() === '沙幣紀錄').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('載入沙幣失敗')
    await wrapper.find('[role="alert"] button').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('500 點')
    expect(wrapper.findAll('tbody tr')).toHaveLength(3)
  })
})
