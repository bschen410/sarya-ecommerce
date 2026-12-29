<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import {
  createInboundRecord,
  fetchInboundMeta,
  fetchInboundRecords,
  fetchSerialHistory,
} from '@/api/adminInbound'
import { errorMessage } from '@/api/client'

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

const ORDER_STATUS_LABELS = {
  received: '已收單',
  processing: '處理中',
  shipping: '運送中',
  closed: '已結案',
  cancelled: '已取消',
}

const activeTab = ref('receive') // 'receive' | 'records' | 'serial'

const scope = ref({ is_admin: false, storeid: null })
const warehouses = ref([])
const products = ref([])
const metaLoading = ref(false)
const metaError = ref(null)

// 進貨入庫表單狀態
const form = reactive({
  storeid: '',
  productid: '',
  quantity: 1,
  source_id: '',
  serialText: '',
})
const submitting = ref(false)
const submitError = ref(null)
const submitSuccess = ref(null)

// 最近進貨紀錄狀態
const records = ref([])
const recordsLoading = ref(false)
const recordsError = ref(null)
const recordFilters = reactive({
  storeid: '',
  keyword: '',
})

// 序號查詢狀態
const serialQuery = ref('')
const serialLoading = ref(false)
const serialError = ref(null)
const serialResult = ref(null)

const activeWarehouses = computed(() => warehouses.value.filter((w) => w.status === 'active'))

const assignedWarehouseName = computed(() => {
  if (scope.value.is_admin || !warehouses.value.length) return ''
  return warehouses.value[0]?.name ?? `倉庫 #${scope.value.storeid}`
})

const selectedProduct = computed(() =>
  products.value.find((p) => String(p.productid) === String(form.productid)) ?? null,
)

const requiresSerial = computed(() => Boolean(selectedProduct.value?.sn_required))

const parsedSerials = computed(() =>
  form.serialText
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean),
)

const duplicateSerials = computed(() => {
  const seen = new Set()
  const dups = new Set()
  for (const sn of parsedSerials.value) {
    if (seen.has(sn)) dups.add(sn)
    seen.add(sn)
  }
  return [...dups]
})

const quantityNumber = computed(() => {
  const n = Number(form.quantity)
  return Number.isInteger(n) && n > 0 ? n : 0
})

const serialValidationMessage = computed(() => {
  if (!requiresSerial.value) return ''
  if (duplicateSerials.value.length > 0) {
    return `輸入清單中有重複序號：${duplicateSerials.value.join('、')}`
  }
  if (parsedSerials.value.length !== quantityNumber.value) {
    return `已輸入 ${parsedSerials.value.length} 筆序號，需與進貨數量（${quantityNumber.value}）完全相符`
  }
  return ''
})

const canSubmit = computed(() => {
  if (submitting.value) return false
  if (!form.storeid || !form.productid || quantityNumber.value <= 0) return false
  if (requiresSerial.value) {
    return parsedSerials.value.length === quantityNumber.value && duplicateSerials.value.length === 0
  }
  return true
})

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

async function loadMeta() {
  metaLoading.value = true
  metaError.value = null
  try {
    const res = await fetchInboundMeta()
    scope.value = res.scope
    warehouses.value = res.warehouses
    products.value = res.products

    if (!scope.value.is_admin && scope.value.storeid) {
      form.storeid = String(scope.value.storeid)
    } else if (!form.storeid && activeWarehouses.value.length) {
      form.storeid = String(activeWarehouses.value[0].storeid)
    }
  } catch (e) {
    metaError.value = e
  } finally {
    metaLoading.value = false
  }
}

async function loadRecords() {
  recordsLoading.value = true
  recordsError.value = null
  try {
    const res = await fetchInboundRecords({
      storeid: scope.value.is_admin && recordFilters.storeid ? recordFilters.storeid : undefined,
      keyword: recordFilters.keyword.trim() || undefined,
    })
    records.value = res.records
  } catch (e) {
    recordsError.value = e
  } finally {
    recordsLoading.value = false
  }
}

async function handleSubmitInbound() {
  submitError.value = null
  submitSuccess.value = null

  if (!canSubmit.value) {
    submitError.value = serialValidationMessage.value || '請完整填寫進貨欄位'
    return
  }

  const rawSourceId = String(form.source_id ?? '').trim()
  let parsedSourceId = null
  if (rawSourceId) {
    if (!/^\d+$/.test(rawSourceId) || Number(rawSourceId) < 1) {
      submitError.value = '進貨單號必須為正整數'
      return
    }
    parsedSourceId = Number(rawSourceId)
  }

  submitting.value = true
  try {
    const payload = {
      storeid: Number(form.storeid),
      productid: Number(form.productid),
      quantity: quantityNumber.value,
      source_id: parsedSourceId,
      serial_numbers: requiresSerial.value ? parsedSerials.value : undefined,
    }
    const res = await createInboundRecord(payload)
    submitSuccess.value = `已完成進貨入庫：${res.log.product_name} +${res.log.quantity} 件（現有庫存 ${res.inventory.on_hand_qty} 件）`
    form.quantity = 1
    form.source_id = ''
    form.serialText = ''
    await loadRecords()
  } catch (e) {
    submitError.value = errorMessage(e)
  } finally {
    submitting.value = false
  }
}

async function handleSearchSerial() {
  const sn = serialQuery.value.trim()
  serialError.value = null
  serialResult.value = null
  if (!sn) {
    serialError.value = '請輸入欲查詢的序號'
    return
  }

  serialLoading.value = true
  try {
    serialResult.value = await fetchSerialHistory(sn)
  } catch (e) {
    serialError.value = errorMessage(e)
  } finally {
    serialLoading.value = false
  }
}

function switchTab(tab) {
  activeTab.value = tab
  if (tab === 'records') loadRecords()
}

onMounted(async () => {
  await loadMeta()
  await loadRecords()
})
</script>

<template>
  <section class="p-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h2 class="text-xl font-bold text-ink">進貨入庫與序號登錄</h2>
        <p class="mt-1 text-sm text-muted">
          <template v-if="scope.is_admin">系統管理員模式：可為所有啟用倉庫辦理進貨與查詢全倉序號</template>
          <template v-else-if="assignedWarehouseName">
            所屬倉庫：{{ assignedWarehouseName }}（僅限操作所屬倉庫進貨與序號）
          </template>
          <template v-else>登錄進貨數量、產品序號並追蹤進銷紀錄</template>
        </p>
      </div>

      <div class="inline-flex rounded-md border border-line-strong bg-page p-0.5" role="tablist" aria-label="進貨作業模式">
        <button
          type="button"
          role="tab"
          :aria-selected="activeTab === 'receive'"
          class="cursor-pointer rounded px-4 py-1.5 text-sm font-medium transition-colors"
          :class="activeTab === 'receive' ? 'bg-primary text-white shadow-xs' : 'text-body hover:text-ink'"
          @click="switchTab('receive')"
        >
          進貨登錄
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="activeTab === 'records'"
          class="cursor-pointer rounded px-4 py-1.5 text-sm font-medium transition-colors"
          :class="activeTab === 'records' ? 'bg-primary text-white shadow-xs' : 'text-body hover:text-ink'"
          @click="switchTab('records')"
        >
          進貨紀錄
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="activeTab === 'serial'"
          class="cursor-pointer rounded px-4 py-1.5 text-sm font-medium transition-colors"
          :class="activeTab === 'serial' ? 'bg-primary text-white shadow-xs' : 'text-body hover:text-ink'"
          @click="switchTab('serial')"
        >
          序號查詢
        </button>
      </div>
    </div>

    <div
      v-if="metaError"
      role="alert"
      class="mt-6 rounded-lg border border-line bg-white py-10 text-center text-sm text-muted"
    >
      <p>{{ errorMessage(metaError) }}</p>
      <button type="button" class="mt-3 cursor-pointer text-ink underline" @click="loadMeta">重新載入</button>
    </div>

    <!-- Tab 1：進貨登錄 -->
    <template v-else-if="activeTab === 'receive'">
      <div class="mt-5 grid gap-6 lg:grid-cols-3">
        <form
          class="rounded-lg border border-line bg-white p-5 lg:col-span-2"
          @submit.prevent="handleSubmitInbound"
        >
          <h3 class="text-base font-semibold text-ink">新增進貨入庫單</h3>

          <div class="mt-4 grid gap-4 sm:grid-cols-2">
            <!-- 倉庫 -->
            <div>
              <label class="mb-1 block text-xs font-medium text-muted" for="inbound-warehouse">入庫倉庫</label>
              <select
                v-if="scope.is_admin"
                id="inbound-warehouse"
                v-model="form.storeid"
                aria-label="選擇入庫倉庫"
                class="h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
                required
              >
                <option value="" disabled>請選擇倉庫</option>
                <option v-for="wh in activeWarehouses" :key="wh.storeid" :value="String(wh.storeid)">
                  {{ wh.name }}
                </option>
              </select>
              <div
                v-else
                id="inbound-warehouse"
                class="flex h-10 items-center rounded-md border border-line bg-page px-3 text-sm text-ink"
              >
                {{ assignedWarehouseName || '載入中…' }}
              </div>
            </div>

            <!-- 進貨單號（選填） -->
            <div>
              <label class="mb-1 block text-xs font-medium text-muted" for="inbound-source-id">進貨單號（選填）</label>
              <input
                id="inbound-source-id"
                v-model="form.source_id"
                type="number"
                min="1"
                step="1"
                placeholder="例如：1001"
                class="h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
              />
            </div>

            <!-- 商品 -->
            <div class="sm:col-span-2">
              <label class="mb-1 block text-xs font-medium text-muted" for="inbound-product">進貨商品</label>
              <select
                id="inbound-product"
                v-model="form.productid"
                aria-label="選擇進貨商品"
                class="h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
                required
              >
                <option value="" disabled>請選擇商品</option>
                <option v-for="p in products" :key="p.productid" :value="String(p.productid)">
                  {{ p.name }}（{{ p.brand }} · {{ p.model || `#${p.productid}` }}）{{ p.sn_required ? ' [需序號]' : '' }}
                </option>
              </select>
            </div>

            <!-- 數量 -->
            <div>
              <label class="mb-1 block text-xs font-medium text-muted" for="inbound-quantity">進貨數量</label>
              <input
                id="inbound-quantity"
                v-model.number="form.quantity"
                type="number"
                min="1"
                step="1"
                aria-label="進貨數量"
                class="h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
                required
              />
            </div>

            <div class="flex items-end">
              <p v-if="selectedProduct" class="text-xs text-muted">
                <span
                  v-if="selectedProduct.sn_required"
                  class="rounded bg-amber-50 px-2 py-1 font-medium text-amber-800"
                >
                  此商品需序號追蹤（BR-001 全域唯一）
                </span>
                <span v-else class="rounded bg-page px-2 py-1 text-body">
                  此商品免登錄序號
                </span>
              </p>
            </div>

            <!-- 序號清單 -->
            <div v-if="requiresSerial" class="sm:col-span-2">
              <div class="mb-1 flex items-center justify-between">
                <label class="text-xs font-medium text-muted" for="inbound-serials">
                  產品序號清單（每行一筆或以逗號分隔）
                </label>
                <span
                  class="text-xs font-medium"
                  :class="
                    parsedSerials.length === quantityNumber && duplicateSerials.length === 0
                      ? 'text-emerald-700'
                      : 'text-amber-700'
                  "
                >
                  已輸入 {{ parsedSerials.length }} / {{ quantityNumber }} 筆
                </span>
              </div>
              <textarea
                id="inbound-serials"
                v-model="form.serialText"
                rows="4"
                placeholder="例如：&#10;SN-2026-0001&#10;SN-2026-0002"
                aria-label="產品序號清單"
                class="w-full rounded-md border border-line-strong bg-white px-3 py-2 font-mono text-sm text-ink outline-none focus:border-primary"
              />
              <p v-if="serialValidationMessage" class="mt-1 text-xs text-amber-700">
                {{ serialValidationMessage }}
              </p>
            </div>
          </div>

          <p v-if="submitError" role="alert" class="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
            {{ submitError }}
          </p>
          <p v-if="submitSuccess" role="status" class="mt-4 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
            {{ submitSuccess }}
          </p>

          <div class="mt-5 flex justify-end">
            <button
              type="submit"
              :disabled="!canSubmit || metaLoading"
              class="h-10 cursor-pointer rounded-md bg-primary px-5 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {{ submitting ? '處理中…' : '確認入庫' }}
            </button>
          </div>
        </form>

        <!-- 最近進貨摘要 -->
        <aside class="rounded-lg border border-line bg-white p-5">
          <div class="flex items-center justify-between">
            <h3 class="text-base font-semibold text-ink">最近進貨紀錄</h3>
            <button
              type="button"
              class="cursor-pointer text-xs text-muted underline hover:text-ink"
              @click="switchTab('records')"
            >
              查看全部
            </button>
          </div>
          <p v-if="recordsLoading" class="py-8 text-center text-xs text-muted">載入中…</p>
          <ul v-else-if="records.length" class="mt-3 divide-y divide-line">
            <li v-for="rec in records.slice(0, 6)" :key="rec.log_id" class="py-2.5 text-sm">
              <p class="font-medium text-ink">{{ rec.product_name }}</p>
              <div class="mt-0.5 flex items-center justify-between text-xs text-muted">
                <span>{{ rec.warehouse_name }} · {{ formatDateTime(rec.logged_at) }}</span>
                <span class="font-semibold text-emerald-700">+{{ rec.quantity }}</span>
              </div>
            </li>
          </ul>
          <p v-else class="py-8 text-center text-xs text-muted">尚無進貨紀錄</p>
        </aside>
      </div>
    </template>

    <!-- Tab 2：進貨紀錄 -->
    <template v-else-if="activeTab === 'records'">
      <form
        class="mt-5 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-white p-4"
        @submit.prevent="loadRecords"
      >
        <input
          v-model="recordFilters.keyword"
          type="search"
          placeholder="搜尋商品名稱、品牌、型號"
          aria-label="搜尋進貨紀錄"
          class="h-10 min-w-[220px] flex-1 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
        />
        <select
          v-if="scope.is_admin"
          v-model="recordFilters.storeid"
          aria-label="篩選進貨倉庫"
          class="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
          @change="loadRecords"
        >
          <option value="">全部倉庫</option>
          <option v-for="wh in warehouses" :key="wh.storeid" :value="String(wh.storeid)">
            {{ wh.name }}
          </option>
        </select>
        <button
          type="submit"
          class="h-10 cursor-pointer rounded-md bg-primary px-4 text-sm font-medium text-white hover:opacity-90"
        >
          查詢
        </button>
      </form>

      <div
        v-if="recordsError"
        role="alert"
        class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted"
      >
        <p>{{ errorMessage(recordsError) }}</p>
        <button type="button" class="mt-3 cursor-pointer text-ink underline" @click="loadRecords">重新載入</button>
      </div>

      <div v-else-if="records.length" class="mt-5 overflow-x-auto rounded-lg border border-line bg-white">
        <table class="w-full min-w-[780px] border-collapse text-left text-sm">
          <thead class="border-b border-line bg-page text-xs font-semibold text-muted">
            <tr>
              <th class="px-4 py-3">入庫時間</th>
              <th class="px-4 py-3">倉庫</th>
              <th class="px-4 py-3">商品</th>
              <th class="px-4 py-3 text-right">進貨數量</th>
              <th class="px-4 py-3 text-right">入庫後現有</th>
              <th class="px-4 py-3">進貨單號</th>
              <th class="px-4 py-3">經辦人</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-line">
            <tr v-for="rec in records" :key="rec.log_id" class="hover:bg-page/60">
              <td class="px-4 py-3 text-xs text-muted">{{ formatDateTime(rec.logged_at) }}</td>
              <td class="px-4 py-3 text-body">{{ rec.warehouse_name }}</td>
              <td class="px-4 py-3">
                <p class="font-medium text-ink">{{ rec.product_name }}</p>
                <p class="text-xs text-muted">
                  {{ rec.brand }} · {{ rec.model || `#${rec.productid}` }}
                  <span v-if="rec.sn_required" class="ml-1 rounded bg-page px-1.5 py-0.5 text-[11px] text-body">序號追蹤</span>
                </p>
              </td>
              <td class="px-4 py-3 text-right font-semibold text-emerald-700">+{{ rec.quantity }}</td>
              <td class="px-4 py-3 text-right text-ink">{{ rec.qty_after }}</td>
              <td class="px-4 py-3 text-body">{{ rec.source_id ? `#${rec.source_id}` : '—' }}</td>
              <td class="px-4 py-3 text-body">{{ rec.employee_name }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <p v-else-if="!recordsLoading" class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted">
        沒有符合條件的進貨紀錄
      </p>
    </template>

    <!-- Tab 3：序號查詢 -->
    <template v-else>
      <form
        class="mt-5 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-white p-4"
        @submit.prevent="handleSearchSerial"
      >
        <input
          v-model="serialQuery"
          type="search"
          placeholder="輸入產品序號（例如：SN005-1-0001）"
          aria-label="查詢產品序號"
          class="h-10 min-w-[260px] flex-1 rounded-md border border-line-strong bg-white px-3 font-mono text-sm text-ink outline-none focus:border-primary"
        />
        <button
          type="submit"
          :disabled="serialLoading"
          class="h-10 cursor-pointer rounded-md bg-primary px-5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
        >
          {{ serialLoading ? '查詢中…' : '查詢序號' }}
        </button>
      </form>

      <p v-if="serialError" role="alert" class="mt-5 rounded-lg border border-line bg-white px-4 py-8 text-center text-sm text-red-600">
        {{ serialError }}
      </p>

      <div v-if="serialResult" class="mt-5 space-y-5">
        <!-- 序號基本資料 -->
        <div class="rounded-lg border border-line bg-white p-5">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p class="font-mono text-lg font-bold text-ink">{{ serialResult.serial.sn }}</p>
              <p class="mt-1 text-sm text-body">
                {{ serialResult.serial.product_name }}
                <span class="text-muted">（{{ serialResult.serial.brand }} · {{ serialResult.serial.model || `#${serialResult.serial.productid}` }}）</span>
              </p>
            </div>
            <span
              class="inline-flex rounded-full px-3 py-1 text-xs font-semibold"
              :class="
                serialResult.serial.status === 'in_stock'
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-sky-50 text-sky-700'
              "
            >
              {{ serialResult.serial.status === 'in_stock' ? '在庫' : '已售出' }}
            </span>
          </div>

          <dl class="mt-4 grid gap-3 border-t border-line pt-4 text-sm sm:grid-cols-3">
            <div>
              <dt class="text-xs text-muted">所在倉庫</dt>
              <dd class="mt-0.5 font-medium text-ink">
                {{ serialResult.serial.warehouse_name || '—（已出貨）' }}
              </dd>
            </div>
            <div>
              <dt class="text-xs text-muted">關聯訂單</dt>
              <dd class="mt-0.5 font-medium text-ink">
                <template v-if="serialResult.order">
                  訂單 #{{ serialResult.order.orderid }}（明細 #{{ serialResult.order.line_no }}）
                </template>
                <template v-else>—</template>
              </dd>
            </div>
            <div>
              <dt class="text-xs text-muted">訂單狀態 / 物流</dt>
              <dd class="mt-0.5 text-body">
                <template v-if="serialResult.order">
                  {{ ORDER_STATUS_LABELS[serialResult.order.status] ?? serialResult.order.status }}
                  <span v-if="serialResult.order.ship_warehouse_name" class="text-muted">
                    · {{ serialResult.order.ship_warehouse_name }}出貨
                  </span>
                  <span v-if="serialResult.order.tracking_no" class="block text-xs text-muted">
                    {{ serialResult.order.carrier }} {{ serialResult.order.tracking_no }}
                  </span>
                </template>
                <template v-else>—</template>
              </dd>
            </div>
          </dl>
        </div>

        <!-- 相關進銷與異動紀錄 -->
        <div class="rounded-lg border border-line bg-white p-5">
          <h3 class="text-base font-semibold text-ink">相關進銷與庫存異動紀錄</h3>
          <div v-if="serialResult.logs.length" class="mt-3 overflow-x-auto rounded-md border border-line">
            <table class="w-full min-w-[700px] border-collapse text-left text-xs">
              <thead class="border-b border-line bg-page font-semibold text-muted">
                <tr>
                  <th class="px-3 py-2">時間</th>
                  <th class="px-3 py-2">倉庫</th>
                  <th class="px-3 py-2">類型</th>
                  <th class="px-3 py-2 text-right">異動量</th>
                  <th class="px-3 py-2 text-right">異動後現有</th>
                  <th class="px-3 py-2">來源單據</th>
                  <th class="px-3 py-2">經辦人</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-line">
                <tr v-for="log in serialResult.logs" :key="log.log_id">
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
          <p v-else class="mt-3 py-6 text-center text-xs text-muted">尚無相關異動紀錄</p>
        </div>
      </div>

      <p v-else-if="!serialLoading && !serialError" class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted">
        輸入序號即可查詢商品狀態、所在倉庫、關聯訂單與進銷紀錄
      </p>
    </template>
  </section>
</template>
