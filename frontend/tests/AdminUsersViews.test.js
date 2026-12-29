import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { api } from '@/api/client'
import { useAuthStore } from '@/stores/auth'
import AdminEmployeesView from '@/views/admin/AdminEmployeesView.vue'
import AdminMembersView from '@/views/admin/AdminMembersView.vue'

const sampleWarehouses = [
  { storeid: 1, name: '台北物流中心', status: 'active' },
  { storeid: 2, name: '台中物流中心', status: 'active' },
]

const sampleEmployees = [
  {
    user_id: 1,
    loginid: 'admin',
    name: '系統管理員',
    email: 'admin@sarya.local',
    status: 'active',
    storeid: null,
    store_name: null,
    is_admin: true,
    roles: ['admin'],
  },
  {
    user_id: 2,
    loginid: 'sales01',
    name: '王小明',
    email: 'sales01@sarya.local',
    status: 'active',
    storeid: null,
    store_name: null,
    is_admin: false,
    roles: ['sales'],
  },
]

const sampleMembers = [
  {
    user_id: 6,
    loginid: 'member01',
    name: '林小美',
    email: 'member01@example.com',
    phone: '0912-345-678',
    sand_coin: 500,
    order_count: 3,
    status: 'active',
    registered_at: '2026-09-01T00:00:00.000Z',
  },
  {
    user_id: 7,
    loginid: 'member02',
    name: '黃大華',
    email: 'member02@example.com',
    phone: '0922-111-222',
    sand_coin: 0,
    order_count: 0,
    status: 'suspended',
    registered_at: '2026-10-01T00:00:00.000Z',
  },
]

beforeEach(() => {
  setActivePinia(createPinia())
  useAuthStore().setSession('token', { user_id: 1, loginid: 'admin', name: '系統管理員', roles: ['admin'] })
})

afterEach(() => vi.restoreAllMocks())

describe('後台員工帳號管理 AdminEmployeesView（AMS-F-006、WMBS-F-019、BR-021）', () => {
  it('顯示員工列表、停用自己按鈕禁用，並可新增與停用其他員工', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({
      employees: structuredClone(sampleEmployees),
      warehouses: structuredClone(sampleWarehouses),
    })
    const postSpy = vi.spyOn(api, 'post').mockResolvedValue({ user_id: 9, loginid: 'wh_new' })
    const patchSpy = vi.spyOn(api, 'patch').mockResolvedValue({ ...sampleEmployees[1], status: 'disabled' })

    const wrapper = mount(AdminEmployeesView)
    await flushPromises()

    expect(wrapper.text()).toContain('共 2 位員工')
    expect(wrapper.text()).toContain('sales01')

    // 停用自己按鈕被禁用
    const rows = wrapper.findAll('tbody tr')
    const adminDisableBtn = rows[0].findAll('button').find((b) => b.text() === '停用')
    expect(adminDisableBtn.attributes('disabled')).toBeDefined()

    // 停用 sales01
    const salesDisableBtn = rows[1].findAll('button').find((b) => b.text() === '停用')
    await salesDisableBtn.trigger('click')
    await flushPromises()
    expect(patchSpy).toHaveBeenCalledWith('/admin/employees/2/status', { status: 'disabled' })

    // 新增倉管員工
    await wrapper.findAll('button').find((b) => b.text() === '新增員工').trigger('click')
    const dialog = wrapper.find('[role="dialog"]')
    const inputs = dialog.findAll('input:not([type="checkbox"])')
    await inputs[0].setValue('wh_new')
    await inputs[1].setValue('Staff1234')
    await inputs[2].setValue('新倉管')
    await inputs[3].setValue('wh_new@sarya.local')
    const checkboxes = dialog.findAll('input[type="checkbox"]')
    await checkboxes[0].setValue(false) // 取消 sales
    await checkboxes[1].setValue(true) // 勾選 warehouse
    await dialog.find('#emp-storeid').setValue('1')
    await dialog.find('form').trigger('submit')
    await flushPromises()

    expect(postSpy).toHaveBeenCalledWith('/admin/employees', {
      loginid: 'wh_new',
      password: 'Staff1234',
      name: '新倉管',
      email: 'wh_new@sarya.local',
      roles: ['warehouse'],
      storeid: 1,
    })
  })
})

describe('後台會員管理 AdminMembersView（AMS-F-007、BR-021）', () => {
  it('顯示會員清單、沙幣餘額，並可停權或恢復會員', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ members: structuredClone(sampleMembers) })
    const patchSpy = vi.spyOn(api, 'patch').mockResolvedValue({ ...sampleMembers[0], status: 'suspended' })

    const wrapper = mount(AdminMembersView)
    await flushPromises()

    expect(wrapper.text()).toContain('共 2 位會員')
    expect(wrapper.text()).toContain('林小美')
    expect(wrapper.text()).toContain('500')
    expect(wrapper.text()).toContain('已停權')

    const rows = wrapper.findAll('tbody tr')
    await rows[0].find('button').trigger('click')
    await flushPromises()
    expect(patchSpy).toHaveBeenCalledWith('/admin/members/6/status', { status: 'suspended' })
    expect(wrapper.text()).toContain('已停權會員「member01」')
  })
})
