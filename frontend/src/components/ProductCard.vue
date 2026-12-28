<script setup>
import { computed } from 'vue'
import { discountLabel } from '@/utils/price'
import { stockStatus } from '@/utils/stock'

const props = defineProps({
  product: { type: Object, required: true },
})

const discount = computed(() => discountLabel(props.product.price, props.product.salePrice))
const stock = computed(() => stockStatus(props.product.availableQty))
</script>

<template>
  <RouterLink :to="{ name: 'product-detail', params: { id: product.productid } }">
    <article class="flex h-full flex-col overflow-hidden rounded-xl border border-line bg-white">
      <div class="relative h-56 bg-media">
        <span v-if="product.salePrice" class="absolute top-3 left-3 rounded bg-white px-2 py-1 text-xs text-sale">
          {{ discount }} 折
        </span>
        <span v-else-if="product.isBogo" class="absolute top-3 left-3 rounded bg-white px-2 py-1 text-xs text-sale">買一送一</span>
      </div>
      <div class="flex flex-1 flex-col p-4">
        <p class="text-xs text-gray-400">{{ product.brand }}</p>
        <slot name="media" />
        <p class="mt-2 line-clamp-2 min-h-10 text-sm font-medium" :title="product.name">{{ product.name }}</p>
        <slot name="details" />
        <!-- mt-auto 讓價格貼齊卡片底部；min-h 讓有無特價的高度相同 -->
        <div class="mt-auto flex min-h-14 flex-col justify-end pt-3">
          <template v-if="product.salePrice">
            <p class="text-lg font-bold text-sale">NT${{ product.salePrice.toLocaleString() }}</p>
            <p class="text-xs text-gray-400 line-through">NT${{ product.price.toLocaleString() }}</p>
          </template>
          <p v-else class="text-lg font-bold">NT${{ product.price.toLocaleString() }}</p>
        </div>
        <p class="mt-1 text-xs" :class="stock.textClass">{{ stock.label }}</p>
      </div>
    </article>
  </RouterLink>
</template>
