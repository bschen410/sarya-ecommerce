<script setup>
import { onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { useCatalogStore } from '@/stores/catalog'

const route = useRoute()
const catalog = useCatalogStore()
onMounted(() => catalog.fetchCategories())

function isActiveCategory(code) {
  return route.name === 'products' && route.query.category === code
}
</script>

<template>
  <nav class="border-t border-line bg-white" aria-label="商品分類">
    <ul class="mx-auto flex max-w-[1200px] items-center gap-1 px-4 py-2 text-sm">
      <li>
        <RouterLink
          class="block rounded-lg px-3 py-1.5 font-medium transition-colors"
          :class="
            route.name === 'products' && !route.query.category
              ? 'bg-page text-ink'
              : 'text-body hover:bg-page hover:text-ink'
          "
          :to="{ name: 'products' }"
        >
          全部商品
        </RouterLink>
      </li>
      <li v-for="cat in catalog.categories" :key="cat.code" class="group relative">
        <RouterLink
          class="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-medium transition-colors"
          :class="
            isActiveCategory(cat.code)
              ? 'bg-page text-ink'
              : 'text-body hover:bg-page hover:text-ink group-hover:bg-page group-hover:text-ink'
          "
          :to="{ name: 'products', query: { category: cat.code } }"
        >
          <span>{{ cat.name }}</span>
          <svg
            v-if="cat.children.length"
            class="h-3.5 w-3.5 text-muted transition-transform duration-150 group-hover:rotate-180 group-focus-within:rotate-180"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            stroke-width="1.75"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M5 7.5L10 12.5L15 7.5" />
          </svg>
        </RouterLink>

        <!-- 子分類：滑過或鍵盤聚焦時展開（外層 pt-1.5 避免滑鼠移入時斷開 hover） -->
        <div
          v-if="cat.children.length"
          class="absolute left-0 top-full z-30 hidden pt-1.5 group-hover:block group-focus-within:block"
        >
          <ul class="min-w-56 rounded-xl border border-line bg-white py-2 shadow-lg ring-1 ring-black/5">
            <li v-for="child in cat.children" :key="child.code">
              <RouterLink
                class="block px-4 py-2 text-sm font-medium transition-colors"
                :class="
                  isActiveCategory(child.code)
                    ? 'bg-page text-primary'
                    : 'text-ink hover:bg-page hover:text-primary'
                "
                :to="{ name: 'products', query: { category: child.code } }"
              >
                {{ child.name }}
              </RouterLink>
              <ul v-if="child.children.length" class="mx-4 mb-1.5 space-y-0.5 border-l border-line pl-2.5">
                <li v-for="leaf in child.children" :key="leaf.code">
                  <RouterLink
                    class="block rounded-md px-2.5 py-1.5 text-xs transition-colors"
                    :class="
                      isActiveCategory(leaf.code)
                        ? 'bg-page font-medium text-primary'
                        : 'text-muted hover:bg-page hover:text-ink'
                    "
                    :to="{ name: 'products', query: { category: leaf.code } }"
                  >
                    {{ leaf.name }}
                  </RouterLink>
                </li>
              </ul>
            </li>
          </ul>
        </div>
      </li>
      <li v-if="catalog.error" class="px-3 py-1.5 text-xs text-red-600">分類載入失敗</li>
    </ul>
  </nav>
</template>
