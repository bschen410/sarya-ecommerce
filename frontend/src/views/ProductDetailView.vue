<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { products } from '@/mocks/products'
import { categories } from '@/mocks/categories'

const route = useRoute()
const product = computed(() => products.find((p) => p.productid === Number(route.params.id)))
const category = computed(() => categories.find((c) => c.code === product.value?.category))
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
        <div>
          <div class="aspect-square rounded-xl border border-line bg-white"></div>
        </div>

        <div>
          <p class="text-xs text-gray-400">{{ product.brand }}</p>
          <h1 class="mt-1 text-2xl font-bold text-ink">{{ product.name }}</h1>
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
