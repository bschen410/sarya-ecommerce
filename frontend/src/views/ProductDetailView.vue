<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { products } from '@/mocks/products'
import { categories } from '@/mocks/categories'
import { discountLabel } from '@/utils/price'

const route = useRoute()
const product = computed(() => products.find((p) => p.productid === Number(route.params.id)))
const category = computed(() => categories.find((c) => c.code === product.value?.category))
const discount = computed(() => discountLabel(product.value.price, product.value.salePrice))
const savings = computed(() => product.value.price - product.value.salePrice)
</script>

<template>
  <section class="mx-auto max-w-[1200px] py-8">
    <template v-if="product">
      <!-- 麵包屑 -->
      <nav aria-label="目前位置" class="text-xs text-gray-500">
        <ol class="flex items-center gap-2">
          <li><RouterLink :to="{ name: 'home' }" class="hover:text-ink">首頁</RouterLink></li>
          <template v-if="category">
            <li aria-hidden="true">/</li>
            <li>
              <RouterLink :to="{ name: 'products', query: { category: category.code } }" class="hover:text-ink">
                {{ category.name }}
              </RouterLink>
            </li>
          </template>
        </ol>
      </nav>

      <!-- 左右兩欄：左邊圖片、右邊商品資訊 -->
      <div class="mt-6 grid grid-cols-2 gap-14">
        <!-- 主圖：SRS 每個商品只有一張圖（product.image），沒有圖時顯示佔位圖示 -->
        <div class="relative flex aspect-square items-center justify-center overflow-hidden rounded-xl border border-line bg-white">
          <span v-if="product.salePrice" class="absolute top-4 left-4 rounded bg-sale/10 px-2 py-1 text-xs text-sale">
            限時 {{ discount }} 折
          </span>
          <img v-if="product.image" :src="product.image" :alt="product.name" class="h-full w-full object-contain" />
          <svg v-else width="96" height="96" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"
            stroke-linecap="round" stroke-linejoin="round" class="text-gray-300" aria-hidden="true">
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <circle cx="9" cy="9" r="2" />
            <path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21" />
          </svg>
        </div>

        <div>
          <p class="text-xs text-gray-400">{{ product.brand }}</p>
          <h1 class="mt-1 text-2xl font-bold text-ink">{{ product.name }}</h1>

          <!-- 價格區塊 -->
          <div class="mt-6 rounded-xl border border-line bg-white p-6">
            <div v-if="product.salePrice" class="flex flex-wrap items-baseline gap-3">
              <p class="text-3xl font-bold text-sale">NT${{ product.salePrice.toLocaleString() }}</p>
              <p class="text-sm text-gray-400 line-through">NT${{ product.price.toLocaleString() }}</p>
              <span class="rounded bg-sale/10 px-2 py-0.5 text-xs text-sale">省 NT${{ savings.toLocaleString() }}</span>
            </div>
            <p v-else class="text-3xl font-bold text-ink">NT${{ product.price.toLocaleString() }}</p>
          </div>
        </div>
      </div>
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
