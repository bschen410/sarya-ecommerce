import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { api, ApiError } from '@/api/client'
import { createAppRouter } from '@/router'
import { useAuthStore } from '@/stores/auth'
import AccountView from '@/views/AccountView.vue'

const sampleProfile = {
  user_id: 6,
  loginid: 'member01',
  name: '林小美',
  email: 'member01@example.com',
  phone: '0912-345-678',
  sand_coin: 500,
  registered_at: '2026-09-01T00:00:00.000Z',
}

const sampleAddresses = [
  {
    address_id: 1,
    recipient: '林小美',
    recv_phone: '0912-345-678',
    zip_code: '106',
    detail: '台北市大安區忠孝東路三段 1 號',
  },
  {
    address_id: 2,
    recipient: '林小美（公司）',
    recv_phone: '0912-345-678',
    zip_code: '110',
    detail: '台北市信義區信義路五段 7 號',
  },
]

let addressesState

beforeEach(() => {
  window.scrollTo = () => {}
  setActivePinia(createPinia())
  useAuthStore().setSession('token', { user_id: 6, loginid: 'member01', name: '林小美', roles: ['customer'] })
  addressesState = structuredClone(sampleAddresses)

  vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/me/orders') {
      return { orders: [], pagination: { page: 1, limit: 20, total: 0, total_pages: 0 } }
    }
    if (path === '/account/profile') return structuredClone(sampleProfile)
    if (path === '/addresses') return structuredClone(addressesState)
    throw new ApiError(404, 'Not found')
  })
})

afterEach(() => vi.restoreAllMocks())

async function mountAccount() {
  const router = createAppRouter(createMemoryHistory())
  await router.push('/account')
  const wrapper = mount(AccountView, { global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}

describe('會員中心個人資料、修改密碼與收件地址（AMS-F-004）', () => {
  it('切換至個人資料並更新姓名與手機，同步更新 auth store', async () => {
    const patchSpy = vi.spyOn(api, 'patch').mockResolvedValue({
      ...sampleProfile,
      name: '林美美',
      phone: '0912-999-888',
    })
    const wrapper = await mountAccount()

    await wrapper.findAll('nav[aria-label="會員中心功能"] button').find((b) => b.text() === '個人資料').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('member01')
    expect(wrapper.text()).toContain('500 點')

    const inputs = wrapper.findAll('form input')
    await inputs[0].setValue('林美美')
    await inputs[2].setValue('0912999888')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(patchSpy).toHaveBeenCalledWith('/account/profile', {
      name: '林美美',
      email: 'member01@example.com',
      phone: '0912999888',
    })
    expect(wrapper.text()).toContain('個人資料已更新')
    expect(useAuthStore().user.name).toBe('林美美')
  })

  it('切換至修改密碼並送出 PATCH /account/password', async () => {
    const patchSpy = vi.spyOn(api, 'patch').mockResolvedValue({ message: '密碼已更新' })
    const wrapper = await mountAccount()

    await wrapper.findAll('nav[aria-label="會員中心功能"] button').find((b) => b.text() === '修改密碼').trigger('click')
    await flushPromises()

    const inputs = wrapper.findAll('form input')
    await inputs[0].setValue('Sarya1234')
    await inputs[1].setValue('NewPass5678')
    await inputs[2].setValue('NewPass5678')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(patchSpy).toHaveBeenCalledWith('/account/password', {
      current_password: 'Sarya1234',
      new_password: 'NewPass5678',
    })
    expect(wrapper.text()).toContain('密碼已更新')
  })

  it('切換至收件地址可新增、編輯與刪除地址', async () => {
    const postSpy = vi.spyOn(api, 'post').mockImplementation(async (path, body) => {
      const created = { address_id: 3, ...body }
      addressesState.push(created)
      return created
    })
    const deleteSpy = vi.spyOn(api, 'delete').mockImplementation(async () => {
      addressesState = addressesState.filter((a) => a.address_id !== 2)
      return null
    })

    const wrapper = await mountAccount()
    await wrapper.findAll('nav[aria-label="會員中心功能"] button').find((b) => b.text() === '收件地址').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('台北市大安區忠孝東路三段 1 號')
    expect(wrapper.text()).toContain('台北市信義區信義路五段 7 號')

    // 新增地址
    await wrapper.findAll('button').find((b) => b.text() === '新增收件地址').trigger('click')
    const inputs = wrapper.findAll('form input')
    await inputs[0].setValue('林新收件人')
    await inputs[1].setValue('0911-222-333')
    await inputs[2].setValue('220')
    await inputs[3].setValue('新北市板橋區中山路一段 1 號')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(postSpy).toHaveBeenCalledWith('/addresses', {
      recipient: '林新收件人',
      recv_phone: '0911-222-333',
      zip_code: '220',
      detail: '新北市板橋區中山路一段 1 號',
    })
    expect(wrapper.text()).toContain('已新增收件地址')

    // 刪除第二筆地址
    const delButtons = wrapper.findAll('article button').filter((b) => b.text() === '刪除')
    await delButtons[1].trigger('click')
    await flushPromises()

    expect(deleteSpy).toHaveBeenCalledWith('/addresses/2')
    expect(wrapper.text()).toContain('已刪除收件地址')
  })
})
