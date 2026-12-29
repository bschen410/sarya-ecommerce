<script setup>
import { computed } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { adminMenu } from '@/config/adminMenu'
import { getAdminIconPaths } from '@/config/adminIcons'

const auth = useAuthStore()

const quickLinks = computed(() =>
  adminMenu.flatMap((group) =>
    group.items
      .filter((item) => item.name !== 'admin-dashboard' && auth.hasAnyRole(item.roles))
      .map((item) => ({
        ...item,
        group: group.group,
        iconPaths: getAdminIconPaths(item.name),
      })),
  ),
)
</script>

<template>
  <section class="p-6">
    <div class="rounded-xl border border-line bg-white p-6">
      <p class="text-xs font-medium tracking-[1.2px] text-muted uppercase">Dashboard</p>
      <h2 class="mt-1 text-2xl font-bold text-ink">歡迎回來，{{ auth.user?.name }}</h2>
      <p class="mt-2 text-sm text-muted">
        請由左側選單或下方快捷入口進入管理功能。
      </p>
    </div>

    <div v-if="quickLinks.length" class="mt-6">
      <h3 class="text-sm font-semibold text-muted">可用功能</h3>
      <ul class="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <li v-for="item in quickLinks" :key="item.name">
          <RouterLink
            :to="{ name: item.name }"
            class="group flex h-full flex-col justify-between rounded-xl border border-line bg-white p-5 transition-all hover:border-line-strong hover:shadow-xs"
          >
            <div class="flex items-start justify-between gap-3">
              <span class="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-page text-ink">
                <svg
                  class="h-5 w-5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.75"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path v-for="(d, idx) in item.iconPaths" :key="idx" :d="d" />
                </svg>
              </span>
              <span class="rounded-full bg-page px-2.5 py-0.5 text-[11px] font-medium text-muted">
                {{ item.group }}
              </span>
            </div>

            <div class="mt-5 flex items-center justify-between gap-2">
              <p class="text-base font-semibold text-ink">{{ item.title }}</p>
              <span
                aria-hidden="true"
                class="text-sm text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-ink"
              >
                →
              </span>
            </div>
          </RouterLink>
        </li>
      </ul>
    </div>
  </section>
</template>
