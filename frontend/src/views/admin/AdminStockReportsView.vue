<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { getStockReport } from '@/api/adminReports'
import { errorMessage } from '@/api/client'
import AdminProductSalesPanel from '@/components/AdminProductSalesPanel.vue'
import TablePagination from '@/components/TablePagination.vue'
import { usePagination } from '@/composables/usePagination'
import { money } from '@/utils/price'

const activeTab = ref('stock') // 'stock' | 'products'

const scope = ref({ is_admin: false, storeid: null })
const warehouses = ref([])
const summary = ref({
  total_sku: 0,
  total_on_hand: 0,
  total_reserved: 0,
  total_available: 0,
  total_stock_value: 0,
  low_stock_count: 0,
})
const rows = ref([])
const rowsPagination = usePagination(rows)
const lowStockItems = ref([])
const loading = ref(false)
const error = ref(null)
const thresholdError = ref('')

const filters = reactive({
  storeid: '',
  low_stock_threshold: 5,
  only_low_stock: false,
})

const assignedWarehouseName = computed(() => {
  if (scope.value.is_admin || !warehouses.value.length) return ''
  return warehouses.value[0]?.name ?? `倉庫 #${scope.value.storeid}`
})

async function loadStock() {
  thresholdError.value = ''
  const parsedThreshold = Number(filters.low_stock_threshold)
  if (
    filters.low_stock_threshold === '' ||
    !Number.isInteger(parsedThreshold) ||
    parsedThreshold < 0
  ) {
    thresholdError.value = '低庫存門檻必須為非負整數'
    return
  }

  loading.value = true
  error.value = null
  try {
    const res = await getStockReport({
      storeid: scope.value.is_admin && filters.storeid ? Number(filters.storeid) : undefined,
      low_stock_threshold: parsedThreshold,
      only_low_stock: filters.only_low_stock ? 'true' : undefined,
    })
    scope.value = res.scope ?? { is_admin: false, storeid: null }
    warehouses.value = res.warehouses ?? []
    summary.value = res.summary
    rows.value = res.rows ?? []
    lowStockItems.value = res.low_stock_items ?? []
  } catch (e) {
    error.value = e
  } finally {
    loading.value = false
  }
}

function switchTab(tab) {
  if (activeTab.value === tab) return
  activeTab.value = tab
  if (tab === 'stock') loadStock()
}

function resetStockFilters() {
  filters.storeid = ''
  filters.low_stock_threshold = 5
  filters.only_low_stock = false
  loadStock()
}

onMounted(loadStock)
</script>

<template>
  <section class="p-6">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 class="text-xl font-bold text-ink">庫存報表</h2>
        <p class="mt-1 text-sm text-muted">
          <template v-if="activeTab === 'stock'">
            <template v-if="loading">載入庫存報表中…</template>
            <template v-else-if="!error">即時檢視各倉庫庫存水位、估值與低庫存警示</template>
          </template>
          <template v-else>統計指定期間各商品銷售數量與銷售金額排行（已排除取消訂單）</template>
        </p>
      </div>

      <span
        v-if="!scope.is_admin && assignedWarehouseName"
        class="rounded-md border border-line-strong bg-white px-3 py-1.5 text-xs font-medium text-ink"
      >
        所屬倉庫：{{ assignedWarehouseName }}
      </span>
    </div>

    <!-- 頁籤切換 -->
    <div class="mt-5 flex gap-2 border-b border-line" role="tablist" aria-label="報表類型">
      <button
        type="button"
        role="tab"
        :aria-selected="activeTab === 'stock'"
        class="cursor-pointer border-b-2 px-4 py-2.5 text-sm font-medium transition-colors"
        :class="
          activeTab === 'stock'
            ? 'border-primary text-primary'
            : 'border-transparent text-muted hover:text-ink'
        "
        @click="switchTab('stock')"
      >
        庫存報表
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

    <!-- 頁籤一：庫存報表 -->
    <template v-if="activeTab === 'stock'">
      <!-- 篩選條件 -->
      <form
        class="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-white p-4"
        @submit.prevent="loadStock"
      >
        <div class="flex flex-wrap items-center gap-3 text-sm">
          <label v-if="scope.is_admin" class="flex items-center gap-2 text-body">
            <span>倉庫</span>
            <select
              v-model="filters.storeid"
              aria-label="篩選倉庫"
              class="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
              @change="loadStock"
            >
              <option value="">全部倉庫</option>
              <option v-for="wh in warehouses" :key="wh.storeid" :value="String(wh.storeid)">
                {{ wh.name }}
              </option>
            </select>
          </label>

          <label class="flex items-center gap-2 text-body">
            <span>低庫存門檻</span>
            <input
              v-model.number="filters.low_stock_threshold"
              type="number"
              min="0"
              step="1"
              aria-label="低庫存門檻"
              class="h-10 w-24 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            />
          </label>

          <label class="flex cursor-pointer items-center gap-2 text-body">
            <input
              v-model="filters.only_low_stock"
              type="checkbox"
              class="h-4 w-4 accent-primary"
              @change="loadStock"
            />
            <span>僅顯示低庫存</span>
          </label>
        </div>

        <div class="flex items-center gap-2">
          <button
            type="submit"
            class="h-10 cursor-pointer rounded-md bg-primary px-4 text-sm font-medium text-white hover:opacity-90"
          >
            查詢
          </button>
          <button
            type="button"
            class="h-10 cursor-pointer rounded-md border border-line-strong bg-white px-3 text-sm text-body hover:bg-page"
            @click="resetStockFilters"
          >
            重設
          </button>
        </div>
      </form>

      <p v-if="thresholdError" role="alert" class="mt-3 text-xs text-red-600">
        {{ thresholdError }}
      </p>

      <!-- 錯誤狀態 -->
      <div
        v-if="error"
        role="alert"
        class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted"
      >
        <p>{{ errorMessage(error) }}</p>
        <button type="button" class="mt-3 cursor-pointer text-ink underline" @click="loadStock">
          重新載入
        </button>
      </div>

      <template v-else>
        <!-- 摘要 KPI 卡片 -->
        <div class="mt-5 grid grid-cols-2 gap-4 lg:grid-cols-5">
          <div class="rounded-lg border border-line bg-white p-4">
            <p class="text-xs font-medium text-muted">SKU 數</p>
            <p class="mt-2 text-2xl font-bold text-ink">
              {{ summary.total_sku.toLocaleString('zh-TW') }}
            </p>
          </div>
          <div class="rounded-lg border border-line bg-white p-4">
            <p class="text-xs font-medium text-muted">現有庫存總量</p>
            <p class="mt-2 text-2xl font-bold text-ink">
              {{ summary.total_on_hand.toLocaleString('zh-TW') }}
            </p>
          </div>
          <div class="rounded-lg border border-line bg-white p-4">
            <p class="text-xs font-medium text-muted">可售總量</p>
            <p class="mt-2 text-2xl font-bold text-ink">
              {{ summary.total_available.toLocaleString('zh-TW') }}
            </p>
          </div>
          <div class="rounded-lg border border-line bg-white p-4">
            <p class="text-xs font-medium text-muted">庫存總金額</p>
            <p class="mt-2 text-2xl font-bold text-ink">
              {{ money(summary.total_stock_value) }}
            </p>
          </div>
          <div class="rounded-lg border border-line bg-white p-4">
            <p class="text-xs font-medium text-muted">低庫存項數</p>
            <p
              class="mt-2 text-2xl font-bold"
              :class="summary.low_stock_count > 0 ? 'text-amber-700' : 'text-ink'"
            >
              {{ summary.low_stock_count.toLocaleString('zh-TW') }}
            </p>
          </div>
        </div>

        <!-- 低庫存警示區 -->
        <div
          v-if="lowStockItems.length"
          data-testid="low-stock-alert"
          class="mt-5 rounded-lg border border-amber-200 bg-amber-50/70 p-4"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-sm font-semibold text-amber-900">
              低庫存警示（可售 ≤ {{ filters.low_stock_threshold }} 件，共 {{ lowStockItems.length }} 筆）
            </h3>
          </div>
          <ul class="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <li
              v-for="item in lowStockItems"
              :key="`low-${item.storeid}-${item.productid}`"
              class="flex items-center justify-between gap-2 rounded-md border border-amber-200/80 bg-white px-3 py-2 text-xs"
            >
              <div class="min-w-0">
                <p class="truncate font-medium text-ink">{{ item.product_name }}</p>
                <p class="text-muted">{{ item.warehouse_name }} · {{ item.model || `#${item.productid}` }}</p>
              </div>
              <span
                class="shrink-0 rounded px-2 py-0.5 font-semibold"
                :class="
                  item.available_qty === 0
                    ? 'bg-red-100 text-red-700'
                    : 'bg-amber-100 text-amber-800'
                "
              >
                可售 {{ item.available_qty }}
              </span>
            </li>
          </ul>
        </div>

        <!-- 完整庫存明細表 -->
        <div v-if="rows.length" class="mt-5 overflow-x-auto rounded-lg border border-line bg-white">
          <table class="w-full min-w-[820px] border-collapse text-left text-sm">
            <thead class="border-b border-line bg-page text-xs font-semibold text-muted">
              <tr>
                <th class="px-4 py-3">倉庫</th>
                <th class="px-4 py-3">商品名稱 / 型號</th>
                <th class="px-4 py-3">品牌 / 分類</th>
                <th class="px-4 py-3 text-right">單價</th>
                <th class="px-4 py-3 text-right">現有</th>
                <th class="px-4 py-3 text-right">預扣</th>
                <th class="px-4 py-3 text-right">可售</th>
                <th class="px-4 py-3 text-right">庫存金額</th>
                <th class="px-4 py-3 text-center">狀態</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-line">
              <tr
                v-for="row in rowsPagination.paginatedItems.value"
                :key="`${row.storeid}-${row.productid}`"
                class="hover:bg-page/60"
              >
                <td class="px-4 py-3 text-body">{{ row.warehouse_name }}</td>
                <td class="px-4 py-3">
                  <p class="font-medium text-ink">{{ row.product_name }}</p>
                  <p v-if="row.model" class="text-xs text-muted">{{ row.model }}</p>
                </td>
                <td class="px-4 py-3 text-body">
                  <p>{{ row.brand }}</p>
                  <p class="text-xs text-muted">{{ row.category }}</p>
                </td>
                <td class="px-4 py-3 text-right text-body">{{ money(row.unit_price) }}</td>
                <td class="px-4 py-3 text-right text-body">
                  {{ row.on_hand_qty.toLocaleString('zh-TW') }}
                </td>
                <td class="px-4 py-3 text-right text-muted">
                  {{ row.reserved_qty.toLocaleString('zh-TW') }}
                </td>
                <td class="px-4 py-3 text-right font-semibold text-ink">
                  {{ row.available_qty.toLocaleString('zh-TW') }}
                </td>
                <td class="px-4 py-3 text-right font-semibold text-ink">
                  {{ money(row.stock_value) }}
                </td>
                <td class="px-4 py-3 text-center">
                  <span
                    v-if="row.available_qty === 0"
                    class="inline-block rounded bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700"
                  >
                    缺貨
                  </span>
                  <span
                    v-else-if="row.is_low_stock"
                    class="inline-block rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800"
                  >
                    低庫存
                  </span>
                  <span
                    v-else
                    class="inline-block rounded bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700"
                  >
                    正常
                  </span>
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
          目前沒有符合條件的庫存資料
        </p>
      </template>
    </template>

    <!-- 頁籤二：商品銷售統計 -->
    <AdminProductSalesPanel
      v-else
      :storeid="scope.is_admin ? filters.storeid : ''"
    />
  </section>
</template>
