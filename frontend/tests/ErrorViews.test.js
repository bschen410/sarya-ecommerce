import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { createAppRouter } from '@/router'
import { useAuthStore } from '@/stores/auth'
import ForbiddenView from '@/views/ForbiddenView.vue'
import NotFoundView from '@/views/NotFoundView.vue'

function setup() {
  window.scrollTo = () => {}
  localStorage.clear()
  sessionStorage.clear()
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createAppRouter(createMemoryHistory())
  return { pinia, router, auth: useAuthStore() }
}

describe('ForbiddenView (403)', () => {
  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
  })

  it('顯示 403 訊息並只提供回首頁與回上一頁操作', async () => {
    const { pinia, router, auth } = setup()
    auth.setSession('token', { user_id: 1, name: '王小明', roles: ['customer'] })

    await router.push('/admin/orders')
    await router.isReady()
    expect(router.currentRoute.value.name).toBe('forbidden')

    const wrapper = mount(ForbiddenView, { global: { plugins: [pinia, router] } })
    expect(wrapper.text()).toContain('403')
    expect(wrapper.text()).toContain('沒有權限存取此頁面')

    const links = wrapper.findAll('a')
    const buttons = wrapper.findAll('button')
    expect(links).toHaveLength(1)
    expect(links[0].text()).toBe('回首頁')
    expect(buttons).toHaveLength(1)
    expect(buttons[0].text()).toBe('回上一頁')
  })

  it('點擊回上一頁時觸發返回導航', async () => {
    const { pinia, router } = setup()
    await router.push('/forbidden')
    await router.isReady()

    const backSpy = vi.spyOn(router, 'back').mockImplementation(() => {})
    vi.spyOn(window.history, 'length', 'get').mockReturnValue(2)

    const wrapper = mount(ForbiddenView, { global: { plugins: [pinia, router] } })
    await wrapper.find('button').trigger('click')
    expect(backSpy).toHaveBeenCalledTimes(1)
  })
})

describe('NotFoundView (404)', () => {
  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
  })

  it('顯示 404 訊息並只提供回首頁與回上一頁操作', async () => {
    const { pinia, router } = setup()
    await router.push('/no-such-page')
    await router.isReady()
    expect(router.currentRoute.value.name).toBe('not-found')

    const wrapper = mount(NotFoundView, { global: { plugins: [pinia, router] } })
    expect(wrapper.text()).toContain('404')
    expect(wrapper.text()).toContain('找不到您要瀏覽的頁面')

    const links = wrapper.findAll('a')
    const buttons = wrapper.findAll('button')
    expect(links).toHaveLength(1)
    expect(links[0].text()).toBe('回首頁')
    expect(buttons).toHaveLength(1)
    expect(buttons[0].text()).toBe('回上一頁')
  })

  it('點擊回上一頁時觸發返回導航', async () => {
    const { pinia, router } = setup()
    await router.push('/no-such-page')
    await router.isReady()

    const backSpy = vi.spyOn(router, 'back').mockImplementation(() => {})
    vi.spyOn(window.history, 'length', 'get').mockReturnValue(2)

    const wrapper = mount(NotFoundView, { global: { plugins: [pinia, router] } })
    await wrapper.find('button').trigger('click')
    expect(backSpy).toHaveBeenCalledTimes(1)
  })
})
