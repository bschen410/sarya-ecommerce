<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { errorMessage } from '@/api/client'
import { fetchMemberOrder } from '@/api/memberOrders'
import AmountSummary from '@/components/AmountSummary.vue'
import ProductThumb from '@/components/ProductThumb.vue'
import {
  formatDateTime,
  orderStatusMeta,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  SHIP_METHOD_LABELS,
} from '@/utils/orderStatus'
import { money } from '@/utils/price'

const route = useRoute()

const order = ref(null)
const viewState = ref('loading') // loading / ready / not-found / error
const error = ref(null)

const FLOW_STEPS = [
  { status: 'received', label: '訂單已接收' },
  { status: 'processing', label: '處理中' },
  { status: 'shipping', label: '出貨中' },
  { status: 'closed', label: '已結案' },
]

const currentStepIndex = computed(() => {
  if (!order.value) return -1
  return FLOW_STEPS.findIndex((s) => s.status === order.value.status)
})

const logTimeByStatus = computed(() => {
  const map = new Map()
  for (const log of order.value?.logs ?? []) {
    if (!map.has(log.new_status)) map.set(log.new_status, log.changed_at)
  }
  return map
})

const formattedTxnNo = computed(() => {
  const payment = order.value?.payment
  if (!payment?.txn_no) return '—'
  if (payment.method === 'atm') {
    return payment.txn_no.replace(/(\d{4})(?=\d)/g, '$1 ')
  }
  return payment.txn_no
})

const atmDeadline = computed(() => {
  const payment = order.value?.payment
  if (!payment || payment.method !== 'atm' || payment.status !== 'pending' || !payment.created_at) return null
  return formatDateTime(new Date(payment.created_at).getTime() + 24 * 60 * 60 * 1000)
})

async function load() {
  viewState.value = 'loading'
  error.value = null
  try {
    order.value = await fetchMemberOrder(route.params.id)
    viewState.value = 'ready'
  } catch (e) {
    error.value = e
    viewState.value = [400, 404].includes(e.status) ? 'not-found' : 'error'
  }
}

onMounted(load)
watch(() => route.params.id, load)
</script>

<template>
  <section class="mx-auto max-w-[1200px] px-4 py-8 text-ink">
    <div class="mb-5">
      <RouterLink :to="{ name: 'account' }" class="text-sm text-primary hover:underline">
        ← 返回我的訂單
      </RouterLink>
    </div>

    <div v-if="viewState === 'loading'" role="status" class="rounded-[10px] border border-line bg-white py-20 text-center text-sm text-muted">
      載入訂單明細中…
    </div>

    <div v-else-if="viewState === 'not-found'" class="rounded-[10px] border border-line bg-white py-20 text-center">
      <p class="text-lg font-bold">找不到訂單</p>
      <p class="mt-2 text-sm text-muted">此訂單不存在或您沒有檢視權限。</p>
      <RouterLink :to="{ name: 'account' }" class="mt-5 inline-block text-sm text-primary hover:underline">
        回到會員中心
      </RouterLink>
    </div>

    <div v-else-if="viewState === 'error'" role="alert" class="rounded-[10px] border border-line bg-white py-16 text-center text-sm text-muted">
      <p>{{ errorMessage(error) }}</p>
      <button type="button" class="mt-3 cursor-pointer text-ink underline" @click="load">重新載入</button>
    </div>

    <template v-else-if="order">
      <!-- 訂單標頭 -->
      <header class="flex flex-wrap items-center justify-between gap-4 rounded-[10px] border border-line bg-white p-6">
        <div>
          <div class="flex flex-wrap items-center gap-3">
            <h1 class="text-xl font-bold">訂單 #{{ order.orderid }}</h1>
            <span
              class="inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium"
              :class="orderStatusMeta(order.status).badgeClass"
            >
              {{ orderStatusMeta(order.status).label }}
            </span>
          </div>
          <p class="mt-1.5 text-sm text-muted">訂購時間：{{ formatDateTime(order.order_time) }}</p>
        </div>
        <div class="text-right">
          <p class="text-xs text-muted">實付總額</p>
          <p class="text-2xl font-bold">{{ money(order.total) }}</p>
        </div>
      </header>

      <!-- ATM 待付款提醒 -->
      <section
        v-if="atmDeadline"
        class="mt-5 rounded-[10px] border border-primary bg-[#e4eaef] p-5 text-sm"
      >
        <h2 class="font-bold">待付款：請於期限內完成 ATM 轉帳</h2>
        <dl class="mt-3 grid gap-2 sm:grid-cols-3">
          <div>
            <dt class="text-xs text-muted">虛擬帳號</dt>
            <dd class="mt-0.5 font-mono font-bold">{{ formattedTxnNo }}</dd>
          </div>
          <div>
            <dt class="text-xs text-muted">轉帳金額</dt>
            <dd class="mt-0.5 font-bold">{{ money(order.payment.amount) }}</dd>
          </div>
          <div>
            <dt class="text-xs text-muted">付款期限</dt>
            <dd class="mt-0.5">{{ atmDeadline }}</dd>
          </div>
        </dl>
      </section>

      <div class="mt-5 grid items-start gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <!-- 左欄：狀態追蹤、訂購商品、出貨與物流 -->
        <div class="space-y-5">
          <!-- 狀態時間軸 -->
          <section class="rounded-[10px] border border-line bg-white p-6">
            <h2 class="text-base font-bold">訂單狀態追蹤</h2>

            <!-- 進度條（未取消時顯示） -->
            <ol
              v-if="order.status !== 'cancelled'"
              class="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4"
              aria-label="訂單進度"
            >
              <li
                v-for="(step, idx) in FLOW_STEPS"
                :key="step.status"
                class="rounded-lg border p-3 text-center"
                :class="
                  idx <= currentStepIndex
                    ? 'border-ink bg-page text-ink'
                    : 'border-line bg-white text-muted'
                "
              >
                <p class="text-xs font-semibold">{{ idx + 1 }}. {{ step.label }}</p>
                <p class="mt-1 text-[11px] text-muted">
                  {{ logTimeByStatus.get(step.status) ? formatDateTime(logTimeByStatus.get(step.status)) : '—' }}
                </p>
              </li>
            </ol>

            <!-- 狀態異動時間軸（order_log） -->
            <ol v-if="order.logs?.length" class="mt-5 space-y-3.5 border-l-2 border-line pl-4">
              <li v-for="log in order.logs" :key="log.log_id" class="relative text-sm">
                <span
                  aria-hidden="true"
                  class="absolute -left-[21px] top-1.5 size-2.5 rounded-full bg-ink"
                />
                <div class="flex flex-wrap items-center gap-2">
                  <span
                    class="rounded-full px-2 py-0.5 text-xs font-medium"
                    :class="orderStatusMeta(log.new_status).badgeClass"
                  >
                    {{ orderStatusMeta(log.new_status).label }}
                  </span>
                  <span v-if="log.old_status" class="text-xs text-muted">
                    由「{{ orderStatusMeta(log.old_status).label }}」變更
                  </span>
                  <span v-else class="text-xs text-muted">訂單已成立</span>
                  <span class="ml-auto text-xs text-muted">{{ formatDateTime(log.changed_at) }}</span>
                </div>
              </li>
            </ol>
            <p v-else class="mt-4 text-sm text-muted">尚無狀態異動紀錄。</p>
          </section>

          <!-- 訂購商品 -->
          <section class="overflow-hidden rounded-[10px] border border-line bg-white">
            <div class="border-b border-line px-6 py-4">
              <h2 class="text-base font-bold">訂購商品（{{ order.items.length }} 項）</h2>
            </div>
            <div class="overflow-x-auto">
              <table class="w-full border-collapse text-left text-sm">
                <thead class="border-b border-line bg-page text-xs font-semibold text-muted">
                  <tr>
                    <th class="px-6 py-2.5">商品</th>
                    <th class="px-4 py-2.5 text-right">單價</th>
                    <th class="px-4 py-2.5 text-right">數量</th>
                    <th class="px-6 py-2.5 text-right">小計</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-line">
                  <tr v-for="(item, index) in order.items" :key="`${item.productid}-${item.unit_price}-${index}`">
                    <td class="px-6 py-3.5">
                      <div class="flex items-center gap-3">
                        <ProductThumb :product="item" class="size-11 shrink-0" />
                        <div class="min-w-0">
                          <RouterLink
                            :to="{ name: 'product-detail', params: { id: item.productid } }"
                            class="font-medium text-ink hover:text-primary hover:underline"
                          >
                            {{ item.product_name }}
                          </RouterLink>
                          <span
                            v-if="item.unit_price === 0"
                            class="ml-1.5 rounded bg-[#f3e9e6] px-1.5 py-0.5 text-[11px] font-medium text-sale"
                          >
                            贈品
                          </span>
                          <p v-if="item.discount_code" class="mt-0.5 text-xs text-muted">
                            活動：{{ item.discount_code }}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td class="px-4 py-3.5 text-right text-body">
                      {{ item.unit_price ? money(item.unit_price) : '贈品' }}
                    </td>
                    <td class="px-4 py-3.5 text-right text-body">{{ item.quantity }}</td>
                    <td class="px-6 py-3.5 text-right font-medium text-ink">
                      {{ item.unit_price ? money(item.item_subtotal) : 'NT$0' }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <!-- 出貨與物流資訊 -->
          <section class="rounded-[10px] border border-line bg-white p-6">
            <h2 class="text-base font-bold">出貨與物流資訊</h2>
            <ul v-if="order.shipments?.length" class="mt-4 divide-y divide-line text-sm">
              <li v-for="s in order.shipments" :key="s.shipment_id" class="py-3 first:pt-0 last:pb-0">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <span class="font-medium text-ink">{{ s.carrier }}</span>
                  <span class="font-mono text-xs text-ink">物流單號：{{ s.tracking_no }}</span>
                </div>
                <div class="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                  <span v-if="s.store_name">出貨倉：{{ s.store_name }}</span>
                  <span>出貨時間：{{ formatDateTime(s.shipped_at) }}</span>
                  <span v-if="s.delivered_at">送達時間：{{ formatDateTime(s.delivered_at) }}</span>
                </div>
              </li>
            </ul>
            <p v-else class="mt-3 text-sm text-muted">
              {{ order.status === 'cancelled' ? '此訂單已取消，無出貨紀錄。' : '尚未出貨，出貨後將於此顯示物流公司與追蹤單號。' }}
            </p>
          </section>
        </div>

        <!-- 右欄：收件、付款、金額拆解 -->
        <div class="space-y-5">
          <section class="rounded-[10px] border border-line bg-white p-6 text-sm">
            <h2 class="text-base font-bold">收件資訊</h2>
            <dl class="mt-4 space-y-2.5 text-body">
              <div class="flex justify-between gap-4">
                <dt class="text-muted">收件人</dt>
                <dd class="text-right text-ink">{{ order.recipient }}</dd>
              </div>
              <div class="flex justify-between gap-4">
                <dt class="text-muted">聯絡電話</dt>
                <dd class="text-right text-ink">{{ order.recv_phone }}</dd>
              </div>
              <div class="flex justify-between gap-4">
                <dt class="text-muted">配送方式</dt>
                <dd class="text-right text-ink">
                  {{ SHIP_METHOD_LABELS[order.ship_method] ?? order.ship_method }}
                </dd>
              </div>
              <div class="flex justify-between gap-4">
                <dt class="shrink-0 text-muted">收件地址</dt>
                <dd class="text-right text-ink">{{ order.ship_address }}</dd>
              </div>
            </dl>
          </section>

          <section class="rounded-[10px] border border-line bg-white p-6 text-sm">
            <h2 class="text-base font-bold">付款資訊</h2>
            <dl class="mt-4 space-y-2.5 text-body">
              <div class="flex justify-between gap-4">
                <dt class="text-muted">付款方式</dt>
                <dd class="text-ink">
                  {{ PAYMENT_METHOD_LABELS[order.payment_method] ?? order.payment_method }}
                </dd>
              </div>
              <template v-if="order.payment">
                <div class="flex justify-between gap-4">
                  <dt class="text-muted">付款狀態</dt>
                  <dd class="text-ink">
                    {{ PAYMENT_STATUS_LABELS[order.payment.status] ?? order.payment.status }}
                  </dd>
                </div>
                <div class="flex justify-between gap-4">
                  <dt class="text-muted">{{ order.payment.method === 'atm' ? '虛擬帳號' : '交易編號' }}</dt>
                  <dd class="font-mono text-xs text-ink">{{ formattedTxnNo }}</dd>
                </div>
                <div v-if="order.payment.paid_at" class="flex justify-between gap-4">
                  <dt class="text-muted">付款時間</dt>
                  <dd class="text-ink">{{ formatDateTime(order.payment.paid_at) }}</dd>
                </div>
              </template>
            </dl>
          </section>

          <section class="rounded-[10px] border border-line bg-white p-6">
            <h2 class="mb-4 text-base font-bold">金額明細</h2>
            <AmountSummary :amounts="order" />
            <div v-if="order.discounts?.length" class="mt-4 border-t border-line pt-4">
              <p class="text-xs font-semibold text-muted">套用優惠</p>
              <ul class="mt-2 space-y-1 text-xs text-body">
                <li v-for="d in order.discounts" :key="d.code" class="flex items-center justify-between gap-2">
                  <span>{{ d.description || d.code }}</span>
                  <span class="font-mono text-muted">{{ d.code }}</span>
                </li>
              </ul>
            </div>
          </section>
        </div>
      </div>
    </template>
  </section>
</template>
