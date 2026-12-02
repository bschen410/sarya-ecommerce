<script setup>
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
</script>

<template>
  <section>
    <h1>會員中心</h1>
    <p>{{ auth.user?.name }}，您好。</p>
    <p>個人資料、收件地址、訂單查詢、沙幣紀錄（WMBS-N-108）待實作。</p>
  </section>
</template>
