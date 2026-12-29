<script setup>
import ErrorPageLayout from '@/components/ErrorPageLayout.vue'
</script>

<template>
  <ErrorPageLayout
    code="404"
    label="Not Found"
    badge="頁面不存在"
    tone="neutral"
    title="找不到您要瀏覽的頁面"
    description="此頁面可能已移動、下架，或輸入的網址有誤，請返回上一頁或回到商城首頁。"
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
        <rect x="12" y="12" width="24" height="24" rx="2.5" stroke-dasharray="4 3" />
        <path d="M17 7v5m7-5v5m7-5v5M17 36v5m7-5v5m7-5v5M7 17h5m-5 7h5m-5 7h5m24-14h5m-5 7h5m-5 7h5" />
        <path d="M21.5 21.5a2.7 2.7 0 0 1 5.1 1.2c0 1.8-2.6 2.1-2.6 3.8" />
        <circle cx="24" cy="30.2" r="1" fill="currentColor" stroke="none" />
      </svg>
    </template>
  </ErrorPageLayout>
</template>
