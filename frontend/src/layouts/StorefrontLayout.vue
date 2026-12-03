<script setup>
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { useCartStore } from '@/stores/cart'
import CategoryMenu from '@/components/CategoryMenu.vue'

const router = useRouter()
const auth = useAuthStore()
const cart = useCartStore()
const keyword = ref('')

function search() {
  router.push({ name: 'products', query: keyword.value.trim() ? { q: keyword.value.trim() } : {} })
}

function logout() {
  auth.logout()
  router.push({ name: 'home' })
}
</script>

<template>
  <div class="flex min-h-screen flex-col bg-page">
    <header>
      <div class="flex items-center gap-4">
        <RouterLink :to="{ name: 'home' }">沙亞 Sarya</RouterLink>

        <form role="search" class="flex flex-1" @submit.prevent="search">
          <input v-model="keyword" type="search" placeholder="搜尋商品名稱、型號、品牌" aria-label="搜尋商品" class="flex-1" />
          <button type="submit">搜尋</button>
        </form>

        <div class="flex items-center gap-4">
          <RouterLink :to="{ name: 'cart' }" aria-label="購物車" class="relative inline-flex">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
              stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="9" cy="21" r="1" /><circle cx="20" cy="21" r="1" />
              <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
            </svg>
            <span v-if="cart.count" class="absolute -top-2 -right-2">{{ cart.count > 99 ? '99+' : cart.count }}</span>
          </RouterLink>

          <template v-if="auth.isLoggedIn">
            <RouterLink v-if="auth.isStaff" :to="{ name: 'admin-dashboard' }">管理後台</RouterLink>
            <RouterLink v-if="auth.roles.includes('customer')" :to="{ name: 'account' }">
              {{ auth.user?.name || '會員中心' }}
            </RouterLink>
            <button type="button" @click="logout">登出</button>
          </template>
          <RouterLink v-else :to="{ name: 'login' }">登入 / 註冊</RouterLink>
        </div>
      </div>

      <CategoryMenu />
    </header>

    <main class="flex-1">
      <RouterView />
    </main>

    <footer>© 沙亞 Sarya 電腦零組件與 3C 商城</footer>
  </div>
</template>
