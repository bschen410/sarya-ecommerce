<script setup>
import { computed } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { adminMenu } from '@/config/adminMenu'

const auth = useAuthStore()

const quickLinks = computed(() =>
  adminMenu
    .flatMap((group) =>
      group.items
        .filter((item) => item.name !== 'admin-dashboard' && auth.hasAnyRole(item.roles))
        .map((item) => ({ ...item, group: group.group })),
    ),
)
</script>

<template>
  <section class="p-6">
    <div class="rounded-xl border border-line bg-white p-6">
      <p class="text-xs font-medium tracking-[1.2px] text-muted uppercase">Dashboard</p>
      <h2 class="mt-1 text-2xl font-bold text-ink">歡迎回來，{{ auth.user?.name }}</h2>
      <p class="mt-2 text-sm text-muted">
        請由左側選單或下方快捷入口進入管理功能。營運報表數據待實作。
      </p>
    </div>

    <div v-if="quickLinks.length" class="mt-6">
      <h3 class="text-sm font-semibold text-muted">可用功能</h3>
      <ul class="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <li v-for="item in quickLinks" :key="item.name">
          <RouterLink
            :to="{ name: item.name }"
            class="flex h-full flex-col justify-between rounded-xl border border-line bg-white p-5 transition-colors hover:border-line-strong"
          >
            <span class="text-xs text-muted">{{ item.group }}</span>
            <p class="mt-4 text-base font-semibold text-ink">{{ item.title }}</p>
          </RouterLink>
        </li>
      </ul>
    </div>
  </section>
</template>
