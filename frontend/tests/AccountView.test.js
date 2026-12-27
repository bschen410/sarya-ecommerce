import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { createAppRouter } from '@/router'
import { useAuthStore } from '@/stores/auth'
import AccountView from '@/views/AccountView.vue'

describe('會員中心選單', () => {
  beforeEach(() => {
    localStorage.clear()
    window.scrollTo = () => {}
    setActivePinia(createPinia())
  })

  it('登出時清除登入狀態並返回首頁', async () => {
    const auth = useAuthStore()
    auth.setSession('demo-token', { name: '測試會員', roles: ['customer'] })
    const router = createAppRouter(createMemoryHistory())
    await router.push('/account')
    const wrapper = mount(AccountView, { attachTo: document.body, global: { plugins: [router] } })

    await wrapper.findAll('button').find((button) => button.text() === '登出').trigger('click')

    expect(auth.isLoggedIn).toBe(false)
    expect(localStorage.getItem('sarya.auth')).toBeNull()
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('home'))
    wrapper.unmount()
  })

  it('可展開與收合示範訂單明細', async () => {
    const router = createAppRouter(createMemoryHistory())
    const wrapper = mount(AccountView, { attachTo: document.body, global: { plugins: [router] } })
    const first = wrapper.get('button[aria-controls="order-details-SY20261128-0042"]')
    const second = wrapper.get('button[aria-controls="order-details-SY20261115-0017"]')
    const firstDetails = wrapper.get('#order-details-SY20261128-0042')
    const secondDetails = wrapper.get('#order-details-SY20261115-0017')

    expect(first.attributes('aria-expanded')).toBe('true')
    expect(firstDetails.isVisible()).toBe(true)
    expect(secondDetails.isVisible()).toBe(false)

    await second.trigger('click')
    expect(firstDetails.isVisible()).toBe(false)
    expect(second.attributes('aria-expanded')).toBe('true')
    expect(secondDetails.isVisible()).toBe(true)

    await second.trigger('click')
    expect(second.attributes('aria-expanded')).toBe('false')
    expect(secondDetails.isVisible()).toBe(false)
    wrapper.unmount()
  })
})
