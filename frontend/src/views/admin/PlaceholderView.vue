<script setup>
import { useRoute } from 'vue-router'

const route = useRoute()
</script>

<template>
  <section>
    <h2>{{ route.meta.title }}</h2>
    <p>此功能（{{ route.meta.subsystem }}）待實作。</p>
  </section>
</template>
