<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { getProductSalesReport } from '@/api/adminReports'
import { errorMessage } from '@/api/client'
import TablePagination from '@/components/TablePagination.vue'
import { usePagination } from '@/composables/usePagination'
import { money } from '@/utils/price'

const props = defineProps({
  storeid: { type: [Number, String], default: '' },
})

const SORT_OPTIONS = [
  { value: 'revenue_desc', label: '依銷售額' },
  { value: 'qty_desc', label: '依銷量' },
]

const filters = reactive({
  from: '',
  to: '',
  sort: 'revenue_desc',
})

const summary = ref({
  total_products: 0,
  total_qty: 0,
  total_revenue: 0,
})
const rows = ref([])
const rowsPagination = usePagination(rows)
const loading = ref(false)
const error = ref(null)
const dateError = ref('')

const hasDateFilters = computed(() => Boolean(filters.from || filters.to))

async function load() {
  dateError.value = ''
  if (filters.from && filters.to && filters.from > filters.to) {
    dateError.value = '開始日期不可晚於結束日期'
    return
  }

  loading.value = true
  error.value = null
  try {
    const res = await getProductSalesReport({
      from: filters.from || undefined,
      to: filters.to || undefined,
      sort: filters.sort,
      storeid: props.storeid ? Number(props.storeid) : undefined,
    })
    summary.value = res.summary
    rows.value = res.rows
  } catch (e) {
    error.value = e
  } finally {
    loading.value = false
  }
}

function selectSort(sort) {
  if (filters.sort === sort) return
  filters.sort = sort
  load()
}

function resetDates() {
  filters.from = ''
  filters.to = ''
  load()
}

watch(
  () => props.storeid,
  () => {
    load()
  },
)

onMounted(load)
</script>

<template>
  <div data-testid="product-sales-panel">
    <!-- 日期區間與排序切換 -->
    <form
      class="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-white p-4"
      @submit.prevent="load"
    >
      <div
        class="inline-flex rounded-md border border-line-strong bg-page p-0.5"
        role="group"
        aria-label="商品銷售排序方式"
      >
        <button
          v-for="opt in SORT_OPTIONS"
          :key="opt.value"
          type="button"
          class="cursor-pointer rounded px-3.5 py-1.5 text-sm font-medium transition-colors"
          :class="
            filters.sort === opt.value
              ? 'bg-primary text-white shadow-xs'
              : 'text-body hover:text-ink'
          "
          :aria-pressed="filters.sort === opt.value"
          @click="selectSort(opt.value)"
        >
          {{ opt.label }}
        </button>
      </div>

      <div class="flex flex-wrap items-center gap-2 text-sm text-muted">
        <input
          v-model="filters.from"
          type="date"
          aria-label="商品銷售開始日期"
          class="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
        />
        <span>至</span>
        <input
          v-model="filters.to"
          type="date"
          aria-label="商品銷售結束日期"
          class="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
        />
        <button
          type="submit"
          class="h-10 cursor-pointer rounded-md bg-primary px-4 text-sm font-medium text-white hover:opacity-90"
        >
          查詢
        </button>
        <button
          v-if="hasDateFilters"
          type="button"
          class="h-10 cursor-pointer rounded-md border border-line-strong bg-white px-3 text-sm text-body hover:bg-page"
          @click="resetDates"
        >
          清除日期
        </button>
      </div>
    </form>

    <p v-if="dateError" role="alert" class="mt-3 text-xs text-red-600">{{ dateError }}</p>

    <!-- 錯誤狀態 -->
    <div
      v-if="error"
      role="alert"
      class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted"
    >
      <p>{{ errorMessage(error) }}</p>
      <button type="button" class="mt-3 cursor-pointer text-ink underline" @click="load">
        重新載入
      </button>
    </div>

    <template v-else>
      <!-- 摘要 KPI 卡片 -->
      <div class="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div class="rounded-lg border border-line bg-white p-5">
          <p class="text-xs font-medium text-muted">銷售商品種類</p>
          <p class="mt-2 text-2xl font-bold text-ink">
            {{ summary.total_products.toLocaleString('zh-TW') }}
            <span class="text-sm font-normal text-muted">項</span>
          </p>
        </div>
        <div class="rounded-lg border border-line bg-white p-5">
          <p class="text-xs font-medium text-muted">銷售總數量</p>
          <p class="mt-2 text-2xl font-bold text-ink">
            {{ summary.total_qty.toLocaleString('zh-TW') }}
            <span class="text-sm font-normal text-muted">件</span>
          </p>
        </div>
        <div class="rounded-lg border border-line bg-white p-5">
          <p class="text-xs font-medium text-muted">商品銷售總額</p>
          <p class="mt-2 text-2xl font-bold text-ink">{{ money(summary.total_revenue) }}</p>
        </div>
      </div>

      <!-- 商品銷售排行表 -->
      <div v-if="rows.length" class="mt-5 overflow-x-auto rounded-lg border border-line bg-white">
        <table class="w-full min-w-[720px] border-collapse text-left text-sm">
          <thead class="border-b border-line bg-page text-xs font-semibold text-muted">
            <tr>
              <th class="px-4 py-3 text-center">排名</th>
              <th class="px-4 py-3">商品名稱 / 型號</th>
              <th class="px-4 py-3">品牌 / 分類</th>
              <th class="px-4 py-3 text-right">銷售數量</th>
              <th class="px-4 py-3 text-right">訂單數</th>
              <th class="px-4 py-3 text-right">銷售金額</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-line">
            <tr
              v-for="(row, index) in rowsPagination.paginatedItems.value"
              :key="row.productid"
              class="hover:bg-page/60"
            >
              <td class="px-4 py-3 text-center font-semibold text-muted">
                {{ (rowsPagination.page.value - 1) * rowsPagination.pageSize.value + index + 1 }}
              </td>
              <td class="px-4 py-3">
                <p class="font-medium text-ink">{{ row.product_name }}</p>
                <p v-if="row.model" class="text-xs text-muted">{{ row.model }}</p>
              </td>
              <td class="px-4 py-3 text-body">
                <p>{{ row.brand }}</p>
                <p class="text-xs text-muted">{{ row.category }}</p>
              </td>
              <td class="px-4 py-3 text-right text-body">
                <p class="font-semibold text-ink">{{ row.total_qty.toLocaleString('zh-TW') }}</p>
                <p v-if="row.gift_qty > 0" class="text-xs text-muted">
                  付費 {{ row.paid_qty }} / 贈品 {{ row.gift_qty }}
                </p>
              </td>
              <td class="px-4 py-3 text-right text-body">
                {{ row.order_count.toLocaleString('zh-TW') }}
              </td>
              <td class="px-4 py-3 text-right font-semibold text-ink">
                {{ money(row.total_revenue) }}
              </td>
            </tr>
          </tbody>
        </table>
        <TablePagination
          v-model:page="rowsPagination.page.value"
          v-model:page-size="rowsPagination.pageSize.value"
          :total="rowsPagination.total.value"
        />
      </div>

      <p
        v-else-if="!loading"
        class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted"
      >
        目前區間內沒有商品銷售資料
      </p>
    </template>
  </div>
</template>
