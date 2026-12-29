import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { api } from '@/api/client'
import { createAppRouter } from '@/router'
import { useAuthStore } from '@/stores/auth'
import AdminShipmentsView from '@/views/admin/AdminShipmentsView.vue'

const pickingResponse = {
  scope: { is_admin: true, storeid: null },
  warehouses: [
    { storeid: 1, name: '台北物流中心', status: 'active' },
    { storeid: 2, name: '台中物流中心', status: 'active' },
  ],
  picking_lists: [
    {
      orderid: 12,
      order_time: '2026-12-28T09:00:00Z',
      status: 'processing',
      customer_name: '林小美',
      recipient: '林小美',
      recv_phone: '0912345678',
      ship_address: '台北市大安區忠孝東路三段 1 號',
      ship_method: 'home_delivery',
      storeid: 1,
      warehouse_name: '台北物流中心',
      total_item_count: 2,
      remaining_other_warehouse_items: 1,
      is_split_order: true,
      items: [
        {
          line_no: 1,
          productid: 10,
          model: 'RTX-5080',
          product_name: 'ASUS RTX 5080',
          quantity: 1,
          sn_required: true,
          bin_id: 1,
          bin_code: 'A-1-1',
          storage_bin: 'A-1-1',
          available_serials: ['SN-GPU-001', 'SN-GPU-002'],
        },
      ],
    },
  ],
}

const shipmentsResponse = {
  scope: { is_admin: true, storeid: null },
  warehouses: [
    { storeid: 1, name: '台北物流中心', status: 'active' },
    { storeid: 2, name: '台中物流中心', status: 'active' },
  ],
  shipments: [
    {
      shipment_id: 50,
      orderid: 11,
      storeid: 1,
      warehouse_name: '台北物流中心',
      carrier: '黑貓宅急便',
      tracking_no: 'TCAT-9999',
      employee_id: 3,
      employee_name: '李倉管',
      shipped_at: '2026-12-28T11:30:00Z',
      delivered_at: null,
      order_status: 'shipping',
      recipient: '王小明',
      ship_method: 'home_delivery',
      item_count: 1,
      items: [
        {
          line_no: 1,
          productid: 10,
          product_name: 'ASUS RTX 5080',
          quantity: 1,
          serials: ['SN-GPU-009'],
        },
      ],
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
    if (path === '/admin/shipments/picking-lists') return structuredClone(pickingResponse)
    if (path === '/admin/shipments') return structuredClone(shipmentsResponse)
    throw new Error(`Unexpected GET ${path}`)
  })
  postSpy = vi.spyOn(api, 'post').mockResolvedValue({
    shipment: { shipment_id: 51, orderid: 12, storeid: 1, carrier: '黑貓宅急便', tracking_no: 'TCAT-1234' },
    order_status: 'processing',
    remaining_unshipped_items: 1,
    shipped_line_nos: [1],
  })
})

afterEach(() => vi.restoreAllMocks())

async function mountView() {
  const router = createAppRouter(createMemoryHistory())
  await router.push('/admin/shipments')
  const wrapper = mount(AdminShipmentsView, { global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}

describe('後台揀貨單與出貨作業（WMS-F-005、WMS-F-007、PLS-F-005）', () => {
  it('顯示待揀貨清單、儲位、拆倉提醒與序號資訊，並支援完成出貨提交', async () => {
    const wrapper = await mountView()

    expect(wrapper.text()).toContain('揀貨單與出貨作業')
    expect(wrapper.text()).toContain('訂單 #12')
    expect(wrapper.text()).toContain('A-1-1')
    expect(wrapper.text()).toContain('拆倉訂單（尚有 1 項在其他倉庫）')
    expect(wrapper.text()).toContain('需序號 1 組（在庫 2 組）')

    // 開啟出貨彈窗
    await wrapper.findAll('button').find((b) => b.text() === '進行出貨').trigger('click')
    await flushPromises()

    const dialog = wrapper.find('[role="dialog"]')
    expect(dialog.exists()).toBe(true)

    await dialog.find('#ship-carrier').setValue('黑貓宅急便')
    await dialog.find('#ship-tracking').setValue('TCAT-1234')
    await dialog.findAll('button').find((b) => b.text() === 'SN-GPU-001').trigger('click')

    await dialog.find('form').trigger('submit.prevent')
    await flushPromises()

    expect(postSpy).toHaveBeenCalledWith('/admin/shipments', {
      orderid: 12,
      storeid: 1,
      carrier: '黑貓宅急便',
      tracking_no: 'TCAT-1234',
      serials: [{ line_no: 1, sns: ['SN-GPU-001'] }],
    })
    expect(wrapper.text()).toContain('尚有 1 項明細待其他倉庫出貨')
  })

  it('可切換至已出貨紀錄頁籤並顯示物流與序號明細', async () => {
    const wrapper = await mountView()

    await wrapper.findAll('[role="tab"]').find((b) => b.text().includes('已出貨紀錄')).trigger('click')
    await flushPromises()

    expect(getSpy).toHaveBeenCalledWith('/admin/shipments', {
      query: { storeid: undefined, orderid: undefined, limit: undefined },
    })
    expect(wrapper.text()).toContain('TCAT-9999')
    expect(wrapper.text()).toContain('SN-GPU-009')
    expect(wrapper.text()).toContain('李倉管')
  })

  it('倉管人員模式隱藏倉庫篩選下拉選單並顯示所屬倉庫', async () => {
    getSpy.mockImplementation(async (path) => {
      if (path === '/admin/shipments/picking-lists') {
        return {
          ...structuredClone(pickingResponse),
          scope: { is_admin: false, storeid: 1 },
          warehouses: [{ storeid: 1, name: '台北物流中心', status: 'active' }],
        }
      }
      throw new Error(`Unexpected GET ${path}`)
    })

    const wrapper = await mountView()
    expect(wrapper.text()).toContain('所屬倉庫：台北物流中心')
    expect(wrapper.find('select[aria-label="篩選揀貨倉庫"]').exists()).toBe(false)
  })
})
