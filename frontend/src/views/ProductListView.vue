<script setup>
import { useRoute } from 'vue-router'
import { products } from '@/mocks/products'
import ProductCard from '@/components/ProductCard.vue'
const title = '顯示卡'
const route = useRoute()
</script>

<template>
  <section class="mx-auto max-w-[1200px] p-4">
    <h1>{{title}}</h1>
    <p>共 {{ products.length }} 項商品</p>
    <p>
      分類：{{ route.query.category || '全部' }}<template v-if="route.query.q">，關鍵字：{{ route.query.q }}</template>
    </p>
    <ul class="grid grid-cols-3 gap-4">
      <li v-for="p in products" :key="p.productid">
        <ProductCard :product="p" />
      </li>
    </ul>
    <p>篩選與排序（WMBS-N-102、SFCS）待實作。</p>
  </section>
</template>