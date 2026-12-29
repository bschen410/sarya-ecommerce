<script setup>
import { useRoute } from 'vue-router'

const route = useRoute()
</script>

<template>
  <section class="p-6">
    <div class="rounded-xl border border-line bg-white px-6 py-16 text-center">
      <h2 class="text-xl font-bold text-ink">{{ route.meta.title }}</h2>
      <p class="mt-2 text-sm text-muted">此功能待實作。</p>
    </div>
  </section>
</template>
