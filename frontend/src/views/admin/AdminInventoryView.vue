<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import {
  fetchAdminInventory,
  fetchInventoryLogs,
  fetchProductInventoryDistribution,
} from '@/api/adminWms'
import { errorMessage } from '@/api/client'
import TablePagination from '@/components/TablePagination.vue'
import { usePagination } from '@/composables/usePagination'

const LOG_TYPE_LABELS = {
  inbound: '進貨入庫',
  outbound: '訂單出貨',
  adjustment: '盤點調整',
}

const SOURCE_TYPE_LABELS = {
  purchase: '進貨單',
  order: '訂單',
  stocktake: '盤點單',
}

const activeTab = ref('inventory') // 'inventory' | 'logs'

const scope = ref({ is_admin: false, storeid: null })
const warehouses = ref([])

// 庫存總覽狀態
const items = ref([])
const itemsPagination = usePagination(items)
const summary = ref({
  total_records: 0,
  total_on_hand: 0,
  total_reserved: 0,
  total_available: 0,
  low_stock_count: 0,
  out_of_stock_count: 0,
  low_stock_threshold: 5,
})
const loading = ref(false)
const error = ref(null)

const invFilters = reactive({
  storeid: '',
  keyword: '',
  low_stock: false,
  out_of_stock: false,
})

// 異動明細狀態
const logs = ref([])
const logsPagination = usePagination(logs)
const logsLoading = ref(false)
const logsError = ref(null)
const logFilters = reactive({
  storeid: '',
  type: '',
  source_type: '',
})

// 單一商品庫存分布與異動彈窗
const detailOpen = ref(false)
const detailLoading = ref(false)
const detailError = ref(null)
const detailData = ref(null)

const assignedWarehouseName = computed(() => {
  if (scope.value.is_admin || !warehouses.value.length) return ''
  return warehouses.value[0]?.name ?? `倉庫 #${scope.value.storeid}`
})

const hasInvFilters = computed(() =>
  Boolean(invFilters.storeid || invFilters.keyword.trim() || invFilters.low_stock || invFilters.out_of_stock),
)

const hasLogFilters = computed(() =>
  Boolean(logFilters.storeid || logFilters.type || logFilters.source_type),
)

function formatDateTime(iso) {
  if (!iso) return '—'
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return iso
  return dt.toLocaleString('zh-TW', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function logTypeBadgeClass(type) {
  if (type === 'inbound') return 'bg-emerald-50 text-emerald-700'
  if (type === 'outbound') return 'bg-sky-50 text-sky-700'
  return 'bg-amber-50 text-amber-800'
}

function formatSource(log) {
  const label = SOURCE_TYPE_LABELS[log.source_type] ?? log.source_type
  return log.source_id ? `${label} #${log.source_id}` : label
}

async function loadInventory() {
  loading.value = true
  error.value = null
  try {
    const res = await fetchAdminInventory({
      storeid: scope.value.is_admin && invFilters.storeid ? invFilters.storeid : undefined,
      keyword: invFilters.keyword.trim() || undefined,
      low_stock: invFilters.low_stock ? 'true' : undefined,
      out_of_stock: invFilters.out_of_stock ? 'true' : undefined,
    })
    scope.value = res.scope
    warehouses.value = res.warehouses
    summary.value = res.summary
    items.value = res.items
  } catch (e) {
    error.value = e
  } finally {
    loading.value = false
  }
}

async function loadLogs() {
  logsLoading.value = true
  logsError.value = null
  try {
    const res = await fetchInventoryLogs({
      storeid: scope.value.is_admin && logFilters.storeid ? logFilters.storeid : undefined,
      type: logFilters.type || undefined,
      source_type: logFilters.source_type || undefined,
    })
    logs.value = res.logs
  } catch (e) {
    logsError.value = e
  } finally {
    logsLoading.value = false
  }
}

function switchTab(tab) {
  if (activeTab.value === tab) return
  activeTab.value = tab
  if (tab === 'logs') loadLogs()
  else loadInventory()
}

function resetInvFilters() {
  invFilters.storeid = ''
  invFilters.keyword = ''
  invFilters.low_stock = false
  invFilters.out_of_stock = false
  loadInventory()
}

function resetLogFilters() {
  logFilters.storeid = ''
  logFilters.type = ''
  logFilters.source_type = ''
  loadLogs()
}

async function openProductDetail(productid) {
  detailOpen.value = true
  detailLoading.value = true
  detailError.value = null
  detailData.value = null
  try {
    detailData.value = await fetchProductInventoryDistribution(productid)
  } catch (e) {
    detailError.value = e
  } finally {
    detailLoading.value = false
  }
}

function closeDetail() {
  detailOpen.value = false
}

onMounted(loadInventory)
</script>

<template>
  <section class="p-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h2 class="text-xl font-bold text-ink">庫存查詢與異動明細</h2>
        <p class="mt-1 text-sm text-muted">
          <template v-if="scope.is_admin">系統管理員模式：可檢視所有倉庫庫存分布與異動紀錄</template>
          <template v-else-if="assignedWarehouseName">
            所屬倉庫：{{ assignedWarehouseName }}（僅限檢視所屬倉庫資料）
          </template>
          <template v-else>查詢商品現有、預扣、可售數量與庫存異動歷程</template>
        </p>
      </div>

      <div class="inline-flex rounded-md border border-line-strong bg-page p-0.5" role="tablist" aria-label="庫存檢視模式">
        <button
          type="button"
          role="tab"
          :aria-selected="activeTab === 'inventory'"
          class="cursor-pointer rounded px-4 py-1.5 text-sm font-medium transition-colors"
          :class="activeTab === 'inventory' ? 'bg-primary text-white shadow-xs' : 'text-body hover:text-ink'"
          @click="switchTab('inventory')"
        >
          各倉庫存總覽
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="activeTab === 'logs'"
          class="cursor-pointer rounded px-4 py-1.5 text-sm font-medium transition-colors"
          :class="activeTab === 'logs' ? 'bg-primary text-white shadow-xs' : 'text-body hover:text-ink'"
          @click="switchTab('logs')"
        >
          庫存異動明細
        </button>
      </div>
    </div>

    <!-- Tab 1：各倉庫存總覽 -->
    <template v-if="activeTab === 'inventory'">
      <!-- 統計卡片 -->
      <div class="mt-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div class="rounded-lg border border-line bg-white p-4">
          <p class="text-xs font-medium text-muted">現有總數量</p>
          <p class="mt-1.5 text-2xl font-bold text-ink">{{ summary.total_on_hand.toLocaleString('zh-TW') }}</p>
        </div>
        <div class="rounded-lg border border-line bg-white p-4">
          <p class="text-xs font-medium text-muted">預扣總數量</p>
          <p class="mt-1.5 text-2xl font-bold text-amber-700">{{ summary.total_reserved.toLocaleString('zh-TW') }}</p>
        </div>
        <div class="rounded-lg border border-line bg-white p-4">
          <p class="text-xs font-medium text-muted">可售總數量</p>
          <p class="mt-1.5 text-2xl font-bold text-stock">{{ summary.total_available.toLocaleString('zh-TW') }}</p>
        </div>
        <div class="rounded-lg border border-line bg-white p-4">
          <p class="text-xs font-medium text-muted">低庫存 / 缺貨項數</p>
          <p class="mt-1.5 text-2xl font-bold text-ink">
            <span class="text-amber-700">{{ summary.low_stock_count }}</span>
            <span class="mx-1 text-base font-normal text-muted">/</span>
            <span class="text-red-600">{{ summary.out_of_stock_count }}</span>
          </p>
        </div>
      </div>

      <!-- 篩選列 -->
      <form
        class="mt-5 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-white p-4"
        @submit.prevent="loadInventory"
      >
        <input
          v-model="invFilters.keyword"
          type="search"
          placeholder="搜尋商品名稱、型號、品牌"
          aria-label="搜尋庫存商品"
          class="h-10 min-w-[220px] flex-1 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
        />
        <select
          v-if="scope.is_admin"
          v-model="invFilters.storeid"
          aria-label="篩選倉庫"
          class="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
          @change="loadInventory"
        >
          <option value="">全部倉庫</option>
          <option v-for="wh in warehouses" :key="wh.storeid" :value="String(wh.storeid)">
            {{ wh.name }}{{ wh.status === 'disabled' ? '（已停用）' : '' }}
          </option>
        </select>

        <label class="inline-flex cursor-pointer items-center gap-1.5 text-sm text-body">
          <input
            v-model="invFilters.low_stock"
            type="checkbox"
            class="h-4 w-4 rounded border-line-strong"
            @change="loadInventory"
          />
          低庫存（≤ {{ summary.low_stock_threshold }}）
        </label>

        <label class="inline-flex cursor-pointer items-center gap-1.5 text-sm text-body">
          <input
            v-model="invFilters.out_of_stock"
            type="checkbox"
            class="h-4 w-4 rounded border-line-strong"
            @change="loadInventory"
          />
          僅看缺貨
        </label>

        <button
          type="submit"
          class="h-10 cursor-pointer rounded-md bg-primary px-4 text-sm font-medium text-white hover:opacity-90"
        >
          查詢
        </button>
        <button
          v-if="hasInvFilters"
          type="button"
          class="h-10 cursor-pointer rounded-md border border-line-strong bg-white px-3 text-sm text-body hover:bg-page"
          @click="resetInvFilters"
        >
          清除條件
        </button>
      </form>

      <div
        v-if="error"
        role="alert"
        class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted"
      >
        <p>{{ errorMessage(error) }}</p>
        <button type="button" class="mt-3 cursor-pointer text-ink underline" @click="loadInventory">重新載入</button>
      </div>

      <div v-else-if="items.length" class="mt-5 overflow-x-auto rounded-lg border border-line bg-white">
        <table class="w-full min-w-[820px] border-collapse text-left text-sm">
          <thead class="border-b border-line bg-page text-xs font-semibold text-muted">
            <tr>
              <th class="px-4 py-3">商品</th>
              <th class="px-4 py-3">倉庫 / 儲位</th>
              <th class="px-4 py-3 text-right">現有數量</th>
              <th class="px-4 py-3 text-right">預扣數量</th>
              <th class="px-4 py-3 text-right">可售數量</th>
              <th class="px-4 py-3 text-right">操作</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-line">
            <tr
              v-for="row in itemsPagination.paginatedItems.value"
              :key="`${row.storeid}-${row.productid}`"
              class="hover:bg-page/60"
            >
              <td class="px-4 py-3">
                <p class="font-medium text-ink">{{ row.product_name }}</p>
                <p class="text-xs text-muted">
                  {{ row.brand }} · {{ row.model || `#${row.productid}` }}
                  <span v-if="row.sn_required" class="ml-1 rounded bg-page px-1.5 py-0.5 text-[11px] text-body">序號追蹤</span>
                </p>
              </td>
              <td class="px-4 py-3">
                <p class="text-ink">
                  {{ row.warehouse_name }}
                  <span
                    v-if="row.warehouse_status === 'disabled'"
                    class="ml-1 rounded bg-gray-100 px-1.5 py-0.5 text-[11px] text-muted"
                  >
                    已停用
                  </span>
                </p>
                <p class="text-xs text-muted">儲位：{{ row.bin_code || '未指定' }}</p>
              </td>
              <td class="px-4 py-3 text-right text-body">{{ row.on_hand_qty }}</td>
              <td class="px-4 py-3 text-right text-body">{{ row.reserved_qty }}</td>
              <td class="px-4 py-3 text-right">
                <span
                  class="inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold"
                  :class="
                    row.available_qty === 0
                      ? 'bg-red-50 text-red-700'
                      : row.available_qty <= summary.low_stock_threshold
                        ? 'bg-amber-50 text-amber-800'
                        : 'bg-emerald-50 text-stock'
                  "
                >
                  {{ row.available_qty }}
                </span>
              </td>
              <td class="px-4 py-3 text-right">
                <button
                  type="button"
                  class="cursor-pointer rounded border border-line-strong bg-white px-2.5 py-1 text-xs text-ink hover:bg-page"
                  @click="openProductDetail(row.productid)"
                >
                  分布與異動
                </button>
              </td>
            </tr>
          </tbody>
        </table>
        <TablePagination
          v-model:page="itemsPagination.page.value"
          v-model:page-size="itemsPagination.pageSize.value"
          :total="itemsPagination.total.value"
        />
      </div>

      <p v-else-if="!loading" class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted">
        沒有符合條件的庫存紀錄
      </p>
    </template>

    <!-- Tab 2：庫存異動明細（wh_log） -->
    <template v-else>
      <form
        class="mt-5 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-white p-4"
        @submit.prevent="loadLogs"
      >
        <select
          v-if="scope.is_admin"
          v-model="logFilters.storeid"
          aria-label="篩選異動倉庫"
          class="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
          @change="loadLogs"
        >
          <option value="">全部倉庫</option>
          <option v-for="wh in warehouses" :key="wh.storeid" :value="String(wh.storeid)">
            {{ wh.name }}
          </option>
        </select>

        <select
          v-model="logFilters.type"
          aria-label="篩選異動類型"
          class="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
          @change="loadLogs"
        >
          <option value="">全部異動類型</option>
          <option value="inbound">進貨入庫</option>
          <option value="outbound">訂單出貨</option>
          <option value="adjustment">盤點調整</option>
        </select>

        <select
          v-model="logFilters.source_type"
          aria-label="篩選來源單據"
          class="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
          @change="loadLogs"
        >
          <option value="">全部來源單據</option>
          <option value="purchase">進貨單</option>
          <option value="order">訂單</option>
          <option value="stocktake">盤點單</option>
        </select>

        <button
          type="submit"
          class="h-10 cursor-pointer rounded-md bg-primary px-4 text-sm font-medium text-white hover:opacity-90"
        >
          查詢
        </button>
        <button
          v-if="hasLogFilters"
          type="button"
          class="h-10 cursor-pointer rounded-md border border-line-strong bg-white px-3 text-sm text-body hover:bg-page"
          @click="resetLogFilters"
        >
          清除條件
        </button>
      </form>

      <div
        v-if="logsError"
        role="alert"
        class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted"
      >
        <p>{{ errorMessage(logsError) }}</p>
        <button type="button" class="mt-3 cursor-pointer text-ink underline" @click="loadLogs">重新載入</button>
      </div>

      <div v-else-if="logs.length" class="mt-5 overflow-x-auto rounded-lg border border-line bg-white">
        <table class="w-full min-w-[820px] border-collapse text-left text-sm">
          <thead class="border-b border-line bg-page text-xs font-semibold text-muted">
            <tr>
              <th class="px-4 py-3">異動時間</th>
              <th class="px-4 py-3">倉庫</th>
              <th class="px-4 py-3">商品</th>
              <th class="px-4 py-3">類型</th>
              <th class="px-4 py-3 text-right">異動量</th>
              <th class="px-4 py-3 text-right">異動後現有</th>
              <th class="px-4 py-3">來源單據</th>
              <th class="px-4 py-3">經辦人</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-line">
            <tr v-for="log in logsPagination.paginatedItems.value" :key="log.log_id" class="hover:bg-page/60">
              <td class="px-4 py-3 text-xs text-muted">{{ formatDateTime(log.logged_at) }}</td>
              <td class="px-4 py-3 text-body">{{ log.warehouse_name }}</td>
              <td class="px-4 py-3">
                <p class="font-medium text-ink">{{ log.product_name }}</p>
                <p class="text-xs text-muted">{{ log.model || `#${log.productid}` }}</p>
              </td>
              <td class="px-4 py-3">
                <span
                  class="inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium"
                  :class="logTypeBadgeClass(log.type)"
                >
                  {{ LOG_TYPE_LABELS[log.type] ?? log.type }}
                </span>
              </td>
              <td
                class="px-4 py-3 text-right font-semibold"
                :class="log.quantity > 0 ? 'text-emerald-700' : 'text-red-600'"
              >
                {{ log.quantity > 0 ? `+${log.quantity}` : log.quantity }}
              </td>
              <td class="px-4 py-3 text-right text-ink">{{ log.qty_after }}</td>
              <td class="px-4 py-3 text-body">{{ formatSource(log) }}</td>
              <td class="px-4 py-3 text-body">{{ log.employee_name }}</td>
            </tr>
          </tbody>
        </table>
        <TablePagination
          v-model:page="logsPagination.page.value"
          v-model:page-size="logsPagination.pageSize.value"
          :total="logsPagination.total.value"
        />
      </div>

      <p v-else-if="!logsLoading" class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted">
        沒有符合條件的庫存異動紀錄
      </p>
    </template>

    <!-- 單一商品各倉庫存分布與近期異動 Modal -->
    <div
      v-if="detailOpen"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="商品庫存分布與異動明細"
    >
      <div class="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-lg border border-line bg-white p-6 shadow-xl">
        <div class="flex items-start justify-between gap-4">
          <div>
            <h3 class="text-lg font-bold text-ink">
              {{ detailData?.product?.name || '商品庫存分布' }}
            </h3>
            <p v-if="detailData?.product" class="mt-0.5 text-xs text-muted">
              {{ detailData.product.brand }} · {{ detailData.product.model || `#${detailData.product.productid}` }}
            </p>
          </div>
          <button
            type="button"
            aria-label="關閉視窗"
            title="關閉"
            class="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted transition-colors hover:bg-page hover:text-ink"
            @click="closeDetail"
          >
            <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        </div>

        <p v-if="detailLoading" class="py-10 text-center text-sm text-muted">載入中…</p>
        <p v-else-if="detailError" role="alert" class="py-8 text-center text-sm text-red-600">
          {{ errorMessage(detailError) }}
        </p>

        <template v-else-if="detailData">
          <h4 class="mt-5 text-sm font-semibold text-ink">各倉庫存分布</h4>
          <div class="mt-2 overflow-x-auto rounded-md border border-line">
            <table class="w-full border-collapse text-left text-sm">
              <thead class="border-b border-line bg-page text-xs font-semibold text-muted">
                <tr>
                  <th class="px-3 py-2">倉庫</th>
                  <th class="px-3 py-2">儲位</th>
                  <th class="px-3 py-2 text-right">現有</th>
                  <th class="px-3 py-2 text-right">預扣</th>
                  <th class="px-3 py-2 text-right">可售</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-line">
                <tr v-for="wh in detailData.warehouses" :key="wh.storeid">
                  <td class="px-3 py-2 font-medium text-ink">
                    {{ wh.warehouse_name }}
                    <span v-if="wh.warehouse_status === 'disabled'" class="text-xs text-muted">（已停用）</span>
                  </td>
                  <td class="px-3 py-2 text-muted">{{ wh.bin_code || '—' }}</td>
                  <td class="px-3 py-2 text-right text-body">{{ wh.on_hand_qty }}</td>
                  <td class="px-3 py-2 text-right text-body">{{ wh.reserved_qty }}</td>
                  <td class="px-3 py-2 text-right font-semibold text-ink">{{ wh.available_qty }}</td>
                </tr>
              </tbody>
              <tfoot class="border-t border-line bg-page font-semibold">
                <tr>
                  <td class="px-3 py-2 text-ink" colspan="2">合計</td>
                  <td class="px-3 py-2 text-right text-ink">{{ detailData.totals.on_hand_qty }}</td>
                  <td class="px-3 py-2 text-right text-ink">{{ detailData.totals.reserved_qty }}</td>
                  <td class="px-3 py-2 text-right text-stock">{{ detailData.totals.available_qty }}</td>
                </tr>
              </tfoot>
            </table>
          </div>

          <h4 class="mt-6 text-sm font-semibold text-ink">近期異動明細</h4>
          <div v-if="detailData.recent_logs.length" class="mt-2 overflow-x-auto rounded-md border border-line">
            <table class="w-full border-collapse text-left text-xs">
              <thead class="border-b border-line bg-page font-semibold text-muted">
                <tr>
                  <th class="px-3 py-2">時間</th>
                  <th class="px-3 py-2">倉庫</th>
                  <th class="px-3 py-2">類型</th>
                  <th class="px-3 py-2 text-right">異動量</th>
                  <th class="px-3 py-2 text-right">異動後</th>
                  <th class="px-3 py-2">來源</th>
                  <th class="px-3 py-2">經辦人</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-line">
                <tr v-for="log in detailData.recent_logs" :key="log.log_id">
                  <td class="px-3 py-2 text-muted">{{ formatDateTime(log.logged_at) }}</td>
                  <td class="px-3 py-2 text-body">{{ log.warehouse_name }}</td>
                  <td class="px-3 py-2">
                    <span
                      class="inline-flex rounded-full px-2 py-0.5 font-medium"
                      :class="logTypeBadgeClass(log.type)"
                    >
                      {{ LOG_TYPE_LABELS[log.type] ?? log.type }}
                    </span>
                  </td>
                  <td
                    class="px-3 py-2 text-right font-semibold"
                    :class="log.quantity > 0 ? 'text-emerald-700' : 'text-red-600'"
                  >
                    {{ log.quantity > 0 ? `+${log.quantity}` : log.quantity }}
                  </td>
                  <td class="px-3 py-2 text-right text-ink">{{ log.qty_after }}</td>
                  <td class="px-3 py-2 text-body">{{ formatSource(log) }}</td>
                  <td class="px-3 py-2 text-body">{{ log.employee_name }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-else class="mt-2 rounded-md border border-line py-6 text-center text-xs text-muted">
            尚無庫存異動紀錄
          </p>
        </template>
      </div>
    </div>
  </section>
</template>
