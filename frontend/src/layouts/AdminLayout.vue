<script setup>
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { adminMenu } from '@/config/adminMenu'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

const ROLE_LABELS = { admin: '系統管理員', sales: '銷售人員', warehouse: '倉管人員' }

// 依角色過濾選單；沒有任何可見項目的群組整組隱藏
const visibleMenu = computed(() =>
  adminMenu
    .map((group) => ({ ...group, items: group.items.filter((item) => auth.hasAnyRole(item.roles)) }))
    .filter((group) => group.items.length),
)

const roleText = computed(() =>
  auth.roles.filter((r) => ROLE_LABELS[r]).map((r) => ROLE_LABELS[r]).join('、'),
)

function logout() {
  auth.logout()
  router.push({ name: 'login' })
}
</script>

<template>
  <div class="flex min-h-screen">
    <aside class="w-56 shrink-0">
      <RouterLink :to="{ name: 'admin-dashboard' }">沙亞 後台</RouterLink>
      <nav aria-label="後台選單">
        <section v-for="group in visibleMenu" :key="group.group">
          <h2>{{ group.group }}</h2>
          <!-- 目前頁面的連結會帶 router-link-exact-active class，可用來做選取樣式 -->
          <RouterLink v-for="item in group.items" :key="item.name" :to="{ name: item.name }" class="block">
            {{ item.title }}
          </RouterLink>
        </section>
      </nav>
    </aside>

    <div class="flex min-w-0 flex-1 flex-col">
      <header class="flex items-center justify-between">
        <h1>{{ route.meta.title }}</h1>
        <div class="flex items-center gap-4">
          <span>{{ auth.user?.name }}<template v-if="roleText">（{{ roleText }}）</template></span>
          <RouterLink :to="{ name: 'home' }">前台</RouterLink>
          <button type="button" @click="logout">登出</button>
        </div>
      </header>
      <main class="flex-1">
        <RouterView />
      </main>
    </div>
  </div>
</template>
