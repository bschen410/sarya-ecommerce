<script setup>
import { computed } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { adminMenu } from '@/config/adminMenu'

const auth = useAuthStore()

// 各後台功能對應的極簡線條 SVG 圖示（24×24 viewBox）
const ITEM_ICONS = {
  'admin-products': [
    'M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z',
    'm3.3 7 8.7 5 8.7-5',
    'M12 22V12',
  ],
  'admin-catalog-meta': [
    'm12 2 9 4.5-9 4.5L3 6.5 12 2Z',
    'm3 12 9 4.5 9-4.5',
    'm3 17.5 9 4.5 9-4.5',
  ],
  'admin-orders': [
    'M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2',
    'M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v0a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2Z',
    'M9 12h6',
    'M9 16h4',
  ],
  'admin-promotions': [
    'M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42l-8.704-8.704Z',
    'M7.5 7.5h.01',
  ],
  'admin-reviews': [
    'm12 3 2.75 5.57 6.15.9-4.45 4.33 1.05 6.12L12 17.03l-5.5 2.89 1.05-6.12L3.1 9.47l6.15-.9L12 3Z',
  ],
  'admin-sales-reports': [
    'M3 3v18h18',
    'm7 14 4-4 3 3 5-6',
    'M16 7h3v3',
  ],
  'admin-inventory': [
    'M4 7V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2',
    'M4 7h16v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7Z',
    'M9 12h6',
    'M9 16h6',
  ],
  'admin-storage-bins': [
    'M4 4h6v6H4z',
    'M14 4h6v6h-6z',
    'M4 14h6v6H4z',
    'M14 14h6v6h-6z',
  ],
  'admin-inbound': [
    'M12 3v12',
    'm7 10 5 5 5-5',
    'M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2',
  ],
  'admin-shipments': [
    'M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2',
    'M15 18h2',
    'M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14',
    'M7 18a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
    'M17 18a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  ],
  'admin-stocktakes': [
    'M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2',
    'M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v0a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2Z',
    'm9 14 2 2 4-4',
  ],
  'admin-stock-reports': [
    'M3 3v18h18',
    'M7 16v-4',
    'M12 16V8',
    'M17 16v-7',
  ],
  'admin-employees': [
    'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2',
    'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
    'M19 8v6',
    'M16 11h6',
  ],
  'admin-members': [
    'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2',
    'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
    'M22 21v-2a4 4 0 0 0-3-3.87',
    'M16 3.13a4 4 0 0 1 0 7.75',
  ],
  'admin-warehouses': [
    'M3 21h18',
    'M4 21V9l8-5 8 5v12',
    'M9 21v-7h6v7',
    'M9 10h6',
  ],
}

const DEFAULT_ICON = ['M4 6h16', 'M4 12h16', 'M4 18h16']

const quickLinks = computed(() =>
  adminMenu.flatMap((group) =>
    group.items
      .filter((item) => item.name !== 'admin-dashboard' && auth.hasAnyRole(item.roles))
      .map((item) => ({
        ...item,
        group: group.group,
        iconPaths: ITEM_ICONS[item.name] ?? DEFAULT_ICON,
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
              <span
                class="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-page text-ink transition-colors group-hover:bg-ink group-hover:text-white"
              >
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
