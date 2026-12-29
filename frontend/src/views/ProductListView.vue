<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { fetchProducts } from '@/api/products'
import { useCatalogStore } from '@/stores/catalog'
import ProductCard from '@/components/ProductCard.vue'

const route = useRoute()
const router = useRouter()
const catalog = useCatalogStore() // 分類由頁首的 CategoryMenu 載入

// 篩選條件只存在網址 query，名稱與 API 參數相同；重新整理、上一頁、分享連結都會保留
const FILTER_KEYS = ['keyword', 'category', 'brand', 'spec', 'min_price', 'max_price', 'in_stock', 'sort']
const filters = computed(() => Object.fromEntries(FILTER_KEYS.map((key) => [
  key,
  key === 'spec' && Array.isArray(route.query.spec)
    ? route.query.spec.filter((value) => value !== null && value !== '')
    : route.query[key],
])))

// 值為 undefined 的條件會從網址移除
function setFilters(changes) {
  router.push({ name: 'products', query: { ...route.query, ...changes } })
}

const products = ref([])
const brands = ref([]) // { name, count }
const specs = ref([])
const loading = ref(false)
const loaded = ref(false)
const error = ref(null)
let latestRequest = 0

async function load() {
  const request = ++latestRequest
  loading.value = true
  error.value = null
  try {
    const result = await fetchProducts(filters.value)
    if (request !== latestRequest) return // 條件已經又改變，捨棄較慢回來的舊結果
    products.value = result.products
    brands.value = result.brands
    specs.value = result.specs
    loaded.value = true
  } catch (e) {
    if (request === latestRequest) error.value = e
  } finally {
    if (request === latestRequest) loading.value = false
  }
}

watch(
  () => route.query,
  () => {
    if (route.name === 'products') load() // 離開本頁時 query 也會改變，不需要重新查詢
  },
  { immediate: true },
)

const title = computed(() => {
  if (route.query.keyword) return `「${route.query.keyword}」的搜尋結果`
  if (route.query.category) return catalog.findPath(route.query.category).at(-1)?.name ?? '商品列表'
  return '全部商品'
})

const selectedBrands = computed(() => [route.query.brand ?? []].flat())
// 已勾選的品牌被其他條件濾掉時仍要列出，否則無法取消勾選
const brandOptions = computed(() => {
  const names = new Set(brands.value.map((b) => b.name))
  const missing = selectedBrands.value.filter((name) => !names.has(name))
  return [...brands.value, ...missing.map((name) => ({ name, count: 0 }))]
})

function toggleBrand(name, checked) {
  const others = selectedBrands.value.filter((b) => b !== name)
  setFilters({ brand: checked ? [...others, name] : others })
}

const selectedSpecs = computed(() => [route.query.spec ?? []].flat().filter((value) => typeof value === 'string' && value !== ''))
const specOptions = computed(() => {
  const options = specs.value.map((field) => ({ ...field, values: [...field.values] }))
  for (const selected of selectedSpecs.value) {
    const separator = selected.indexOf(':')
    if (separator < 1) continue
    const fieldId = selected.slice(0, separator)
    const value = selected.slice(separator + 1)
    let field = options.find((item) => String(item.field_id) === fieldId)
    if (!field) {
      field = { field_id: fieldId, name: `規格 ${fieldId}`, unit: null, category_name: null, values: [] }
      options.push(field)
    }
    if (!field.values.includes(value)) field.values.push(value)
  }
  return options
})

function toggleSpec(fieldId, value, checked) {
  const selected = `${fieldId}:${value}`
  const others = selectedSpecs.value.filter((item) => item !== selected)
  setFilters({ spec: checked ? [...others, selected] : others })
}

// 價格輸入框要按「套用」才生效
const price = reactive({ min: '', max: '' })
const priceError = ref('')
watch(
  () => [route.query.min_price, route.query.max_price],
  ([min, max]) => {
    Object.assign(price, { min: min ?? '', max: max ?? '' })
    priceError.value = ''
  },
  { immediate: true },
)

const priceRanges = [
  { label: '3,000 以下', min: '', max: 3000 },
  { label: '3,000–10,000', min: 3000, max: 10000 },
  { label: '10,000 以上', min: 10000, max: '' },
]

function applyPrice({ min, max }) {
  if (min !== '' && max !== '' && Number(min) > Number(max)) {
    priceError.value = '最低價不可高於最高價'
    return
  }
  priceError.value = ''
  setFilters({ min_price: min === '' ? undefined : min, max_price: max === '' ? undefined : max })
}

const sortOptions = [
  { value: 'newest', label: '最新上架' },
  { value: 'price_asc', label: '價格低到高' },
  { value: 'price_desc', label: '價格高到低' },
]
const sort = computed(() => route.query.sort || 'newest')
</script>

<template>
  <section class="mx-auto max-w-[1200px] py-8">
    <!-- 標題區 -->
    <div class="border-b border-line pb-6">
      <h1 class="text-3xl font-bold text-ink">{{ title }}</h1>
      <p role="status" class="mt-1 min-h-5 text-sm text-gray-500">
        <template v-if="loading">載入中…</template>
        <template v-else-if="!error">共 {{ products.length }} 項商品</template>
      </p>
    </div>

    <div class="mt-6 flex gap-10">
      <!-- 左側篩選欄 -->
      <!-- sticky：捲動時固定在畫面上方；self-start 避免被拉成和商品區一樣高 -->
      <aside class="sticky top-4 max-h-[calc(100vh-2rem)] w-60 shrink-0 self-start overflow-y-auto">
        <h2 class="border-b border-line pb-3 text-sm font-bold text-ink">篩選條件</h2>
        <div v-if="brandOptions.length" class="border-b border-line py-4">
          <p class="text-sm font-bold text-ink">品牌</p>
          <label v-for="b in brandOptions" :key="b.name" class="mt-3 flex cursor-pointer items-center gap-3 text-sm">
            <input
              type="checkbox"
              class="h-4 w-4 accent-ink"
              :value="b.name"
              :checked="selectedBrands.includes(b.name)"
              @change="toggleBrand(b.name, $event.target.checked)"
            />
            {{ b.name }}
            <span class="ml-auto text-xs text-gray-400">{{ b.count }}</span>
          </label>
        </div>

        <p v-if="!route.query.category && !specOptions.length" class="border-b border-line py-4 text-xs text-muted">
          選擇商品分類後，可依規格篩選。
        </p>
        <fieldset v-for="field in specOptions" :key="field.field_id" class="border-b border-line py-4">
          <legend class="sr-only">{{ field.category_name ? `${field.category_name} — ` : '' }}{{ field.name }}</legend>
          <p aria-hidden="true" class="text-sm font-bold text-ink">
            {{ field.category_name ? `${field.category_name} · ` : '' }}{{ field.name }}
          </p>
          <label v-for="value in field.values" :key="value" class="mt-3 flex cursor-pointer items-center gap-3 text-sm">
            <input
              type="checkbox"
              class="h-4 w-4 accent-ink"
              :value="`${field.field_id}:${value}`"
              :checked="selectedSpecs.includes(`${field.field_id}:${value}`)"
              @change="toggleSpec(field.field_id, value, $event.target.checked)"
            />
            {{ value }}{{ field.unit ? ` ${field.unit}` : '' }}
          </label>
        </fieldset>

        <form class="border-b border-line py-4" @submit.prevent="applyPrice(price)">
          <p class="text-sm font-bold text-ink">價格區間</p>
          <div class="mt-3 flex items-center gap-2 text-sm">
            <input v-model="price.min" type="number" min="0" placeholder="最低" aria-label="最低價"
              class="h-9 w-full min-w-0 rounded border border-line-strong bg-white px-2" />
            <span aria-hidden="true">–</span>
            <input v-model="price.max" type="number" min="0" placeholder="最高" aria-label="最高價"
              class="h-9 w-full min-w-0 rounded border border-line-strong bg-white px-2" />
            <button type="submit" class="h-9 shrink-0 cursor-pointer rounded bg-primary px-3 text-white hover:opacity-90">套用</button>
          </div>
          <p v-if="priceError" role="alert" class="mt-2 text-xs text-red-500">{{ priceError }}</p>
          <div class="mt-3 flex flex-wrap gap-2">
            <button
              v-for="range in priceRanges"
              :key="range.label"
              type="button"
              class="cursor-pointer rounded-full border border-line-strong bg-white px-3 py-1 text-xs hover:border-ink"
              @click="applyPrice(range)"
            >
              {{ range.label }}
            </button>
          </div>
        </form>

        <div class="py-4">
          <p class="text-sm font-bold text-ink">其他</p>
          <label class="mt-3 flex cursor-pointer items-center gap-3 text-sm">
            <input
              type="checkbox"
              class="h-4 w-4 accent-ink"
              :checked="route.query.in_stock === 'true'"
              @change="setFilters({ in_stock: $event.target.checked ? 'true' : undefined })"
            />
            只顯示有庫存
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
            :aria-pressed="sort === option.value"
            @click="setFilters({ sort: option.value })"
          >
            {{ option.label }}
          </button>
        </div>

        <!-- 商品格 -->
        <div v-if="error" role="alert" class="py-16 text-center text-sm text-gray-500">
          <!-- 400 是網址的篩選條件有誤，重試沒有用，直接顯示原因 -->
          <p>{{ error.status === 400 ? error.message : '商品載入失敗，請稍後再試' }}</p>
          <button v-if="error.status !== 400" type="button" class="mt-4 cursor-pointer text-ink underline" @click="load">重新載入</button>
          <RouterLink v-else :to="{ name: 'products' }" class="mt-4 inline-block text-ink underline">清除篩選條件</RouterLink>
        </div>
        <!-- 改變條件時保留舊結果並變淡，避免畫面閃爍 -->
        <ul v-else-if="products.length" class="grid auto-rows-fr grid-cols-3 gap-4" :class="{ 'opacity-50': loading }" :aria-busy="loading">
          <li v-for="p in products" :key="p.productid">
            <ProductCard :product="p" />
          </li>
        </ul>
        <p v-else-if="loaded && !loading" class="py-16 text-center text-sm text-gray-400">沒有符合條件的商品</p>
      </div>
    </div>
  </section>
</template>
