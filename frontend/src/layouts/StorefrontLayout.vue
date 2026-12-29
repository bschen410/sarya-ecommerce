<script setup>
import { ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { useCartStore } from '@/stores/cart'
import CategoryMenu from '@/components/CategoryMenu.vue'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const cart = useCartStore()
const keyword = ref('')

// 搜尋框與網址同步：重新整理、上一頁、改點分類後顯示的關鍵字才會正確
watch(
  () => route.query.keyword,
  (value) => (keyword.value = typeof value === 'string' ? value : ''),
  { immediate: true },
)

// 從全站搜尋，不保留目前的分類與篩選（SFCS-F-001）
function search() {
  router.push({ name: 'products', query: { keyword: keyword.value.trim() || undefined } })
}

function logout() {
  auth.logout()
  router.push({ name: 'home' })
}
</script>

<template>
  <div class="flex min-h-screen flex-col bg-page">
    <div class="sticky top-0 z-40">
      <div class="bg-ink text-xs text-gray-300">
        <div class="mx-auto flex max-w-[1200px] gap-8 px-4 py-2">
          <span class="font-bold text-white">全站滿 NT$3,000 免運</span>
          <span>年終慶｜滿 NT$20,000 整筆 9 折，代碼 SEASON90</span>
          <span class="ml-auto">客服 02-2299-0000 週一至週五 09:00–18:00</span>
        </div>
      </div>
      <header class="border-b border-line bg-white/95 backdrop-blur-xs">
        <div class="mx-auto flex max-w-[1200px] items-center gap-10 px-4 py-3">
        <RouterLink class="text-lg font-bold tracking-widest text-ink" :to="{ name: 'home' }">Sarya 沙亞</RouterLink>

        <form role="search" class="flex flex-1" @submit.prevent="search">
          <input v-model="keyword" type="search" placeholder="搜尋商品名稱、型號、品牌" aria-label="搜尋商品" class="flex-1 rounded-full bg-page px-5 py-2 text-sm" />
        </form>

        <div class="flex items-center gap-3 text-sm">
          <RouterLink
            :to="{ name: 'quotation' }"
            class="rounded-lg px-2.5 py-1.5 font-medium text-body transition-colors hover:bg-page hover:text-ink"
          >
            線上估價
          </RouterLink>
          <RouterLink
            :to="{ name: 'cart' }"
            aria-label="購物車"
            title="購物車"
            class="relative inline-flex h-9 w-9 items-center justify-center rounded-full text-ink transition-colors hover:bg-page"
          >
            <svg
              class="h-[22px] w-[22px] shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.75"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M2.5 4h2.2l2.1 10.2a1.8 1.8 0 0 0 1.76 1.44h8.68a1.8 1.8 0 0 0 1.74-1.36L20.5 8H6.2" />
              <circle cx="9.2" cy="19.8" r="1.35" fill="currentColor" stroke="none" />
              <circle cx="17.2" cy="19.8" r="1.35" fill="currentColor" stroke="none" />
            </svg>
            <span
              v-if="cart.count"
              class="absolute top-0.5 right-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-ink px-1 text-[10px] font-semibold leading-none text-white ring-2 ring-white"
            >
              {{ cart.count > 99 ? '99+' : cart.count }}
            </span>
          </RouterLink>

          <template v-if="auth.isLoggedIn">
            <RouterLink
              v-if="auth.isStaff"
              :to="{ name: 'admin-dashboard' }"
              class="rounded-lg px-2.5 py-1.5 font-medium text-body transition-colors hover:bg-page hover:text-ink"
            >
              管理後台
            </RouterLink>
            <RouterLink
              v-if="auth.roles.includes('customer')"
              :to="{ name: 'account' }"
              class="rounded-lg px-2.5 py-1.5 font-medium text-ink transition-colors hover:bg-page"
            >
              {{ auth.user?.name || '會員中心' }}
            </RouterLink>
            <button
              type="button"
              class="cursor-pointer rounded-lg border border-line-strong bg-white px-3 py-1.5 text-xs font-medium text-body transition-colors hover:border-ink hover:text-ink"
              @click="logout"
            >
              登出
            </button>
          </template>
          <RouterLink
            v-else
            :to="{ name: 'login' }"
            class="rounded-lg bg-ink px-3.5 py-1.5 font-medium text-white transition-opacity hover:opacity-90"
          >
            登入 / 註冊
          </RouterLink>
        </div>
      </div>

        <CategoryMenu />
      </header>
    </div>

    <main class="flex-1">
      <!-- 以 path 當 key：/products/12 → /products/13 時重建頁面，狀態不會殘留；只改 query 時不重建 -->
      <RouterView :key="$route.path" />
    </main>

    <footer class="mt-16 bg-ink px-4 py-14 text-center text-sm leading-7 text-gray-400">
      <p>電腦零組件與 3C 的線上商城</p>
      <p class="mt-2">客服 02-2299-0000 · 週一至週五 09:00–18:00</p>
      <p class="mx-auto mt-8 max-w-[1200px] border-t border-white/10 pt-6 text-xs">© 2026 沙亞 Sarya</p>
    </footer>
  </div>
</template>
