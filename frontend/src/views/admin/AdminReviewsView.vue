<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { errorMessage } from '@/api/client'
import { fetchAdminReviews } from '@/api/reviews'
import { formatDateTime } from '@/utils/orderStatus'

const reviews = ref([])
const summary = ref({ total: 0, avg_rating: null })
const loading = ref(false)
const error = ref(null)
const productIdError = ref('')

const filters = reactive({
  keyword: '',
  productid: '',
  rating: '',
})

const hasFilters = computed(() =>
  Boolean(filters.keyword.trim() || filters.productid.trim() || filters.rating),
)

const starsText = (rating) => '★'.repeat(rating) + '☆'.repeat(5 - rating)

async function load() {
  productIdError.value = ''
  const rawProductId = filters.productid.trim()
  if (rawProductId && !/^[1-9]\d*$/.test(rawProductId)) {
    productIdError.value = '商品編號必須為正整數'
    return
  }

  loading.value = true
  error.value = null
  try {
    const res = await fetchAdminReviews({
      keyword: filters.keyword.trim() || undefined,
      productid: rawProductId || undefined,
      rating: filters.rating || undefined,
    })
    reviews.value = res.reviews
    summary.value = res.summary ?? { total: res.reviews.length, avg_rating: null }
  } catch (e) {
    error.value = e
  } finally {
    loading.value = false
  }
}

function resetFilters() {
  filters.keyword = ''
  filters.productid = ''
  filters.rating = ''
  load()
}

onMounted(load)
</script>

<template>
  <section class="p-6">
    <div class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h2 class="text-xl font-bold text-ink">評價管理</h2>
        <p class="mt-1 text-sm text-muted">
          <template v-if="loading">載入中…</template>
          <template v-else-if="!error">
            共 {{ summary.total }} 則評價
            <template v-if="summary.avg_rating !== null">
              · 平均 <span class="font-medium text-amber-600">★ {{ summary.avg_rating.toFixed(1) }}</span>
            </template>
          </template>
        </p>
      </div>
    </div>

    <!-- 篩選列 -->
    <form
      class="mt-5 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-white p-4"
      @submit.prevent="load"
    >
      <input
        v-model="filters.keyword"
        type="search"
        placeholder="搜尋商品名稱、評論內容或會員"
        aria-label="搜尋關鍵字"
        class="h-10 min-w-[220px] flex-1 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
      />
      <input
        v-model="filters.productid"
        type="text"
        inputmode="numeric"
        placeholder="商品編號"
        aria-label="商品編號"
        class="h-10 w-32 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
      />
      <select
        v-model="filters.rating"
        aria-label="篩選評分"
        class="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
        @change="load"
      >
        <option value="">全部星等</option>
        <option value="5">5 星</option>
        <option value="4">4 星</option>
        <option value="3">3 星</option>
        <option value="2">2 星</option>
        <option value="1">1 星</option>
      </select>
      <button
        type="submit"
        class="h-10 cursor-pointer rounded-md bg-primary px-4 text-sm font-medium text-white hover:opacity-90"
      >
        查詢
      </button>
      <button
        v-if="hasFilters"
        type="button"
        class="h-10 cursor-pointer rounded-md border border-line-strong bg-white px-3 text-sm text-body hover:bg-page"
        @click="resetFilters"
      >
        清除條件
      </button>
    </form>

    <p v-if="productIdError" role="alert" class="mt-3 text-xs text-red-600">{{ productIdError }}</p>

    <!-- 錯誤狀態 -->
    <div v-if="error" role="alert" class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted">
      <p>{{ errorMessage(error) }}</p>
      <button type="button" class="mt-3 cursor-pointer text-ink underline" @click="load">重新載入</button>
    </div>

    <!-- 評價列表 -->
    <div v-else-if="reviews.length" class="mt-5 overflow-x-auto rounded-lg border border-line bg-white">
      <table class="w-full min-w-[820px] border-collapse text-left text-sm">
        <thead class="border-b border-line bg-page text-xs font-semibold text-muted">
          <tr>
            <th class="px-4 py-3">商品</th>
            <th class="px-4 py-3">評分</th>
            <th class="px-4 py-3">評論內容</th>
            <th class="px-4 py-3">會員 / 訂單</th>
            <th class="px-4 py-3">評價時間</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-line">
          <tr v-for="r in reviews" :key="r.review_id" class="hover:bg-page/60">
            <td class="px-4 py-3">
              <RouterLink
                :to="{ name: 'product-detail', params: { id: r.productid } }"
                class="font-medium text-ink hover:text-primary hover:underline"
              >
                {{ r.product_name }}
              </RouterLink>
              <p class="mt-0.5 text-xs text-muted">
                #{{ r.productid }} · {{ r.product_brand }}
                <template v-if="r.product_model"> · {{ r.product_model }}</template>
              </p>
            </td>
            <td class="px-4 py-3 whitespace-nowrap">
              <span
                class="text-amber-600"
                role="img"
                :aria-label="`${r.rating} 星`"
              >
                {{ starsText(r.rating) }}
              </span>
              <span class="ml-1.5 text-xs font-medium text-body">{{ r.rating }} / 5</span>
            </td>
            <td class="max-w-md px-4 py-3 text-body">
              <p v-if="r.comment" class="whitespace-pre-line leading-6">{{ r.comment }}</p>
              <span v-else class="text-xs text-muted">（無文字評論）</span>
            </td>
            <td class="px-4 py-3 whitespace-nowrap">
              <p class="font-medium text-ink">{{ r.customer_name }}</p>
              <p class="text-xs text-muted">
                {{ r.customer_loginid }} ·
                <RouterLink
                  :to="{ name: 'admin-order-detail', params: { id: r.orderid } }"
                  class="text-primary hover:underline"
                >
                  訂單 #{{ r.orderid }}
                </RouterLink>
              </p>
            </td>
            <td class="px-4 py-3 whitespace-nowrap text-body">{{ formatDateTime(r.created_at) }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <p v-else-if="!loading" class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted">
      目前沒有符合條件的評價
    </p>
  </section>
</template>
