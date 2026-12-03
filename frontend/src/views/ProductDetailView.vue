<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { products } from '@/mocks/products'

const route = useRoute()
const product = computed(() => products.find((p) => p.productid === Number(route.params.id)))
</script>

<template>
  <section class="mx-auto max-w-[1200px] py-8">
    <template v-if="product">
      <p class="text-xs text-gray-400">{{ product.brand }}</p>
      <h1 class="mt-1 text-2xl font-bold text-ink">{{ product.name }}</h1>
    </template>

    <div v-else class="py-24 text-center">
      <p class="text-lg font-bold text-ink">商品不存在</p>
      <p class="mt-2 text-sm text-gray-500">這個商品可能已下架，或網址有誤。</p>
      <RouterLink :to="{ name: 'products' }" class="mt-6 inline-block text-sm text-ink underline">
        回商品列表
      </RouterLink>
    </div>
  </section>
</template>
