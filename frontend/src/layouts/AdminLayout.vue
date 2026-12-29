<script setup>
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { adminMenu } from '@/config/adminMenu'
import { getAdminIconPaths } from '@/config/adminIcons'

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
  <div class="flex min-h-screen bg-page text-ink">
    <!-- 左側深色側邊欄（長頁面捲動時固定於視窗左側） -->
    <aside class="sticky top-0 flex h-screen w-60 shrink-0 flex-col bg-ink text-[#e9edf1]">
      <RouterLink
        :to="{ name: 'admin-dashboard' }"
        class="flex h-16 items-center gap-2.5 border-b border-white/10 px-5 transition-opacity hover:opacity-90"
      >
        <span class="text-base font-bold tracking-[0.18em] text-white">SARYA</span>
        <span class="rounded bg-white/10 px-2 py-0.5 text-[11px] font-medium text-[#c8d0d8]">
          管理後台
        </span>
      </RouterLink>

      <nav aria-label="後台選單" class="flex-1 space-y-6 overflow-y-auto px-3 py-5">
        <section v-for="group in visibleMenu" :key="group.group">
          <h2 class="px-3 text-[11px] font-semibold tracking-[1.2px] text-[#9aa7b3] uppercase">
            {{ group.group }}
          </h2>
          <div class="mt-2 space-y-0.5">
            <RouterLink
              v-for="item in group.items"
              :key="item.name"
              :to="{ name: item.name }"
              class="admin-nav-link flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-[#c8d0d8] transition-colors hover:bg-white/8 hover:text-white"
            >
              <svg
                class="h-4 w-4 shrink-0 opacity-80"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.75"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path v-for="(d, idx) in getAdminIconPaths(item.name)" :key="idx" :d="d" />
              </svg>
              <span>{{ item.title }}</span>
            </RouterLink>
          </div>
        </section>
      </nav>

      <div class="border-t border-white/10 p-3">
        <RouterLink
          :to="{ name: 'home' }"
          class="flex items-center justify-between rounded-lg px-3 py-2 text-xs text-[#9aa7b3] transition-colors hover:bg-white/8 hover:text-white"
        >
          <span>回到前台商城</span>
          <span aria-hidden="true">↗</span>
        </RouterLink>
      </div>
    </aside>

    <!-- 右側主內容區 -->
    <div class="flex min-w-0 flex-1 flex-col">
      <header class="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-line bg-white/95 px-6 backdrop-blur-xs">
        <div class="flex items-center gap-3">
          <h1 class="text-lg font-bold text-ink">{{ route.meta.title }}</h1>
        </div>

        <div class="flex items-center gap-3 text-sm">
          <div class="flex items-center gap-2 rounded-full border border-line bg-page px-3 py-1">
            <span class="font-medium text-ink">{{ auth.user?.name }}</span>
            <span v-if="roleText" class="text-xs text-muted">{{ roleText }}</span>
          </div>
          <RouterLink
            :to="{ name: 'home' }"
            class="rounded-md border border-line-strong bg-white px-3 py-1.5 text-xs font-medium text-body transition-colors hover:bg-page hover:text-ink"
          >
            前台
          </RouterLink>
          <button
            type="button"
            class="cursor-pointer rounded-md border border-line-strong bg-white px-3 py-1.5 text-xs font-medium text-body transition-colors hover:border-ink hover:text-ink"
            @click="logout"
          >
            登出
          </button>
        </div>
      </header>

      <main class="flex-1">
        <RouterView />
      </main>
    </div>
  </div>
</template>

<style scoped>
.admin-nav-link.router-link-exact-active {
  background-color: rgba(255, 255, 255, 0.14);
  color: #ffffff;
  font-weight: 500;
}
</style>
