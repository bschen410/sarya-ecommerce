import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore, STAFF_ROLES } from '@/stores/auth'
import { adminMenu } from '@/config/adminMenu'
import StorefrontLayout from '@/layouts/StorefrontLayout.vue'
import AdminLayout from '@/layouts/AdminLayout.vue'

const ADMIN_COMPONENTS = {
  'admin-dashboard': () => import('@/views/admin/DashboardView.vue'),
  'admin-products': () => import('@/views/admin/AdminProductsView.vue'),
  'admin-catalog-meta': () => import('@/views/admin/AdminCatalogMetaView.vue'),
  'admin-orders': () => import('@/views/admin/AdminOrdersView.vue'),
  'admin-promotions': () => import('@/views/admin/AdminDiscountsView.vue'),
  'admin-reviews': () => import('@/views/admin/AdminReviewsView.vue'),
  'admin-sales-reports': () => import('@/views/admin/AdminSalesReportsView.vue'),
  'admin-stock-reports': () => import('@/views/admin/AdminStockReportsView.vue'),
  'admin-inventory': () => import('@/views/admin/AdminInventoryView.vue'),
  'admin-storage-bins': () => import('@/views/admin/AdminStorageBinsView.vue'),
  'admin-inbound': () => import('@/views/admin/AdminInboundView.vue'),
  'admin-shipments': () => import('@/views/admin/AdminShipmentsView.vue'),
  'admin-stocktakes': () => import('@/views/admin/AdminStocktakesView.vue'),
  'admin-warehouses': () => import('@/views/admin/AdminWarehousesView.vue'),
  'admin-employees': () => import('@/views/admin/AdminEmployeesView.vue'),
  'admin-members': () => import('@/views/admin/AdminMembersView.vue'),
}

const adminChildren = [
  ...adminMenu.flatMap((group) =>
    group.items.map((item) => ({
      path: item.path,
      name: item.name,
      component: ADMIN_COMPONENTS[item.name] ?? (() => import('@/views/admin/PlaceholderView.vue')),
      meta: { title: item.title, subsystem: item.subsystem, roles: item.roles },
    })),
  ),
  {
    path: 'orders/:id',
    name: 'admin-order-detail',
    component: () => import('@/views/admin/AdminOrderDetailView.vue'),
    meta: { title: '訂單明細', subsystem: 'OMS', roles: ['sales'] },
  },
]

export const routes = [
  // 登入與註冊共用同一個元件，版面不含商城的頁首頁尾
  { path: '/login', name: 'login', component: () => import('@/views/LoginView.vue'), meta: { title: '登入', guestOnly: true } },
  { path: '/register', name: 'register', component: () => import('@/views/LoginView.vue'), meta: { title: '註冊', guestOnly: true } },
  {
    path: '/',
    component: StorefrontLayout,
    children: [
      { path: '', name: 'home', component: () => import('@/views/HomeView.vue') },
      { path: 'products', name: 'products', component: () => import('@/views/ProductListView.vue'), meta: { title: '商品列表' } },
      { path: 'products/:id', name: 'product-detail', component: () => import('@/views/ProductDetailView.vue'), meta: { title: '商品詳情' } },
      { path: 'quotation', name: 'quotation', component: () => import('@/views/QuotationView.vue'), meta: { title: '線上估價' } },
      {
        path: 'cart',
        name: 'cart',
        component: () => import('@/views/CartView.vue'),
        meta: { title: '購物車', requiresAuth: true, roles: ['customer'] }, // 購物車只屬於會員（SRS 1.2）
      },
      {
        path: 'checkout',
        name: 'checkout',
        component: () => import('@/views/CheckoutView.vue'),
        meta: { title: '結帳', requiresAuth: true, roles: ['customer'] },
      },
      {
        path: 'orders/:id/complete',
        name: 'order-complete',
        component: () => import('@/views/OrderCompleteView.vue'),
        meta: { title: '完成訂單', requiresAuth: true, roles: ['customer'] },
      },
      {
        path: 'account',
        name: 'account',
        component: () => import('@/views/AccountView.vue'),
        meta: { title: '會員中心', requiresAuth: true, roles: ['customer'] },
      },
      {
        path: 'account/orders/:id',
        name: 'member-order-detail',
        component: () => import('@/views/MemberOrderDetailView.vue'),
        meta: { title: '訂單明細', requiresAuth: true, roles: ['customer'] },
      },
      { path: 'forbidden', name: 'forbidden', component: () => import('@/views/ForbiddenView.vue'), meta: { title: '沒有權限' } },
      { path: ':pathMatch(.*)*', name: 'not-found', component: () => import('@/views/NotFoundView.vue'), meta: { title: '找不到頁面' } },
    ],
  },
  {
    path: '/admin',
    component: AdminLayout,
    meta: { requiresAuth: true, roles: STAFF_ROLES },
    children: adminChildren,
  },
]

const hasRequiredRoles = (to, auth) => to.matched.every((r) => auth.hasAnyRole(r.meta.roles))

// 後台人員到後台首頁，會員到商城首頁
const defaultPage = (auth) => ({ name: auth.isStaff ? 'admin-dashboard' : 'home' })

// 登入後的去處：回到原本要去的頁面；沒有指定、不是站內路徑或角色不符時用預設頁
export function afterLoginTarget(router, redirect) {
  const auth = useAuthStore()
  if (typeof redirect === 'string' && redirect.startsWith('/') && !redirect.startsWith('//')) {
    const to = router.resolve(redirect)
    if (!to.meta.guestOnly && hasRequiredRoles(to, auth)) return redirect
  }
  return defaultPage(auth)
}

// 路由守衛：未登入導向登入頁，角色不符導向 forbidden（WMBS-N-503）
export function authGuard(to) {
  const auth = useAuthStore()
  const expired = auth.logoutIfExpired()
  if (to.matched.some((r) => r.meta.requiresAuth) && !auth.isLoggedIn) {
    return { name: 'login', query: { redirect: to.fullPath, ...(expired && { expired: '1' }) } }
  }
  if (to.meta.guestOnly && auth.isLoggedIn) return defaultPage(auth)
  if (!hasRequiredRoles(to, auth)) return { name: 'forbidden' }
  return true
}

export function createAppRouter(history = createWebHistory()) {
  const router = createRouter({
    history,
    routes,
    scrollBehavior: () => ({ top: 0 }),
  })
  router.beforeEach(authGuard)
  router.afterEach((to) => {
    document.title = to.meta.title ? `${to.meta.title} | 沙亞 Sarya` : '沙亞 Sarya'
  })
  return router
}
