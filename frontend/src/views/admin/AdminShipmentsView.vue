<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { createShipment, fetchPickingLists, fetchShipments } from '@/api/adminShipments'
import { errorMessage } from '@/api/client'

const SHIP_METHOD_LABELS = {
  home_delivery: '宅配',
  store_pickup: '超商取貨',
}

const ORDER_STATUS_LABELS = {
  received: '已收單',
  processing: '處理中',
  shipping: '已出貨',
  closed: '已結案',
  cancelled: '已取消',
}

const CARRIER_SUGGESTIONS = [
  '黑貓宅急便',
  '新竹物流',
  '宅配通',
  '嘉里大榮',
  '7-ELEVEN',
  '全家便利商店',
]

const activeTab = ref('picking') // 'picking' | 'shipments'

const scope = ref({ is_admin: false, storeid: null })
const warehouses = ref([])

// 待揀貨 / 待出貨清單狀態
const pickingLists = ref([])
const pickingLoading = ref(false)
const pickingError = ref(null)
const pickingFilters = reactive({
  storeid: '',
  orderid: '',
})

// 已出貨紀錄狀態
const shipments = ref([])
const shipmentsLoading = ref(false)
const shipmentsError = ref(null)
const shipmentFilters = reactive({
  storeid: '',
  orderid: '',
})

// 操作成功提示
const notice = ref('')

// 出貨表單彈窗狀態
const shipTarget = ref(null)
const shipForm = reactive({
  carrier: '',
  tracking_no: '',
  serialTextByLine: {}, // { [line_no]: string (multiline / comma separated) }
})
const shipSubmitting = ref(false)
const shipError = ref('')

const assignedWarehouseName = computed(() => {
  if (scope.value.is_admin || !warehouses.value.length) return ''
  return warehouses.value[0]?.name ?? `倉庫 #${scope.value.storeid}`
})

const hasPickingFilters = computed(() => Boolean(pickingFilters.storeid || pickingFilters.orderid.trim()))
const hasShipmentFilters = computed(() => Boolean(shipmentFilters.storeid || shipmentFilters.orderid.trim()))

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

function parseSerialList(text) {
  if (!text) return []
  return text
    .split(/[\n,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function selectedSerialsForLine(lineNo) {
  return parseSerialList(shipForm.serialTextByLine[lineNo])
}

function toggleAvailableSerial(lineNo, sn, maxQty) {
  const current = selectedSerialsForLine(lineNo)
  const idx = current.indexOf(sn)
  if (idx >= 0) {
    current.splice(idx, 1)
  } else if (current.length < maxQty) {
    current.push(sn)
  } else {
    return
  }
  shipForm.serialTextByLine[lineNo] = current.join('\n')
}

function isSerialSelected(lineNo, sn) {
  return selectedSerialsForLine(lineNo).includes(sn)
}

async function loadPickingLists() {
  pickingLoading.value = true
  pickingError.value = null
  try {
    const res = await fetchPickingLists({
      storeid: scope.value.is_admin && pickingFilters.storeid ? pickingFilters.storeid : undefined,
      orderid: pickingFilters.orderid.trim() || undefined,
    })
    scope.value = res.scope
    warehouses.value = res.warehouses
    pickingLists.value = res.picking_lists
  } catch (e) {
    pickingError.value = e
  } finally {
    pickingLoading.value = false
  }
}

async function loadShipments() {
  shipmentsLoading.value = true
  shipmentsError.value = null
  try {
    const res = await fetchShipments({
      storeid: scope.value.is_admin && shipmentFilters.storeid ? shipmentFilters.storeid : undefined,
      orderid: shipmentFilters.orderid.trim() || undefined,
    })
    scope.value = res.scope
    warehouses.value = res.warehouses
    shipments.value = res.shipments
  } catch (e) {
    shipmentsError.value = e
  } finally {
    shipmentsLoading.value = false
  }
}

function switchTab(tab) {
  if (activeTab.value === tab) return
  activeTab.value = tab
  if (tab === 'shipments') loadShipments()
  else loadPickingLists()
}

function resetPickingFilters() {
  pickingFilters.storeid = ''
  pickingFilters.orderid = ''
  loadPickingLists()
}

function resetShipmentFilters() {
  shipmentFilters.storeid = ''
  shipmentFilters.orderid = ''
  loadShipments()
}

function openShipModal(list) {
  shipTarget.value = list
  shipForm.carrier = ''
  shipForm.tracking_no = ''
  shipForm.serialTextByLine = {}
  for (const item of list.items) {
    if (item.sn_required) {
      shipForm.serialTextByLine[item.line_no] = ''
    }
  }
  shipError.value = ''
}

function closeShipModal() {
  if (shipSubmitting.value) return
  shipTarget.value = null
  shipError.value = ''
}

async function submitShipment() {
  if (!shipTarget.value || shipSubmitting.value) return
  shipError.value = ''

  const carrier = shipForm.carrier.trim()
  const trackingNo = shipForm.tracking_no.trim()
  if (!carrier) {
    shipError.value = '請填寫物流商'
    return
  }
  if (!trackingNo) {
    shipError.value = '請填寫追蹤單號'
    return
  }

  const serials = []
  for (const item of shipTarget.value.items) {
    if (!item.sn_required) continue
    const sns = selectedSerialsForLine(item.line_no)
    if (sns.length !== item.quantity) {
      shipError.value = `商品「${item.product_name}」需要 ${item.quantity} 組序號，目前提供 ${sns.length} 組`
      return
    }
    serials.push({ line_no: item.line_no, sns })
  }

  shipSubmitting.value = true
  try {
    const res = await createShipment({
      orderid: shipTarget.value.orderid,
      storeid: shipTarget.value.storeid,
      carrier,
      tracking_no: trackingNo,
      serials,
    })
    const shippedOrderId = shipTarget.value.orderid
    const shippedStoreName = shipTarget.value.warehouse_name
    shipTarget.value = null
    if (res.order_status === 'shipping') {
      notice.value = `訂單 #${shippedOrderId}（${shippedStoreName}）已完成出貨，整張訂單狀態已更新為「已出貨」。`
    } else {
      notice.value = `訂單 #${shippedOrderId}（${shippedStoreName}）已部分出貨，尚有 ${res.remaining_unshipped_items} 項明細待其他倉庫出貨（維持處理中）。`
    }
    await loadPickingLists()
  } catch (e) {
    shipError.value = errorMessage(e)
  } finally {
    shipSubmitting.value = false
  }
}

function orderStatusBadgeClass(status) {
  if (status === 'shipping') return 'bg-sky-50 text-sky-700'
  if (status === 'closed') return 'bg-emerald-50 text-emerald-700'
  if (status === 'cancelled') return 'bg-red-50 text-red-700'
  return 'bg-amber-50 text-amber-800'
}

onMounted(loadPickingLists)
</script>

<template>
  <section class="p-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h2 class="text-xl font-bold text-ink">揀貨單與出貨作業</h2>
        <p class="mt-1 text-sm text-muted">
          <template v-if="scope.is_admin">系統管理員模式：可檢視並處理所有倉庫的揀貨單與出貨紀錄</template>
          <template v-else-if="assignedWarehouseName">
            所屬倉庫：{{ assignedWarehouseName }}（僅限檢視與出貨所屬倉庫的明細）
          </template>
          <template v-else>依處理中訂單產生揀貨單、登錄序號與物流資訊完成出貨</template>
        </p>
      </div>

      <div class="inline-flex rounded-md border border-line-strong bg-page p-0.5" role="tablist" aria-label="出貨檢視模式">
        <button
          type="button"
          role="tab"
          :aria-selected="activeTab === 'picking'"
          class="cursor-pointer rounded px-4 py-1.5 text-sm font-medium transition-colors"
          :class="activeTab === 'picking' ? 'bg-primary text-white shadow-xs' : 'text-body hover:text-ink'"
          @click="switchTab('picking')"
        >
          待揀貨 / 待出貨
          <span
            v-if="pickingLists.length"
            class="ml-1.5 rounded-full px-1.5 py-0.5 text-[11px]"
            :class="activeTab === 'picking' ? 'bg-white/20 text-white' : 'bg-line text-ink'"
          >
            {{ pickingLists.length }}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="activeTab === 'shipments'"
          class="cursor-pointer rounded px-4 py-1.5 text-sm font-medium transition-colors"
          :class="activeTab === 'shipments' ? 'bg-primary text-white shadow-xs' : 'text-body hover:text-ink'"
          @click="switchTab('shipments')"
        >
          已出貨紀錄
        </button>
      </div>
    </div>

    <div
      v-if="notice"
      role="status"
      class="mt-4 flex items-center justify-between rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
    >
      <span>{{ notice }}</span>
      <button type="button" class="cursor-pointer text-xs underline" @click="notice = ''">關閉</button>
    </div>

    <!-- Tab 1：待揀貨 / 待出貨 -->
    <template v-if="activeTab === 'picking'">
      <form
        class="mt-5 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-white p-4"
        @submit.prevent="loadPickingLists"
      >
        <input
          v-model="pickingFilters.orderid"
          type="text"
          inputmode="numeric"
          placeholder="依訂單編號篩選"
          aria-label="依訂單編號篩選揀貨單"
          class="h-10 w-48 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
        />
        <select
          v-if="scope.is_admin"
          v-model="pickingFilters.storeid"
          aria-label="篩選揀貨倉庫"
          class="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
          @change="loadPickingLists"
        >
          <option value="">全部倉庫</option>
          <option v-for="wh in warehouses" :key="wh.storeid" :value="String(wh.storeid)">
            {{ wh.name }}{{ wh.status === 'disabled' ? '（已停用）' : '' }}
          </option>
        </select>

        <button
          type="submit"
          class="h-10 cursor-pointer rounded-md bg-primary px-4 text-sm font-medium text-white hover:opacity-90"
        >
          查詢
        </button>
        <button
          v-if="hasPickingFilters"
          type="button"
          class="h-10 cursor-pointer rounded-md border border-line-strong bg-white px-3 text-sm text-body hover:bg-page"
          @click="resetPickingFilters"
        >
          清除條件
        </button>
      </form>

      <div
        v-if="pickingError"
        role="alert"
        class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted"
      >
        <p>{{ errorMessage(pickingError) }}</p>
        <button type="button" class="mt-3 cursor-pointer text-ink underline" @click="loadPickingLists">重新載入</button>
      </div>

      <div v-else-if="pickingLists.length" class="mt-5 space-y-4">
        <article
          v-for="list in pickingLists"
          :key="`${list.orderid}-${list.storeid}`"
          class="overflow-hidden rounded-lg border border-line bg-white"
        >
          <div class="flex flex-wrap items-start justify-between gap-4 border-b border-line bg-page px-4 py-3">
            <div class="space-y-1">
              <div class="flex flex-wrap items-center gap-2">
                <h3 class="text-base font-bold text-ink">訂單 #{{ list.orderid }}</h3>
                <span class="rounded bg-white px-2 py-0.5 text-xs font-medium text-ink border border-line">
                  {{ list.warehouse_name }}
                </span>
                <span class="rounded bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-700">
                  {{ SHIP_METHOD_LABELS[list.ship_method] ?? list.ship_method }}
                </span>
                <span
                  v-if="list.is_split_order"
                  class="rounded bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800"
                >
                  拆倉訂單（尚有 {{ list.remaining_other_warehouse_items }} 項在其他倉庫）
                </span>
              </div>
              <p class="text-xs text-muted">
                下單時間：{{ formatDateTime(list.order_time) }} · 收件人：{{ list.recipient }}（{{ list.recv_phone }}） · 地址：{{ list.ship_address }}
              </p>
            </div>
            <button
              type="button"
              class="cursor-pointer rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90"
              @click="openShipModal(list)"
            >
              進行出貨
            </button>
          </div>

          <div class="overflow-x-auto">
            <table class="w-full min-w-[680px] border-collapse text-left text-sm">
              <thead class="border-b border-line text-xs font-semibold text-muted">
                <tr>
                  <th class="px-4 py-2.5">項次</th>
                  <th class="px-4 py-2.5">儲位</th>
                  <th class="px-4 py-2.5">商品</th>
                  <th class="px-4 py-2.5 text-right">數量</th>
                  <th class="px-4 py-2.5">序號要求</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-line">
                <tr v-for="item in list.items" :key="item.line_no">
                  <td class="px-4 py-2.5 text-muted">#{{ item.line_no }}</td>
                  <td class="px-4 py-2.5 font-mono text-xs text-ink">{{ item.bin_code || item.storage_bin || '未指定' }}</td>
                  <td class="px-4 py-2.5">
                    <p class="font-medium text-ink">{{ item.product_name }}</p>
                    <p class="text-xs text-muted">{{ item.model || `#${item.productid}` }}</p>
                  </td>
                  <td class="px-4 py-2.5 text-right font-semibold text-ink">{{ item.quantity }}</td>
                  <td class="px-4 py-2.5">
                    <template v-if="item.sn_required">
                      <span
                        class="inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium"
                        :class="
                          item.available_serials.length >= item.quantity
                            ? 'bg-amber-50 text-amber-800'
                            : 'bg-red-50 text-red-700'
                        "
                      >
                        需序號 {{ item.quantity }} 組（在庫 {{ item.available_serials.length }} 組）
                      </span>
                    </template>
                    <span v-else class="text-xs text-muted">免序號</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </article>
      </div>

      <p v-else-if="!pickingLoading" class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted">
        目前沒有待揀貨或待出貨的處理中訂單
      </p>
    </template>

    <!-- Tab 2：已出貨紀錄 -->
    <template v-else>
      <form
        class="mt-5 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-white p-4"
        @submit.prevent="loadShipments"
      >
        <input
          v-model="shipmentFilters.orderid"
          type="text"
          inputmode="numeric"
          placeholder="依訂單編號篩選"
          aria-label="依訂單編號篩選出貨紀錄"
          class="h-10 w-48 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
        />
        <select
          v-if="scope.is_admin"
          v-model="shipmentFilters.storeid"
          aria-label="篩選出貨倉庫"
          class="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
          @change="loadShipments"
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
        <button
          v-if="hasShipmentFilters"
          type="button"
          class="h-10 cursor-pointer rounded-md border border-line-strong bg-white px-3 text-sm text-body hover:bg-page"
          @click="resetShipmentFilters"
        >
          清除條件
        </button>
      </form>

      <div
        v-if="shipmentsError"
        role="alert"
        class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted"
      >
        <p>{{ errorMessage(shipmentsError) }}</p>
        <button type="button" class="mt-3 cursor-pointer text-ink underline" @click="loadShipments">重新載入</button>
      </div>

      <div v-else-if="shipments.length" class="mt-5 overflow-x-auto rounded-lg border border-line bg-white">
        <table class="w-full min-w-[860px] border-collapse text-left text-sm">
          <thead class="border-b border-line bg-page text-xs font-semibold text-muted">
            <tr>
              <th class="px-4 py-3">出貨時間</th>
              <th class="px-4 py-3">訂單 / 狀態</th>
              <th class="px-4 py-3">倉庫</th>
              <th class="px-4 py-3">物流資訊</th>
              <th class="px-4 py-3">出貨明細 / 序號</th>
              <th class="px-4 py-3">經辦人</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-line">
            <tr v-for="sh in shipments" :key="sh.shipment_id" class="hover:bg-page/60">
              <td class="px-4 py-3 text-xs text-muted">{{ formatDateTime(sh.shipped_at) }}</td>
              <td class="px-4 py-3">
                <p class="font-semibold text-ink">#{{ sh.orderid }}</p>
                <span
                  class="mt-1 inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium"
                  :class="orderStatusBadgeClass(sh.order_status)"
                >
                  {{ ORDER_STATUS_LABELS[sh.order_status] ?? sh.order_status }}
                </span>
              </td>
              <td class="px-4 py-3 text-body">{{ sh.warehouse_name }}</td>
              <td class="px-4 py-3">
                <p class="font-medium text-ink">{{ sh.carrier }}</p>
                <p class="font-mono text-xs text-muted">{{ sh.tracking_no }}</p>
              </td>
              <td class="px-4 py-3">
                <ul class="space-y-1 text-xs">
                  <li v-for="item in sh.items" :key="item.line_no" class="text-body">
                    <span class="font-medium text-ink">{{ item.product_name }}</span> × {{ item.quantity }}
                    <span v-if="item.serials.length" class="ml-1 font-mono text-muted">
                      （{{ item.serials.join(', ') }}）
                    </span>
                  </li>
                </ul>
              </td>
              <td class="px-4 py-3 text-body">{{ sh.employee_name }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <p v-else-if="!shipmentsLoading" class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted">
        尚無符合條件的出貨紀錄
      </p>
    </template>

    <!-- 出貨表單 Modal -->
    <div
      v-if="shipTarget"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="確認出貨"
    >
      <div class="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-line bg-white p-6 shadow-xl">
        <div class="flex items-start justify-between gap-4">
          <div>
            <h3 class="text-lg font-bold text-ink">
              確認出貨 — 訂單 #{{ shipTarget.orderid }}
            </h3>
            <p class="mt-0.5 text-xs text-muted">
              出貨倉庫：{{ shipTarget.warehouse_name }} · 收件人：{{ shipTarget.recipient }}
            </p>
          </div>
          <button
            type="button"
            aria-label="關閉視窗"
            title="關閉"
            class="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted transition-colors hover:bg-page hover:text-ink disabled:opacity-50"
            :disabled="shipSubmitting"
            @click="closeShipModal"
          >
            <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        </div>

        <p
          v-if="shipTarget.is_split_order"
          class="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
        >
          提醒：此為拆倉訂單，本次出貨後仍有 {{ shipTarget.remaining_other_warehouse_items }} 項明細在其他倉庫，訂單狀態將暫維持「處理中」，直到全部倉庫完成出貨才會轉為「已出貨」。
        </p>

        <form class="mt-5 space-y-4" @submit.prevent="submitShipment">
          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label for="ship-carrier" class="block text-sm font-medium text-ink">物流商</label>
              <input
                id="ship-carrier"
                v-model="shipForm.carrier"
                type="text"
                list="carrier-suggestions"
                maxlength="50"
                placeholder="例如：黑貓宅急便"
                class="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
              />
              <datalist id="carrier-suggestions">
                <option v-for="c in CARRIER_SUGGESTIONS" :key="c" :value="c" />
              </datalist>
            </div>
            <div>
              <label for="ship-tracking" class="block text-sm font-medium text-ink">追蹤單號</label>
              <input
                id="ship-tracking"
                v-model="shipForm.tracking_no"
                type="text"
                maxlength="50"
                placeholder="例如：TCAT-20261229-001"
                class="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
              />
            </div>
          </div>

          <div class="space-y-3 border-t border-line pt-4">
            <h4 class="text-sm font-semibold text-ink">出貨明細與序號登錄</h4>

            <div
              v-for="item in shipTarget.items"
              :key="item.line_no"
              class="rounded-md border border-line bg-page/50 p-3"
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p class="text-sm font-medium text-ink">
                    #{{ item.line_no }} {{ item.product_name }}
                  </p>
                  <p class="text-xs text-muted">
                    儲位：{{ item.bin_code || item.storage_bin || '未指定' }} · 出貨數量：{{ item.quantity }}
                  </p>
                </div>
                <span
                  v-if="item.sn_required"
                  class="rounded-full px-2.5 py-0.5 text-xs font-medium"
                  :class="
                    selectedSerialsForLine(item.line_no).length === item.quantity
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-amber-50 text-amber-800'
                  "
                >
                  已填 {{ selectedSerialsForLine(item.line_no).length }} / {{ item.quantity }} 組序號
                </span>
                <span v-else class="text-xs text-muted">免序號</span>
              </div>

              <div v-if="item.sn_required" class="mt-3 space-y-2">
                <div v-if="item.available_serials.length">
                  <p class="text-xs text-muted">點選在庫可用序號（最多 {{ item.quantity }} 組）：</p>
                  <div class="mt-1.5 flex flex-wrap gap-1.5">
                    <button
                      v-for="sn in item.available_serials"
                      :key="sn"
                      type="button"
                      class="cursor-pointer rounded border px-2 py-0.5 font-mono text-xs transition-colors"
                      :class="
                        isSerialSelected(item.line_no, sn)
                          ? 'border-primary bg-primary text-white'
                          : 'border-line-strong bg-white text-ink hover:bg-page'
                      "
                      @click="toggleAvailableSerial(item.line_no, sn, item.quantity)"
                    >
                      {{ sn }}
                    </button>
                  </div>
                </div>
                <p v-else class="text-xs text-red-600">此倉庫目前無可用的在庫序號。</p>

                <div>
                  <label :for="`sn-input-${item.line_no}`" class="block text-xs text-muted">
                    或手動輸入／掃描序號（以換行或逗號分隔）
                  </label>
                  <textarea
                    :id="`sn-input-${item.line_no}`"
                    v-model="shipForm.serialTextByLine[item.line_no]"
                    rows="2"
                    class="mt-1 w-full rounded-md border border-line-strong bg-white px-3 py-2 font-mono text-xs text-ink outline-none focus:border-primary"
                    :placeholder="`請輸入 ${item.quantity} 組序號`"
                  />
                </div>
              </div>
            </div>
          </div>

          <p
            v-if="shipError"
            role="alert"
            class="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
          >
            {{ shipError }}
          </p>

          <div class="flex justify-end gap-3 border-t border-line pt-4">
            <button
              type="button"
              class="cursor-pointer rounded-md border border-line-strong bg-white px-4 py-2 text-sm text-body hover:bg-page"
              :disabled="shipSubmitting"
              @click="closeShipModal"
            >
              取消
            </button>
            <button
              type="submit"
              class="cursor-pointer rounded-md bg-primary px-5 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
              :disabled="shipSubmitting"
            >
              {{ shipSubmitting ? '處理中…' : '確認出貨' }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </section>
</template>
