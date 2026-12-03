<script setup>
import { ref, computed, watch } from 'vue'
import { useRoute } from 'vue-router'
import { products } from '@/mocks/products'
import { categories } from '@/mocks/categories'
import ProductCard from '@/components/ProductCard.vue'

const route = useRoute()

const selectedBrands = ref([])

// 目前分類的商品，品牌清單由它產生
const categoryProducts = computed(() =>
  products.filter((p) => !route.query.category || p.category === route.query.category),
)
const brands = computed(() => [...new Set(categoryProducts.value.map((p) => p.brand))])

// 換分類時清掉勾選，避免被看不到的品牌濾掉
watch(
  () => route.query.category,
  () => (selectedBrands.value = []),
)

const sortOptions = [
  { value: 'default', label: '預設' },
  { value: 'asc', label: '價格低到高' },
  { value: 'desc', label: '價格高到低' },
]
const sort = ref('default')
const finalPrice = (p) => p.salePrice ?? p.price

const title = computed(() => {
  const found = categories.find((c) => c.code === route.query.category)
  return found ? found.name : '全部商品'
})

const visibleProducts = computed(() => {
  const list = categoryProducts.value.filter(
    (p) => selectedBrands.value.length === 0 || selectedBrands.value.includes(p.brand),
  )
  if (sort.value === 'asc') list.sort((a, b) => finalPrice(a) - finalPrice(b))
  else if (sort.value === 'desc') list.sort((a, b) => finalPrice(b) - finalPrice(a))
  return list
})
</script>

<template>
  <section class="mx-auto max-w-[1200px] py-8">
    <!-- 標題區 -->
    <div class="border-b border-line pb-6">
      <h1 class="text-3xl font-bold text-ink">{{ title }}</h1>
      <p class="mt-1 text-sm text-gray-500">共 {{ visibleProducts.length }} 項商品</p>
    </div>

    <div class="mt-6 flex gap-10">
      <!-- 左側篩選欄 -->
      <!-- sticky：捲動時固定在畫面上方；self-start 避免被拉成和商品區一樣高 -->
      <aside class="sticky top-4 max-h-[calc(100vh-2rem)] w-60 shrink-0 self-start overflow-y-auto">
        <h2 class="border-b border-line pb-3 text-sm font-bold text-ink">篩選條件</h2>
        <div class="border-b border-line py-4">
          <p class="text-sm font-bold text-ink">品牌</p>
          <label v-for="b in brands" :key="b" class="mt-3 flex cursor-pointer items-center gap-3 text-sm">
            <input v-model="selectedBrands" type="checkbox" :value="b" class="h-4 w-4 accent-ink" />
            {{ b }}
          </label>
        </div>
      </aside>

      <div class="flex-1">
        <!-- 排序列 -->
        <div class="mb-4 flex items-center justify-end gap-2 text-sm">
          <span class="text-gray-400" title="排序">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
              stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4" />
            </svg>
            <span class="sr-only">排序</span>
          </span>
          <button
            v-for="option in sortOptions"
            :key="option.value"
            type="button"
            class="cursor-pointer rounded px-3 py-1"
            :class="sort === option.value ? 'bg-white font-bold text-ink' : 'text-gray-500 hover:text-ink'"
            @click="sort = option.value"
          >
            {{ option.label }}
          </button>
        </div>

        <!-- 商品格 -->
        <ul v-if="visibleProducts.length" class="grid auto-rows-fr grid-cols-3 gap-4">
          <li v-for="p in visibleProducts" :key="p.productid">
            <ProductCard :product="p" />
          </li>
        </ul>
        <p v-else class="py-16 text-center text-sm text-gray-400">沒有符合條件的商品</p>
      </div>
    </div>
  </section>
</template>
