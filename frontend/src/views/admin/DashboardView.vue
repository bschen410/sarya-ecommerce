<script setup>
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
</script>

<template>
  <section>
    <h2>歡迎，{{ auth.user?.name }}</h2>
    <p>請由左側選單選擇功能。營運儀表板（RPS）待實作。</p>
  </section>
</template>
