import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { api } from '@/api/client'
import { createAppRouter } from '@/router'
import { useAuthStore } from '@/stores/auth'
import AdminInboundView from '@/views/admin/AdminInboundView.vue'

const metaResponse = {
  scope: { is_admin: true, storeid: null },
  warehouses: [
    { storeid: 1, name: '台北物流中心', status: 'active' },
    { storeid: 2, name: '台中物流中心', status: 'active' },
  ],
  products: [
    {
      productid: 1,
      model: '100-100001084WOF',
      name: 'AMD Ryzen 7 9800X3D',
      brand: 'AMD',
      category: 'cpu',
      status: 'on_shelf',
      sn_required: false,
    },
    {
      productid: 5,
      model: 'ROG STRIX B850-F',
      name: 'ASUS ROG STRIX B850-F 主機板',
      brand: 'ASUS',
      category: 'motherboard',
      status: 'on_shelf',
      sn_required: true,
    },
  ],
}

const recordsResponse = {
  scope: { is_admin: true, storeid: null },
  warehouses: metaResponse.warehouses,
  records: [
    {
      log_id: 301,
      storeid: 1,
      warehouse_name: '台北物流中心',
      productid: 1,
      model: '100-100001084WOF',
      product_name: 'AMD Ryzen 7 9800X3D',
      brand: 'AMD',
      sn_required: false,
      employee_id: 1,
      employee_name: '系統管理員',
      type: 'inbound',
      quantity: 5,
      qty_after: 10,
      source_type: 'purchase',
      source_id: 1001,
      logged_at: '2026-12-20T09:00:00Z',
    },
  ],
}

const serialResponse = {
  serial: {
    sn: 'SN005-1-0001',
    productid: 5,
    model: 'ROG STRIX B850-F',
    product_name: 'ASUS ROG STRIX B850-F 主機板',
    brand: 'ASUS',
    category: 'motherboard',
    sn_required: true,
    status: 'sold',
    storeid: null,
    warehouse_name: null,
    orderid: 1,
    line_no: 2,
  },
  order: {
    orderid: 1,
    line_no: 2,
    order_time: '2026-12-01T10:00:00Z',
    status: 'closed',
    ship_storeid: 1,
    ship_warehouse_name: '台北物流中心',
    unit_price: 9490,
    quantity: 1,
    item_subtotal: 9490,
    carrier: '黑貓宅急便',
    tracking_no: 'TCAT123456',
    shipped_at: '2026-12-02T08:00:00Z',
  },
  logs: [
    {
      log_id: 401,
      storeid: 1,
      warehouse_name: '台北物流中心',
      productid: 5,
      model: 'ROG STRIX B850-F',
      product_name: 'ASUS ROG STRIX B850-F 主機板',
      brand: 'ASUS',
      sn_required: true,
      employee_id: 3,
      employee_name: '李倉管',
      type: 'inbound',
      quantity: 4,
      qty_after: 4,
      source_type: 'purchase',
      source_id: null,
      logged_at: '2026-11-15T08:00:00Z',
    },
  ],
}

let getSpy
let postSpy

beforeEach(() => {
  window.scrollTo = () => {}
  setActivePinia(createPinia())
  useAuthStore().setSession('token', { user_id: 1, name: '系統管理員', roles: ['admin'] })

  getSpy = vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/admin/inbound/meta') return structuredClone(metaResponse)
    if (path === '/admin/inbound') return structuredClone(recordsResponse)
    if (path === '/admin/inbound/serials/SN005-1-0001') return structuredClone(serialResponse)
    throw new Error(`Unexpected GET ${path}`)
  })

  postSpy = vi.spyOn(api, 'post').mockImplementation(async (path, body) => {
    if (path === '/admin/inbound') {
      return {
        log: {
          log_id: 500,
          storeid: body.storeid,
          warehouse_name: '台北物流中心',
          productid: body.productid,
          product_name: body.productid === 5 ? 'ASUS ROG STRIX B850-F 主機板' : 'AMD Ryzen 7 9800X3D',
          quantity: body.quantity,
          qty_after: 12,
          type: 'inbound',
          source_type: 'purchase',
          source_id: body.source_id,
        },
        inventory: {
          productid: body.productid,
          storeid: body.storeid,
          on_hand_qty: 12,
          reserved_qty: 0,
          available_qty: 12,
        },
        serial_numbers: body.serial_numbers ?? [],
      }
    }
    throw new Error(`Unexpected POST ${path}`)
  })
})

afterEach(() => vi.restoreAllMocks())

async function mountView() {
  const router = createAppRouter(createMemoryHistory())
  await router.push('/admin/inbound')
  const wrapper = mount(AdminInboundView, { global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}

describe('後台進貨入庫與序號查詢頁面（WMS-F-004、WMS-F-007、WMS-F-009）', () => {
  it('管理員可選擇倉庫與商品辦理一般商品進貨入庫', async () => {
    const wrapper = await mountView()

    expect(wrapper.text()).toContain('進貨入庫與序號登錄')
    await wrapper.find('select[aria-label="選擇入庫倉庫"]').setValue('1')
    await wrapper.find('select[aria-label="選擇進貨商品"]').setValue('1')
    await wrapper.find('input[aria-label="進貨數量"]').setValue('3')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(postSpy).toHaveBeenCalledWith('/admin/inbound', {
      storeid: 1,
      productid: 1,
      quantity: 3,
      source_id: null,
      serial_numbers: undefined,
    })
    expect(wrapper.find('[role="status"]').text()).toContain('已完成進貨入庫')
  })

  it('填入選填進貨單號（數字）可正常送出不發生型別錯誤', async () => {
    const wrapper = await mountView()

    await wrapper.find('select[aria-label="選擇入庫倉庫"]').setValue('1')
    await wrapper.find('select[aria-label="選擇進貨商品"]').setValue('1')
    await wrapper.find('input[aria-label="進貨數量"]').setValue('2')
    await wrapper.find('#inbound-source-id').setValue('1001')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(postSpy).toHaveBeenCalledWith('/admin/inbound', {
      storeid: 1,
      productid: 1,
      quantity: 2,
      source_id: 1001,
      serial_numbers: undefined,
    })
  })

  it('需序號商品顯示序號輸入區，驗證筆數與重複序號後才可送出', async () => {
    const wrapper = await mountView()

    await wrapper.find('select[aria-label="選擇進貨商品"]').setValue('5')
    await wrapper.find('input[aria-label="進貨數量"]').setValue('2')
    await flushPromises()

    const textarea = wrapper.find('textarea[aria-label="產品序號清單"]')
    expect(textarea.exists()).toBe(true)
    const submitBtn = wrapper.find('button[type="submit"]')
    expect(submitBtn.attributes('disabled')).toBeDefined()

    // 輸入 1 筆（筆數不符）
    await textarea.setValue('SN-TEST-1')
    expect(wrapper.text()).toContain('已輸入 1 / 2 筆')
    expect(submitBtn.attributes('disabled')).toBeDefined()

    // 輸入重複序號
    await textarea.setValue('SN-TEST-1\nSN-TEST-1')
    expect(wrapper.text()).toContain('輸入清單中有重複序號')
    expect(submitBtn.attributes('disabled')).toBeDefined()

    // 輸入 2 筆不重複序號
    await textarea.setValue('SN-TEST-1\nSN-TEST-2')
    await flushPromises()
    expect(submitBtn.attributes('disabled')).toBeUndefined()

    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(postSpy).toHaveBeenCalledWith('/admin/inbound', {
      storeid: 1,
      productid: 5,
      quantity: 2,
      source_id: null,
      serial_numbers: ['SN-TEST-1', 'SN-TEST-2'],
    })
  })

  it('倉管人員模式隱藏倉庫選單並顯示所屬倉庫', async () => {
    getSpy.mockImplementation(async (path) => {
      if (path === '/admin/inbound/meta') {
        return {
          ...structuredClone(metaResponse),
          scope: { is_admin: false, storeid: 1 },
          warehouses: [structuredClone(metaResponse.warehouses[0])],
        }
      }
      if (path === '/admin/inbound') return structuredClone(recordsResponse)
      throw new Error(`Unexpected GET ${path}`)
    })

    const wrapper = await mountView()
    expect(wrapper.text()).toContain('所屬倉庫：台北物流中心')
    expect(wrapper.find('select[aria-label="選擇入庫倉庫"]').exists()).toBe(false)
  })

  it('可切換至進貨紀錄與序號查詢頁籤並顯示完整進銷紀錄', async () => {
    const wrapper = await mountView()

    // 進貨紀錄
    await wrapper.findAll('[role="tab"]').find((b) => b.text() === '進貨紀錄').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('AMD Ryzen 7 9800X3D')
    expect(wrapper.text()).toContain('#1001')

    // 序號查詢
    await wrapper.findAll('[role="tab"]').find((b) => b.text() === '序號查詢').trigger('click')
    await flushPromises()
    await wrapper.find('input[aria-label="查詢產品序號"]').setValue('SN005-1-0001')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(getSpy).toHaveBeenCalledWith('/admin/inbound/serials/SN005-1-0001')
    expect(wrapper.text()).toContain('已售出')
    expect(wrapper.text()).toContain('訂單 #1')
    expect(wrapper.text()).toContain('TCAT123456')
    expect(wrapper.text()).toContain('李倉管')
  })
})
