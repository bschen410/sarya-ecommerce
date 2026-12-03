<script setup>
import { useRoute } from 'vue-router'

const route = useRoute()
</script>

<template>
  <section class="mx-auto max-w-[1200px] py-8">
    <h1 class="text-2xl font-bold text-ink">商品 {{ route.params.id }}</h1>
  </section>
</template>
