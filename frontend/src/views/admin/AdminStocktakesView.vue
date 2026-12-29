<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import {
  approveAdminStocktake,
  createAdminStocktake,
  fetchAdminStocktakeDetail,
  fetchAdminStocktakes,
  rejectAdminStocktake,
} from '@/api/adminStocktakes'
import { fetchAdminInventory } from '@/api/adminWms'
import { errorMessage } from '@/api/client'
import { useAuthStore } from '@/stores/auth'

const STATUS_LABELS = {
  pending: '待審核',
  approved: '已核准',
  rejected: '已駁回',
}

const auth = useAuthStore()
const isAdmin = computed(() => auth.hasAnyRole(['admin']))

const scope = ref({ is_admin: false, storeid: null })
const warehouses = ref([])
const stocktakes = ref([])
const loading = ref(false)
const error = ref(null)
const notice = ref('')

const filters = reactive({
  storeid: '',
  status: '',
})

// 建立盤點單 Modal 狀態
const createOpen = ref(false)
const createSubmitting = ref(false)
const createError = ref(null)
const inventoryLoading = ref(false)
const inventoryOptions = ref([])
const selectedProductId = ref('')
const form = reactive({
  storeid: '',
  stocktake_date: '',
  items: [],
})

// 盤點單明細 Modal 狀態
const detailOpen = ref(false)
const detailLoading = ref(false)
const detailError = ref(null)
const detailData = ref(null)
const actionLoading = ref(false)
const actionError = ref(null)

const assignedWarehouseName = computed(() => {
  if (scope.value.is_admin || !warehouses.value.length) return ''
  return warehouses.value[0]?.name ?? `倉庫 #${scope.value.storeid}`
})

const hasFilters = computed(() => Boolean(filters.storeid || filters.status))

const availableProductOptions = computed(() => {
  const chosen = new Set(form.items.map((item) => item.productid))
  return inventoryOptions.value.filter((opt) => !chosen.has(opt.productid))
})

function statusBadgeClass(status) {
  if (status === 'approved') return 'bg-emerald-50 text-emerald-700'
  if (status === 'rejected') return 'bg-red-50 text-red-700'
  return 'bg-amber-50 text-amber-800'
}

function diffText(diff) {
  if (diff === null || diff === undefined) return '—'
  if (diff > 0) return `+${diff}`
  return String(diff)
}

function diffClass(diff) {
  if (diff === null || diff === undefined) return 'text-muted'
  if (diff > 0) return 'text-emerald-700'
  if (diff < 0) return 'text-red-600'
  return 'text-muted'
}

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

function itemDiff(item) {
  if (item.actual_qty === '' || item.actual_qty === null || item.actual_qty === undefined) return null
  const actual = Number(item.actual_qty)
  if (!Number.isFinite(actual)) return null
  return actual - item.book_qty
}

async function loadStocktakes() {
  loading.value = true
  error.value = null
  try {
    const res = await fetchAdminStocktakes({
      storeid: scope.value.is_admin && filters.storeid ? filters.storeid : undefined,
      status: filters.status || undefined,
    })
    scope.value = res.scope
    warehouses.value = res.warehouses
    stocktakes.value = res.stocktakes
  } catch (e) {
    error.value = e
  } finally {
    loading.value = false
  }
}

function resetFilters() {
  filters.storeid = ''
  filters.status = ''
  loadStocktakes()
}

async function loadInventoryForStore(storeid) {
  if (!storeid) {
    inventoryOptions.value = []
    return
  }
  inventoryLoading.value = true
  try {
    const res = await fetchAdminInventory({ storeid })
    inventoryOptions.value = res.items ?? []
  } catch (e) {
    createError.value = errorMessage(e)
    inventoryOptions.value = []
  } finally {
    inventoryLoading.value = false
  }
}

async function openCreateModal() {
  notice.value = ''
  createError.value = null
  selectedProductId.value = ''
  form.stocktake_date = ''
  form.items = []
  form.storeid = scope.value.is_admin
    ? String(warehouses.value[0]?.storeid ?? '')
    : String(scope.value.storeid ?? '')
  createOpen.value = true
  await loadInventoryForStore(form.storeid)
}

function closeCreateModal() {
  if (createSubmitting.value) return
  createOpen.value = false
}

async function onCreateStoreChange() {
  selectedProductId.value = ''
  form.items = []
  createError.value = null
  await loadInventoryForStore(form.storeid)
}

function addSelectedItem() {
  createError.value = null
  const pid = Number(selectedProductId.value)
  if (!pid) return
  const inv = inventoryOptions.value.find((opt) => opt.productid === pid)
  if (!inv) return
  if (form.items.some((item) => item.productid === pid)) return

  form.items.push({
    productid: inv.productid,
    product_name: inv.product_name,
    model: inv.model,
    brand: inv.brand,
    book_qty: inv.on_hand_qty,
    reserved_qty: inv.reserved_qty,
    actual_qty: inv.on_hand_qty,
  })
  selectedProductId.value = ''
}

function removeFormItem(productid) {
  form.items = form.items.filter((item) => item.productid !== productid)
}

async function submitCreate() {
  if (createSubmitting.value) return
  createError.value = null
  if (!form.storeid) {
    createError.value = '請選擇盤點倉庫'
    return
  }
  if (!form.items.length) {
    createError.value = '請至少新增一項盤點商品'
    return
  }

  const itemsPayload = []
  for (const item of form.items) {
    if (item.actual_qty === '' || item.actual_qty === null || item.actual_qty === undefined) {
      createError.value = `請填寫商品「${item.product_name}」的實盤數量`
      return
    }
    const raw = Number(item.actual_qty)
    if (!Number.isInteger(raw) || raw < 0) {
      createError.value = `商品「${item.product_name}」的實盤數量必須為 0 以上的整數`
      return
    }
    itemsPayload.push({ productid: item.productid, actual_qty: raw })
  }

  createSubmitting.value = true
  try {
    const payload = {
      storeid: Number(form.storeid),
      items: itemsPayload,
      ...(form.stocktake_date ? { stocktake_date: form.stocktake_date } : {}),
    }
    const created = await createAdminStocktake(payload)
    createOpen.value = false
    notice.value = `已建立盤點單 #${created.stocktake_id}（狀態：待審核）`
    await loadStocktakes()
  } catch (e) {
    createError.value = errorMessage(e)
  } finally {
    createSubmitting.value = false
  }
}

async function openDetail(stocktakeId) {
  detailOpen.value = true
  detailLoading.value = true
  detailError.value = null
  actionError.value = null
  detailData.value = null
  try {
    detailData.value = await fetchAdminStocktakeDetail(stocktakeId)
  } catch (e) {
    detailError.value = e
  } finally {
    detailLoading.value = false
  }
}

function closeDetail() {
  if (actionLoading.value) return
  detailOpen.value = false
}

async function handleApprove() {
  if (!detailData.value || actionLoading.value) return
  actionLoading.value = true
  actionError.value = null
  try {
    detailData.value = await approveAdminStocktake(detailData.value.stocktake_id)
    notice.value = `盤點單 #${detailData.value.stocktake_id} 已核准並完成庫存調整`
    await loadStocktakes()
  } catch (e) {
    actionError.value = errorMessage(e)
  } finally {
    actionLoading.value = false
  }
}

async function handleReject() {
  if (!detailData.value || actionLoading.value) return
  actionLoading.value = true
  actionError.value = null
  try {
    detailData.value = await rejectAdminStocktake(detailData.value.stocktake_id)
    notice.value = `盤點單 #${detailData.value.stocktake_id} 已駁回（未異動庫存）`
    await loadStocktakes()
  } catch (e) {
    actionError.value = errorMessage(e)
  } finally {
    actionLoading.value = false
  }
}

onMounted(loadStocktakes)
</script>

<template>
  <section class="p-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h2 class="text-xl font-bold text-ink">盤點作業與審核</h2>
        <p class="mt-1 text-sm text-muted">
          <template v-if="scope.is_admin">系統管理員模式：可檢視所有倉庫盤點單並執行核准／駁回</template>
          <template v-else-if="assignedWarehouseName">
            所屬倉庫：{{ assignedWarehouseName }}（僅限建立與檢視所屬倉庫盤點單）
          </template>
          <template v-else>建立商品實盤紀錄並追蹤管理員審核狀態</template>
        </p>
      </div>

      <button
        type="button"
        class="cursor-pointer rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90"
        @click="openCreateModal"
      >
        建立盤點單
      </button>
    </div>

    <p
      v-if="notice"
      role="status"
      class="mt-4 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800"
    >
      {{ notice }}
    </p>

    <!-- 篩選列 -->
    <form
      class="mt-5 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-white p-4"
      @submit.prevent="loadStocktakes"
    >
      <select
        v-if="scope.is_admin"
        v-model="filters.storeid"
        aria-label="篩選倉庫"
        class="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
        @change="loadStocktakes"
      >
        <option value="">全部倉庫</option>
        <option v-for="wh in warehouses" :key="wh.storeid" :value="String(wh.storeid)">
          {{ wh.name }}{{ wh.status === 'disabled' ? '（已停用）' : '' }}
        </option>
      </select>

      <select
        v-model="filters.status"
        aria-label="篩選盤點狀態"
        class="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
        @change="loadStocktakes"
      >
        <option value="">全部狀態</option>
        <option value="pending">待審核</option>
        <option value="approved">已核准</option>
        <option value="rejected">已駁回</option>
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

    <div
      v-if="error"
      role="alert"
      class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted"
    >
      <p>{{ errorMessage(error) }}</p>
      <button type="button" class="mt-3 cursor-pointer text-ink underline" @click="loadStocktakes">重新載入</button>
    </div>

    <div v-else-if="stocktakes.length" class="mt-5 overflow-x-auto rounded-lg border border-line bg-white">
      <table class="w-full min-w-[820px] border-collapse text-left text-sm">
        <thead class="border-b border-line bg-page text-xs font-semibold text-muted">
          <tr>
            <th class="px-4 py-3">盤點單號</th>
            <th class="px-4 py-3">盤點日期</th>
            <th class="px-4 py-3">倉庫</th>
            <th class="px-4 py-3">建立人員</th>
            <th class="px-4 py-3 text-right">品項數（差異項）</th>
            <th class="px-4 py-3 text-right">總差異</th>
            <th class="px-4 py-3">狀態</th>
            <th class="px-4 py-3">審核人員 / 時間</th>
            <th class="px-4 py-3 text-right">操作</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-line">
          <tr v-for="st in stocktakes" :key="st.stocktake_id" class="hover:bg-page/60">
            <td class="px-4 py-3 font-medium text-ink">#{{ st.stocktake_id }}</td>
            <td class="px-4 py-3 text-body">{{ st.stocktake_date }}</td>
            <td class="px-4 py-3 text-ink">{{ st.warehouse_name }}</td>
            <td class="px-4 py-3 text-body">{{ st.employee_name }}</td>
            <td class="px-4 py-3 text-right text-body">
              {{ st.item_count }}
              <span class="text-xs text-muted">（{{ st.diff_item_count }}）</span>
            </td>
            <td class="px-4 py-3 text-right font-semibold" :class="diffClass(st.total_diff)">
              {{ diffText(st.total_diff) }}
            </td>
            <td class="px-4 py-3">
              <span
                class="inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium"
                :class="statusBadgeClass(st.status)"
              >
                {{ STATUS_LABELS[st.status] ?? st.status }}
              </span>
            </td>
            <td class="px-4 py-3 text-xs text-muted">
              <template v-if="st.reviewer_name">
                <p class="text-body">{{ st.reviewer_name }}</p>
                <p>{{ formatDateTime(st.reviewed_at) }}</p>
              </template>
              <template v-else>—</template>
            </td>
            <td class="px-4 py-3 text-right">
              <button
                type="button"
                class="cursor-pointer rounded border border-line-strong bg-white px-2.5 py-1 text-xs text-ink hover:bg-page"
                @click="openDetail(st.stocktake_id)"
              >
                檢視明細
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <p v-else-if="!loading" class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted">
      目前沒有符合條件的盤點單
    </p>

    <!-- 建立盤點單 Modal -->
    <div
      v-if="createOpen"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="建立盤點單"
    >
      <div class="max-h-[88vh] w-full max-w-3xl overflow-y-auto rounded-lg border border-line bg-white p-6 shadow-xl">
        <div class="flex items-start justify-between gap-4">
          <div>
            <h3 class="text-lg font-bold text-ink">建立盤點單</h3>
            <p class="mt-0.5 text-xs text-muted">系統會自動帶入當下帳面數量，提交後狀態為「待審核」</p>
          </div>
          <button
            type="button"
            class="cursor-pointer rounded border border-line-strong px-3 py-1 text-xs text-body hover:bg-page"
            @click="closeCreateModal"
          >
            取消
          </button>
        </div>

        <form class="mt-5 space-y-4" @submit.prevent="submitCreate">
          <div class="grid gap-4 sm:grid-cols-2">
            <div>
              <label class="block text-xs font-medium text-muted">盤點倉庫</label>
              <select
                v-if="scope.is_admin"
                v-model="form.storeid"
                aria-label="選擇盤點倉庫"
                class="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
                @change="onCreateStoreChange"
              >
                <option value="">請選擇倉庫</option>
                <option v-for="wh in warehouses" :key="wh.storeid" :value="String(wh.storeid)">
                  {{ wh.name }}{{ wh.status === 'disabled' ? '（已停用）' : '' }}
                </option>
              </select>
              <p v-else class="mt-1 flex h-10 items-center rounded-md border border-line bg-page px-3 text-sm text-ink">
                {{ assignedWarehouseName || `倉庫 #${form.storeid}` }}
              </p>
            </div>

            <div>
              <label class="block text-xs font-medium text-muted">盤點日期（選填，預設今日）</label>
              <input
                v-model="form.stocktake_date"
                type="date"
                aria-label="盤點日期"
                class="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
              />
            </div>
          </div>

          <div class="flex flex-wrap items-end gap-2">
            <div class="min-w-[240px] flex-1">
              <label class="block text-xs font-medium text-muted">新增盤點商品</label>
              <select
                v-model="selectedProductId"
                aria-label="選擇盤點商品"
                :disabled="inventoryLoading || !form.storeid"
                class="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary disabled:bg-page"
              >
                <option value="">
                  {{ inventoryLoading ? '載入商品庫存中…' : '請選擇商品加入盤點明細' }}
                </option>
                <option v-for="opt in availableProductOptions" :key="opt.productid" :value="String(opt.productid)">
                  {{ opt.product_name }}（{{ opt.model || `#${opt.productid}` }}）— 帳面 {{ opt.on_hand_qty }}
                </option>
              </select>
            </div>
            <button
              type="button"
              class="h-10 cursor-pointer rounded-md border border-line-strong bg-white px-4 text-sm font-medium text-ink hover:bg-page disabled:opacity-50"
              :disabled="!selectedProductId"
              @click="addSelectedItem"
            >
              加入商品
            </button>
          </div>

          <div v-if="form.items.length" class="overflow-x-auto rounded-md border border-line">
            <table class="w-full border-collapse text-left text-sm">
              <thead class="border-b border-line bg-page text-xs font-semibold text-muted">
                <tr>
                  <th class="px-3 py-2">商品</th>
                  <th class="px-3 py-2 text-right">帳面數量</th>
                  <th class="px-3 py-2 text-right">預扣數量</th>
                  <th class="px-3 py-2 text-right">實盤數量</th>
                  <th class="px-3 py-2 text-right">差異</th>
                  <th class="px-3 py-2 text-right">移除</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-line">
                <tr v-for="item in form.items" :key="item.productid">
                  <td class="px-3 py-2">
                    <p class="font-medium text-ink">{{ item.product_name }}</p>
                    <p class="text-xs text-muted">{{ item.brand }} · {{ item.model || `#${item.productid}` }}</p>
                  </td>
                  <td class="px-3 py-2 text-right text-body">{{ item.book_qty }}</td>
                  <td class="px-3 py-2 text-right text-muted">{{ item.reserved_qty }}</td>
                  <td class="px-3 py-2 text-right">
                    <input
                      v-model.number="item.actual_qty"
                      type="number"
                      min="0"
                      step="1"
                      :aria-label="`${item.product_name}實盤數量`"
                      class="h-8 w-24 rounded border border-line-strong px-2 text-right text-sm text-ink outline-none focus:border-primary"
                    />
                  </td>
                  <td class="px-3 py-2 text-right font-semibold" :class="diffClass(itemDiff(item))">
                    {{ diffText(itemDiff(item)) }}
                  </td>
                  <td class="px-3 py-2 text-right">
                    <button
                      type="button"
                      class="cursor-pointer text-xs text-red-600 hover:underline"
                      @click="removeFormItem(item.productid)"
                    >
                      移除
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-else class="rounded-md border border-dashed border-line-strong py-6 text-center text-xs text-muted">
            尚未加入任何盤點商品
          </p>

          <p v-if="createError" role="alert" class="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
            {{ createError }}
          </p>

          <div class="flex justify-end gap-2 pt-2">
            <button
              type="button"
              class="cursor-pointer rounded-md border border-line-strong bg-white px-4 py-2 text-sm text-body hover:bg-page"
              @click="closeCreateModal"
            >
              取消
            </button>
            <button
              type="submit"
              :disabled="createSubmitting"
              class="cursor-pointer rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
            >
              {{ createSubmitting ? '提交中…' : '送出盤點單' }}
            </button>
          </div>
        </form>
      </div>
    </div>

    <!-- 盤點單明細與審核 Modal -->
    <div
      v-if="detailOpen"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="盤點單明細"
    >
      <div class="max-h-[88vh] w-full max-w-3xl overflow-y-auto rounded-lg border border-line bg-white p-6 shadow-xl">
        <div class="flex items-start justify-between gap-4">
          <div>
            <h3 class="text-lg font-bold text-ink">
              盤點單 {{ detailData ? `#${detailData.stocktake_id}` : '明細' }}
            </h3>
            <p v-if="detailData" class="mt-0.5 text-xs text-muted">
              {{ detailData.warehouse_name }} · 盤點日期：{{ detailData.stocktake_date }} · 建立人：{{ detailData.employee_name }}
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
          <div class="mt-4 flex flex-wrap items-center gap-4 rounded-md border border-line bg-page px-4 py-3 text-xs">
            <div>
              <span class="text-muted">狀態：</span>
              <span
                class="inline-flex rounded-full px-2 py-0.5 font-medium"
                :class="statusBadgeClass(detailData.status)"
              >
                {{ STATUS_LABELS[detailData.status] ?? detailData.status }}
              </span>
            </div>
            <div>
              <span class="text-muted">品項數：</span>
              <span class="font-medium text-ink">{{ detailData.item_count }}</span>
            </div>
            <div>
              <span class="text-muted">差異品項：</span>
              <span class="font-medium text-ink">{{ detailData.diff_item_count }}</span>
            </div>
            <div>
              <span class="text-muted">總差異：</span>
              <span class="font-semibold" :class="diffClass(detailData.total_diff)">
                {{ diffText(detailData.total_diff) }}
              </span>
            </div>
            <div v-if="detailData.reviewer_name">
              <span class="text-muted">審核：</span>
              <span class="text-ink">{{ detailData.reviewer_name }}（{{ formatDateTime(detailData.reviewed_at) }}）</span>
            </div>
          </div>

          <div class="mt-4 overflow-x-auto rounded-md border border-line">
            <table class="w-full border-collapse text-left text-sm">
              <thead class="border-b border-line bg-page text-xs font-semibold text-muted">
                <tr>
                  <th class="px-3 py-2">商品</th>
                  <th class="px-3 py-2 text-right">帳面數量</th>
                  <th class="px-3 py-2 text-right">實盤數量</th>
                  <th class="px-3 py-2 text-right">差異</th>
                  <th class="px-3 py-2 text-right">目前現有 / 預扣</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-line">
                <tr v-for="item in detailData.items" :key="item.productid">
                  <td class="px-3 py-2">
                    <p class="font-medium text-ink">{{ item.product_name }}</p>
                    <p class="text-xs text-muted">{{ item.brand }} · {{ item.model || `#${item.productid}` }}</p>
                  </td>
                  <td class="px-3 py-2 text-right text-body">{{ item.book_qty }}</td>
                  <td class="px-3 py-2 text-right text-ink">{{ item.actual_qty }}</td>
                  <td class="px-3 py-2 text-right font-semibold" :class="diffClass(item.diff)">
                    {{ diffText(item.diff) }}
                  </td>
                  <td class="px-3 py-2 text-right text-xs text-muted">
                    {{ item.current_on_hand_qty }} / {{ item.current_reserved_qty }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <p v-if="actionError" role="alert" class="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
            {{ actionError }}
          </p>

          <div
            v-if="isAdmin && detailData.status === 'pending'"
            class="mt-5 flex justify-end gap-3 border-t border-line pt-4"
          >
            <button
              type="button"
              :disabled="actionLoading"
              class="cursor-pointer rounded-md border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
              @click="handleReject"
            >
              駁回盤點
            </button>
            <button
              type="button"
              :disabled="actionLoading"
              class="cursor-pointer rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
              @click="handleApprove"
            >
              {{ actionLoading ? '處理中…' : '核准盤點' }}
            </button>
          </div>
        </template>
      </div>
    </div>
  </section>
</template>
