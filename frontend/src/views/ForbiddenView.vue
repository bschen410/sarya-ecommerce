<script setup>
import ErrorPageLayout from '@/components/ErrorPageLayout.vue'
</script>

<template>
  <ErrorPageLayout
    code="403"
    label="Forbidden"
    badge="存取受限"
    tone="sale"
    title="沒有權限存取此頁面"
    description="您的帳號目前沒有存取此頁面的權限，請返回上一頁或回到商城首頁。"
  >
    <template #icon>
      <svg
        class="size-11"
        viewBox="0 0 48 48"
        fill="none"
        stroke="currentColor"
        stroke-width="1.5"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M24 6 10 11.5v11.2c0 8.9 5.8 16.5 14 19.3 8.2-2.8 14-10.4 14-19.3V11.5L24 6Z" />
        <rect x="18.5" y="22.5" width="11" height="9.5" rx="2" />
        <path d="M21 22.5v-3a3 3 0 0 1 6 0v3" />
        <circle cx="24" cy="27.2" r="1.2" fill="currentColor" stroke="none" />
      </svg>
    </template>
  </ErrorPageLayout>
</template>
