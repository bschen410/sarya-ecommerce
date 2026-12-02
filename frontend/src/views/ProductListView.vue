<script setup>
import { useRoute } from 'vue-router'

const route = useRoute()
</script>

<template>
  <section>
    <h1>商品列表</h1>
    <p>
      分類：{{ route.query.category || '全部' }}<template v-if="route.query.q">，關鍵字：{{ route.query.q }}</template>
    </p>
    <p>篩選與排序（WMBS-N-102、SFCS）待實作。</p>
  </section>
</template>
