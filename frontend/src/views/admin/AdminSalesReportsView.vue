<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { fetchSalesReport } from '@/api/adminReports'
import { errorMessage } from '@/api/client'
import AdminProductSalesPanel from '@/components/AdminProductSalesPanel.vue'
import { money } from '@/utils/price'

const activeTab = ref('sales') // 'sales' | 'products'

const PERIOD_OPTIONS = [
  { value: 'day', label: '日報表' },
  { value: 'week', label: '週報表' },
  { value: 'month', label: '月報表' },
]

const filters = reactive({
  period: 'day',
  from: '',
  to: '',
})

const summary = ref({
  total_orders: 0,
  total_sales: 0,
  avg_order_value: 0,
})
const rows = ref([])
const loading = ref(false)
const error = ref(null)
const dateError = ref('')

const hasDateFilters = computed(() => Boolean(filters.from || filters.to))

// 依期間彙總銷售額與筆數（升冪排序，供長條圖顯示時間趨勢）
const periodSeries = computed(() => {
  const map = new Map()
  for (const row of rows.value) {
    const existing = map.get(row.period_start) ?? {
      period_start: row.period_start,
      order_count: 0,
      total_sales: 0,
    }
    existing.order_count += row.order_count
    existing.total_sales += row.total_sales
    map.set(row.period_start, existing)
  }
  return [...map.values()].sort((a, b) => a.period_start.localeCompare(b.period_start))
})

const maxPeriodSales = computed(() =>
  periodSeries.value.reduce((max, item) => Math.max(max, item.total_sales), 0),
)

// 依倉庫彙總銷售額與佔比
const warehouseTotals = computed(() => {
  const map = new Map()
  for (const row of rows.value) {
    const existing = map.get(row.storeid) ?? {
      storeid: row.storeid,
      warehouse_name: row.warehouse_name,
      order_count: 0,
      total_sales: 0,
    }
    existing.order_count += row.order_count
    existing.total_sales += row.total_sales
    map.set(row.storeid, existing)
  }
  return [...map.values()].sort((a, b) => b.total_sales - a.total_sales || a.storeid - b.storeid)
})

function formatPeriodLabel(periodStart) {
  if (!periodStart) return ''
  if (filters.period === 'month') return periodStart.slice(0, 7)
  if (filters.period === 'week') return `${periodStart} 週`
  return periodStart
}

function barWidth(amount, max) {
  if (!max || amount <= 0) return '0%'
  const pct = Math.round((amount / max) * 100)
  return `${Math.max(pct, 2)}%`
}

function sharePercent(amount) {
  if (!summary.value.total_sales || amount <= 0) return '0.0%'
  return `${((amount / summary.value.total_sales) * 100).toFixed(1)}%`
}

async function load() {
  dateError.value = ''
  if (filters.from && filters.to && filters.from > filters.to) {
    dateError.value = '開始日期不可晚於結束日期'
    return
  }

  loading.value = true
  error.value = null
  try {
    const res = await fetchSalesReport({
      period: filters.period,
      from: filters.from || undefined,
      to: filters.to || undefined,
    })
    summary.value = res.summary
    rows.value = res.rows
  } catch (e) {
    error.value = e
  } finally {
    loading.value = false
  }
}

function selectPeriod(period) {
  if (filters.period === period) return
  filters.period = period
  load()
}

function resetDates() {
  filters.from = ''
  filters.to = ''
  load()
}

function switchTab(tab) {
  if (activeTab.value === tab) return
  activeTab.value = tab
  if (tab === 'sales') load()
}

onMounted(load)
</script>

<template>
  <section class="p-6">
    <div>
      <h2 class="text-xl font-bold text-ink">銷售報表</h2>
      <p class="mt-1 text-sm text-muted">
        <template v-if="activeTab === 'sales'">
          <template v-if="loading">載入報表資料中…</template>
          <template v-else-if="!error">依日、週、月與出貨倉庫統計有效訂單銷售表現（已排除取消訂單）</template>
        </template>
        <template v-else>統計指定期間各商品銷售數量與銷售金額排行（已排除取消訂單）</template>
      </p>
    </div>

    <!-- 頁籤切換 -->
    <div class="mt-5 flex gap-2 border-b border-line" role="tablist" aria-label="銷售報表類型">
      <button
        type="button"
        role="tab"
        :aria-selected="activeTab === 'sales'"
        class="cursor-pointer border-b-2 px-4 py-2.5 text-sm font-medium transition-colors"
        :class="
          activeTab === 'sales'
            ? 'border-primary text-primary'
            : 'border-transparent text-muted hover:text-ink'
        "
        @click="switchTab('sales')"
      >
        銷售總覽
      </button>
      <button
        type="button"
        role="tab"
        :aria-selected="activeTab === 'products'"
        class="cursor-pointer border-b-2 px-4 py-2.5 text-sm font-medium transition-colors"
        :class="
          activeTab === 'products'
            ? 'border-primary text-primary'
            : 'border-transparent text-muted hover:text-ink'
        "
        @click="switchTab('products')"
      >
        商品銷售統計
      </button>
    </div>

    <template v-if="activeTab === 'sales'">
    <!-- 週期與日期篩選 -->
    <form
      class="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-white p-4"
      @submit.prevent="load"
    >
      <div class="inline-flex rounded-md border border-line-strong bg-page p-0.5" role="group" aria-label="報表統計週期">
        <button
          v-for="opt in PERIOD_OPTIONS"
          :key="opt.value"
          type="button"
          class="cursor-pointer rounded px-3.5 py-1.5 text-sm font-medium transition-colors"
          :class="
            filters.period === opt.value
              ? 'bg-primary text-white shadow-xs'
              : 'text-body hover:text-ink'
          "
          :aria-pressed="filters.period === opt.value"
          @click="selectPeriod(opt.value)"
        >
          {{ opt.label }}
        </button>
      </div>

      <div class="flex flex-wrap items-center gap-2 text-sm text-muted">
        <input
          v-model="filters.from"
          type="date"
          aria-label="開始日期"
          class="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
        />
        <span>至</span>
        <input
          v-model="filters.to"
          type="date"
          aria-label="結束日期"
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
      <button type="button" class="mt-3 cursor-pointer text-ink underline" @click="load">重新載入</button>
    </div>

    <template v-else>
      <!-- 總覽統計卡片 -->
      <div class="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div class="rounded-lg border border-line bg-white p-5">
          <p class="text-xs font-medium text-muted">總銷售額</p>
          <p class="mt-2 text-2xl font-bold text-ink">{{ money(summary.total_sales) }}</p>
        </div>
        <div class="rounded-lg border border-line bg-white p-5">
          <p class="text-xs font-medium text-muted">有效訂單數</p>
          <p class="mt-2 text-2xl font-bold text-ink">
            {{ summary.total_orders.toLocaleString('zh-TW') }}
            <span class="text-sm font-normal text-muted">筆</span>
          </p>
        </div>
        <div class="rounded-lg border border-line bg-white p-5">
          <p class="text-xs font-medium text-muted">平均客單價</p>
          <p class="mt-2 text-2xl font-bold text-ink">{{ money(summary.avg_order_value) }}</p>
        </div>
      </div>

      <!-- 視覺化圖表區 -->
      <div v-if="rows.length" class="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-3">
        <!-- 期間銷售趨勢長條圖 -->
        <div class="rounded-lg border border-line bg-white p-5 lg:col-span-2">
          <div class="flex items-center justify-between">
            <h3 class="text-sm font-semibold text-ink">各期間銷售額趨勢</h3>
            <span class="text-xs text-muted">共 {{ periodSeries.length }} 個期間</span>
          </div>
          <div class="mt-4 space-y-3" data-testid="period-chart">
            <div v-for="item in periodSeries" :key="item.period_start" class="space-y-1">
              <div class="flex items-baseline justify-between gap-2 text-xs">
                <span class="font-medium text-ink">{{ formatPeriodLabel(item.period_start) }}</span>
                <span class="text-muted">
                  {{ money(item.total_sales) }}（{{ item.order_count }} 筆）
                </span>
              </div>
              <div class="h-3 w-full overflow-hidden rounded-full bg-page">
                <div
                  class="h-full rounded-full bg-primary transition-all duration-300"
                  :style="{ width: barWidth(item.total_sales, maxPeriodSales) }"
                />
              </div>
            </div>
          </div>
        </div>

        <!-- 各倉庫銷售佔比 -->
        <div class="rounded-lg border border-line bg-white p-5">
          <h3 class="text-sm font-semibold text-ink">各倉庫銷售佔比</h3>
          <div class="mt-4 space-y-3.5" data-testid="warehouse-chart">
            <div v-for="wh in warehouseTotals" :key="wh.storeid" class="space-y-1">
              <div class="flex items-baseline justify-between gap-2 text-xs">
                <span class="font-medium text-ink">{{ wh.warehouse_name }}</span>
                <span class="text-muted">{{ sharePercent(wh.total_sales) }}</span>
              </div>
              <div class="h-2.5 w-full overflow-hidden rounded-full bg-page">
                <div
                  class="h-full rounded-full bg-stock transition-all duration-300"
                  :style="{ width: barWidth(wh.total_sales, summary.total_sales) }"
                />
              </div>
              <p class="text-xs text-muted">
                {{ money(wh.total_sales) }} · {{ wh.order_count }} 筆訂單
              </p>
            </div>
          </div>
        </div>
      </div>

      <!-- 期間／倉庫明細表格 -->
      <div v-if="rows.length" class="mt-5 overflow-x-auto rounded-lg border border-line bg-white">
        <table class="w-full min-w-[600px] border-collapse text-left text-sm">
          <thead class="border-b border-line bg-page text-xs font-semibold text-muted">
            <tr>
              <th class="px-4 py-3">統計期間</th>
              <th class="px-4 py-3">出貨倉庫</th>
              <th class="px-4 py-3 text-right">訂單數</th>
              <th class="px-4 py-3 text-right">銷售總額</th>
              <th class="px-4 py-3 text-right">銷售佔比</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-line">
            <tr
              v-for="row in rows"
              :key="`${row.period_start}-${row.storeid}`"
              class="hover:bg-page/60"
            >
              <td class="px-4 py-3 font-medium text-ink">{{ formatPeriodLabel(row.period_start) }}</td>
              <td class="px-4 py-3 text-body">{{ row.warehouse_name }}</td>
              <td class="px-4 py-3 text-right text-body">{{ row.order_count.toLocaleString('zh-TW') }}</td>
              <td class="px-4 py-3 text-right font-semibold text-ink">{{ money(row.total_sales) }}</td>
              <td class="px-4 py-3 text-right text-muted">{{ sharePercent(row.total_sales) }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <p
        v-else-if="!loading"
        class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted"
      >
        目前區間內沒有銷售資料
      </p>
    </template>
    </template>

    <AdminProductSalesPanel v-else />
  </section>
</template>
