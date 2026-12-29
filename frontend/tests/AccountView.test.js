import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { api } from '@/api/client'
import { createAppRouter } from '@/router'
import { useAuthStore } from '@/stores/auth'
import AccountView from '@/views/AccountView.vue'

describe('會員中心摘要與選單（AccountView）', () => {
  beforeEach(() => {
    localStorage.clear()
    window.scrollTo = () => {}
    setActivePinia(createPinia())
    vi.spyOn(api, 'get').mockResolvedValue({
      orders: [],
      pagination: { page: 1, limit: 20, total: 0, total_pages: 0 },
    })
  })

  afterEach(() => vi.restoreAllMocks())

  it('顯示會員頭像摘要、姓名、帳號與功能選單', async () => {
    const auth = useAuthStore()
    auth.setSession('demo-token', { name: '測試會員', loginid: 'member01', roles: ['customer'] })
    const router = createAppRouter(createMemoryHistory())
    await router.push('/account')
    const wrapper = mount(AccountView, { global: { plugins: [router] } })
    await flushPromises()

    expect(wrapper.text()).toContain('測試會員')
    expect(wrapper.text()).toContain('member01')
    expect(wrapper.text()).toContain('我的訂單')
    expect(wrapper.text()).toContain('沙幣紀錄')
    expect(wrapper.text()).toContain('個人資料')
    expect(wrapper.text()).toContain('修改密碼')
    expect(wrapper.text()).toContain('收件地址')
    wrapper.unmount()
  })

  it('登出時清除登入狀態並返回首頁', async () => {
    const auth = useAuthStore()
    auth.setSession('demo-token', { name: '測試會員', roles: ['customer'] })
    const router = createAppRouter(createMemoryHistory())
    await router.push('/account')
    const wrapper = mount(AccountView, { attachTo: document.body, global: { plugins: [router] } })
    await flushPromises()

    await wrapper.findAll('button').find((button) => button.text() === '登出').trigger('click')

    expect(auth.isLoggedIn).toBe(false)
    expect(localStorage.getItem('sarya.auth')).toBeNull()
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('home'))
    wrapper.unmount()
  })
})
