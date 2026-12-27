import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { createAppRouter } from '@/router'
import { useAuthStore } from '@/stores/auth'
import { demoOrders } from '@/mocks/orders'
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

  it('依狀態篩選訂單並可切回全部', async () => {
    const router = createAppRouter(createMemoryHistory())
    const wrapper = mount(AccountView, { global: { plugins: [router] } })
    const filters = wrapper.get('[aria-label="篩選訂單狀態"]')
    const filterButton = (label) => filters.findAll('button').find((button) => button.text() === label)
    const orderIds = () => wrapper.findAll('button[aria-controls^="order-details-"]')
      .map((button) => button.attributes('aria-controls'))

    expect(filterButton('全部').attributes('aria-pressed')).toBe('true')
    expect(orderIds()).toHaveLength(4)

    for (const [label, ids] of [
      ['進行中', ['SY20261128-0042', 'SY20261127-0031']],
      ['已結案', ['SY20261115-0017']],
      ['已取消', ['SY20261102-0008']],
    ]) {
      await filterButton(label).trigger('click')
      expect(filterButton(label).attributes('aria-pressed')).toBe('true')
      expect(orderIds()).toEqual(ids.map((id) => `order-details-${id}`))
    }

    await filterButton('全部').trigger('click')
    expect(orderIds()).toHaveLength(4)
    wrapper.unmount()
  })

  it('沒有符合狀態的訂單時顯示提示', async () => {
    const cancelledOrder = demoOrders.pop()
    try {
      const router = createAppRouter(createMemoryHistory())
      const wrapper = mount(AccountView, { global: { plugins: [router] } })
      const filters = wrapper.get('[aria-label="篩選訂單狀態"]')
      await filters.findAll('button').find((button) => button.text() === '已取消').trigger('click')

      expect(wrapper.text()).toContain('沒有符合條件的示範訂單')
      expect(wrapper.findAll('button[aria-controls^="order-details-"]')).toHaveLength(0)
      wrapper.unmount()
    } finally {
      demoOrders.push(cancelledOrder)
    }
  })

  it('進行中包含已接單、處理中和出貨中', async () => {
    const originalLength = demoOrders.length
    demoOrders.push(
      { ...demoOrders[0], id: 'received-demo', status: '已接單' },
      { ...demoOrders[0], id: 'processing-demo', status: '處理中' },
    )
    try {
      const router = createAppRouter(createMemoryHistory())
      const wrapper = mount(AccountView, { global: { plugins: [router] } })
      const filters = wrapper.get('[aria-label="篩選訂單狀態"]')
      await filters.findAll('button').find((button) => button.text() === '進行中').trigger('click')

      expect(wrapper.findAll('button[aria-controls^="order-details-"]')
        .map((button) => button.attributes('aria-controls'))).toEqual([
        'order-details-SY20261128-0042',
        'order-details-SY20261127-0031',
        'order-details-received-demo',
        'order-details-processing-demo',
      ])
      wrapper.unmount()
    } finally {
      demoOrders.splice(originalLength)
    }
  })

  it('已接單及處理中顯示取消訂單，其餘狀態顯示再買一次', () => {
    const originalLength = demoOrders.length
    demoOrders.push(
      { ...demoOrders[0], id: 'received-demo', status: '已接單' },
      { ...demoOrders[0], id: 'processing-demo', status: '處理中' },
    )
    try {
      const router = createAppRouter(createMemoryHistory())
      const wrapper = mount(AccountView, { global: { plugins: [router] } })

      for (const id of ['SY20261127-0031', 'received-demo', 'processing-demo']) {
        const button = wrapper.get(`#order-details-${id} button`)
        expect(button.text()).toBe('取消訂單')
        expect(button.attributes()).toHaveProperty('disabled')
      }
      for (const order of demoOrders.slice(0, originalLength).filter((order) => order.status !== '已接單')) {
        const button = wrapper.get(`#order-details-${order.id} button`)
        expect(button.text()).toBe('再買一次')
        expect(button.attributes()).toHaveProperty('disabled')
      }
      wrapper.unmount()
    } finally {
      demoOrders.splice(originalLength)
    }
  })
})
