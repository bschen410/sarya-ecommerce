<script setup>
import { onMounted } from 'vue'
import { useCatalogStore } from '@/stores/catalog'

const catalog = useCatalogStore()
onMounted(() => catalog.fetchCategories())
</script>

<template>
  <nav class="border-t border-line" aria-label="商品分類">
    <ul class="mx-auto flex max-w-[1200px] gap-2 py-2 text-sm">
      <li><RouterLink class="block rounded-lg px-3 py-1 hover:bg-media" :to="{ name: 'products' }">全部商品</RouterLink></li>
      <li v-for="cat in catalog.categories" :key="cat.code" class="group relative">
        <RouterLink class="block rounded-lg px-3 py-1 hover:bg-media" :to="{ name: 'products', query: { category: cat.code } }">{{ cat.name }}</RouterLink>
        <!-- 子分類：滑過或鍵盤聚焦時展開 -->
        <ul
          v-if="cat.children.length"
          class="absolute left-0 top-full z-10 hidden min-w-48 bg-white group-hover:block group-focus-within:block"
        >
          <li v-for="child in cat.children" :key="child.code">
            <RouterLink :to="{ name: 'products', query: { category: child.code } }">{{ child.name }}</RouterLink>
            <ul v-if="child.children.length" class="pl-4">
              <li v-for="leaf in child.children" :key="leaf.code">
                <RouterLink :to="{ name: 'products', query: { category: leaf.code } }">{{ leaf.name }}</RouterLink>
              </li>
            </ul>
          </li>
        </ul>
      </li>
      <li v-if="catalog.error">分類載入失敗</li>
    </ul>
  </nav>
</template>
