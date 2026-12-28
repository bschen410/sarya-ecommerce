<script setup>
import ProductIcon from '@/components/ProductIcon.vue'

// 商品縮圖：有圖片用圖片，否則用分類圖示。大小由使用處的 class 決定
defineProps({
  product: { type: Object, required: true },
})

const ICONS = { ssd: 'storage', hdd: 'storage' } // 其他分類代碼與圖示名稱相同
</script>

<template>
  <div class="flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-media text-[#8da2b1]">
    <img v-if="product.image" :src="product.image" alt="" class="h-full w-full object-contain" />
    <ProductIcon v-else :type="ICONS[product.category] ?? product.category" class="h-3/5 w-3/5" />
  </div>
</template>
