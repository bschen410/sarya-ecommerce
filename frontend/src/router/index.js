import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore, STAFF_ROLES } from '@/stores/auth'
import { adminMenu } from '@/config/adminMenu'
import StorefrontLayout from '@/layouts/StorefrontLayout.vue'
import AdminLayout from '@/layouts/AdminLayout.vue'

const adminChildren = adminMenu.flatMap((group) =>
  group.items.map((item) => ({
    path: item.path,
    name: item.name,
    component: item.name === 'admin-dashboard'
      ? () => import('@/views/admin/DashboardView.vue')
      : () => import('@/views/admin/PlaceholderView.vue'),
    meta: { title: item.title, subsystem: item.subsystem, roles: item.roles },
  })),
)

export const routes = [
  {
    path: '/',
    component: StorefrontLayout,
    children: [
      { path: '', name: 'home', component: () => import('@/views/HomeView.vue') },
      { path: 'products', name: 'products', component: () => import('@/views/ProductListView.vue'), meta: { title: '商品列表' } },
      { path: 'products/:id', name: 'product-detail', component: () => import('@/views/ProductDetailView.vue'), meta: { title: '商品詳情' } },
      { path: 'cart', name: 'cart', component: () => import('@/views/CartView.vue'), meta: { title: '購物車' } },
      {
        path: 'account',
        name: 'account',
        component: () => import('@/views/AccountView.vue'),
        meta: { title: '會員中心', requiresAuth: true, roles: ['customer'] },
      },
      { path: 'login', name: 'login', component: () => import('@/views/LoginView.vue'), meta: { title: '登入' } },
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

// 路由守衛：未登入導向登入頁，角色不符導向 forbidden（WMBS-N-503）
export function authGuard(to) {
  const auth = useAuthStore()
  if (to.matched.some((r) => r.meta.requiresAuth) && !auth.isLoggedIn) {
    return { name: 'login', query: { redirect: to.fullPath } }
  }
  for (const record of to.matched) {
    if (record.meta.roles && !auth.hasAnyRole(record.meta.roles)) {
      return { name: 'forbidden' }
    }
  }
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
