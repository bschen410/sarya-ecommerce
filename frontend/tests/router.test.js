import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { createAppRouter } from '@/router'
import { useAuthStore } from '@/stores/auth'

function login(roles) {
  useAuthStore().setSession('token', { user_id: 1, name: 'test', roles })
}

describe('路由權限', () => {
  let router

  beforeEach(() => {
    window.scrollTo = () => {}
    localStorage.clear()
    setActivePinia(createPinia())
    router = createAppRouter(createMemoryHistory())
  })

  it('未登入進後台導向登入頁並記住原路徑', async () => {
    await router.push('/admin/orders')
    expect(router.currentRoute.value.name).toBe('login')
    expect(router.currentRoute.value.query.redirect).toBe('/admin/orders')
  })

  it('會員不能進後台', async () => {
    login(['customer'])
    await router.push('/admin')
    expect(router.currentRoute.value.name).toBe('forbidden')
  })

  it('銷售人員可進訂單管理，不可進倉儲與系統管理', async () => {
    login(['sales'])
    await router.push('/admin/orders')
    expect(router.currentRoute.value.name).toBe('admin-orders')
    await router.push('/admin/inbound')
    expect(router.currentRoute.value.name).toBe('forbidden')
    await router.push('/admin/employees')
    expect(router.currentRoute.value.name).toBe('forbidden')
  })

  it('倉管人員可進盤點，不可進商品管理', async () => {
    login(['warehouse'])
    await router.push('/admin/stocktakes')
    expect(router.currentRoute.value.name).toBe('admin-stocktakes')
    await router.push('/admin/products')
    expect(router.currentRoute.value.name).toBe('forbidden')
  })

  it('管理員可進所有後台頁面', async () => {
    login(['admin'])
    for (const path of ['/admin', '/admin/products', '/admin/inbound', '/admin/employees']) {
      await router.push(path)
      expect(router.currentRoute.value.name).not.toBe('forbidden')
    }
  })

  it('前台頁面不需登入', async () => {
    await router.push('/products?category=cpu')
    expect(router.currentRoute.value.name).toBe('products')
  })

  it('會員訂單明細路由限會員本人登入存取', async () => {
    await router.push('/account/orders/12')
    expect(router.currentRoute.value.name).toBe('login')
    expect(router.currentRoute.value.query.redirect).toBe('/account/orders/12')

    login(['sales'])
    await router.push('/account/orders/12')
    expect(router.currentRoute.value.name).toBe('forbidden')

    login(['customer'])
    await router.push('/account/orders/12')
    expect(router.currentRoute.value.name).toBe('member-order-detail')
    expect(router.currentRoute.value.params.id).toBe('12')
  })
})

describe('商品詳情路由', () => {
  it('/products/:id 進入商品詳情頁，不需登入', async () => {
    window.scrollTo = () => {}
    setActivePinia(createPinia())
    const router = createAppRouter(createMemoryHistory())
    await router.push('/products/12')
    expect(router.currentRoute.value.name).toBe('product-detail')
    expect(router.currentRoute.value.params.id).toBe('12')
  })
})
