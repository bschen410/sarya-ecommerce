<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { errorMessage } from '@/api/client'
import { cancelMemberOrder, fetchMemberOrder } from '@/api/memberOrders'
import { createReview } from '@/api/reviews'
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

// 評價表單狀態（RVS-F-001、BR-019：僅限已結案訂單）
const activeReviewItem = ref(null)
const reviewForm = reactive({ rating: 5, comment: '' })
const reviewSubmitting = ref(false)
const reviewError = ref('')
const reviewSuccess = ref('')

const canReviewOrder = computed(() => order.value?.status === 'closed')

// 取消訂單狀態（OMS-F-005、WMBS-F-009、BR-010：僅 received / processing 且尚未有部分出貨紀錄可取消）
const canCancelOrder = computed(
  () => ['received', 'processing'].includes(order.value?.status) && !(order.value?.shipments?.length),
)
const showCancelDialog = ref(false)
const cancelling = ref(false)
const cancelError = ref('')
const cancelSuccess = ref('')

function openCancelDialog() {
  cancelError.value = ''
  showCancelDialog.value = true
}

function closeCancelDialog() {
  if (cancelling.value) return
  showCancelDialog.value = false
  cancelError.value = ''
}

async function confirmCancelOrder() {
  if (!order.value || cancelling.value) return
  cancelling.value = true
  cancelError.value = ''
  try {
    const refundedCoins = order.value.coin_used
    order.value = await cancelMemberOrder(order.value.orderid)
    showCancelDialog.value = false
    cancelSuccess.value =
      refundedCoins > 0
        ? `訂單已取消，預扣庫存已釋放，並已退還 ${refundedCoins} 沙幣。`
        : '訂單已取消，預扣庫存已釋放。'
  } catch (e) {
    cancelError.value = errorMessage(e)
  } finally {
    cancelling.value = false
  }
}

// 同一商品若含贈品列，只在第一列顯示評價操作（每筆訂單同一商品僅能評價一次）
function isReviewableRow(item, index) {
  if (!order.value) return false
  return order.value.items.findIndex((it) => it.productid === item.productid) === index
}

function openReviewForm(item) {
  activeReviewItem.value = item
  reviewForm.rating = 5
  reviewForm.comment = ''
  reviewError.value = ''
  reviewSuccess.value = ''
}

function closeReviewForm() {
  activeReviewItem.value = null
  reviewError.value = ''
}

async function submitReview() {
  if (!activeReviewItem.value || !order.value || reviewSubmitting.value) return
  reviewSubmitting.value = true
  reviewError.value = ''
  try {
    const created = await createReview({
      orderid: order.value.orderid,
      productid: activeReviewItem.value.productid,
      rating: reviewForm.rating,
      comment: reviewForm.comment,
    })
    for (const item of order.value.items) {
      if (item.productid === activeReviewItem.value.productid) {
        item.reviewed = true
        item.review = {
          review_id: created.review_id,
          rating: created.rating,
          comment: created.comment,
          created_at: created.created_at,
        }
      }
    }
    reviewSuccess.value = `已完成「${activeReviewItem.value.product_name}」的商品評價！`
    activeReviewItem.value = null
  } catch (e) {
    reviewError.value = errorMessage(e)
  } finally {
    reviewSubmitting.value = false
  }
}

const starsText = (rating) => '★'.repeat(rating) + '☆'.repeat(5 - rating)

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
  if (
    order.value?.status === 'cancelled' ||
    !payment ||
    payment.method !== 'atm' ||
    payment.status !== 'pending' ||
    !payment.created_at
  ) {
    return null
  }
  return formatDateTime(new Date(payment.created_at).getTime() + 24 * 60 * 60 * 1000)
})

async function load() {
  viewState.value = 'loading'
  error.value = null
  activeReviewItem.value = null
  reviewError.value = ''
  reviewSuccess.value = ''
  showCancelDialog.value = false
  cancelError.value = ''
  cancelSuccess.value = ''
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
        <div class="flex flex-wrap items-center gap-4">
          <button
            v-if="canCancelOrder"
            type="button"
            class="h-9 cursor-pointer rounded-md border border-red-300 bg-white px-4 text-sm font-medium text-red-700 hover:bg-red-50"
            @click="openCancelDialog"
          >
            取消訂單
          </button>
          <div class="text-right">
            <p class="text-xs text-muted">實付總額</p>
            <p class="text-2xl font-bold">{{ money(order.total) }}</p>
          </div>
        </div>
      </header>

      <!-- 取消訂單成功提示 -->
      <p
        v-if="cancelSuccess"
        role="status"
        class="mt-5 rounded-[10px] border border-emerald-200 bg-emerald-50 px-5 py-3 text-sm text-emerald-800"
      >
        {{ cancelSuccess }}
      </p>

      <!-- 取消訂單確認對話框 -->
      <div
        v-if="showCancelDialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cancel-order-title"
        class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        @click.self="closeCancelDialog"
      >
        <div class="w-full max-w-md rounded-[10px] border border-line bg-white p-6 shadow-lg">
          <h2 id="cancel-order-title" class="text-lg font-bold text-ink">
            確認取消訂單 #{{ order.orderid }}？
          </h2>
          <p class="mt-2 text-sm text-body">
            取消後訂單無法復原，系統將自動釋放預扣庫存。
          </p>
          <ul class="mt-3 list-disc space-y-1 pl-5 text-xs text-muted">
            <li v-if="order.coin_used > 0">
              已折抵的 {{ order.coin_used }} 沙幣將退還至您的會員帳戶。
            </li>
            <li v-if="order.payment?.status === 'paid'">
              已完成付款的紀錄將更新為已退款。
            </li>
            <li>若您仍需購買，請於取消後重新下單。</li>
          </ul>
          <p v-if="cancelError" role="alert" class="mt-3 rounded bg-red-50 px-3 py-2 text-xs text-red-700">
            {{ cancelError }}
          </p>
          <div class="mt-5 flex justify-end gap-2">
            <button
              type="button"
              class="h-9 cursor-pointer rounded-md border border-line-strong bg-white px-4 text-sm font-medium text-body hover:bg-page disabled:opacity-50"
              :disabled="cancelling"
              @click="closeCancelDialog"
            >
              返回
            </button>
            <button
              type="button"
              class="h-9 cursor-pointer rounded-md bg-red-600 px-4 text-sm font-medium text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
              :disabled="cancelling"
              @click="confirmCancelOrder"
            >
              {{ cancelling ? '取消中…' : '確認取消訂單' }}
            </button>
          </div>
        </div>
      </div>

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
            <div class="flex flex-wrap items-center justify-between gap-2 border-b border-line px-6 py-4">
              <h2 class="text-base font-bold">訂購商品（{{ order.items.length }} 項）</h2>
              <p v-if="canReviewOrder" class="text-xs text-muted">訂單已結案，可針對購買商品撰寫評價</p>
            </div>
            <p
              v-if="reviewSuccess"
              role="status"
              class="border-b border-line bg-emerald-50 px-6 py-3 text-sm text-emerald-800"
            >
              {{ reviewSuccess }}
            </p>
            <div class="overflow-x-auto">
              <table class="w-full border-collapse text-left text-sm">
                <thead class="border-b border-line bg-page text-xs font-semibold text-muted">
                  <tr>
                    <th class="px-6 py-2.5">商品</th>
                    <th class="px-4 py-2.5 text-right">單價</th>
                    <th class="px-4 py-2.5 text-right">數量</th>
                    <th class="px-6 py-2.5 text-right">小計</th>
                    <th v-if="canReviewOrder" class="px-4 py-2.5 text-right">評價</th>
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
                    <td v-if="canReviewOrder" class="px-4 py-3.5 text-right whitespace-nowrap">
                      <template v-if="isReviewableRow(item, index)">
                        <div v-if="item.reviewed && item.review" class="inline-flex flex-col items-end">
                          <span class="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                            已評價
                          </span>
                          <span
                            class="mt-1 text-xs text-amber-600"
                            role="img"
                            :aria-label="`${item.review.rating} 星`"
                          >
                            {{ starsText(item.review.rating) }}
                          </span>
                        </div>
                        <button
                          v-else
                          type="button"
                          class="cursor-pointer rounded border border-primary px-3 py-1 text-xs font-medium text-primary hover:bg-primary hover:text-white"
                          @click="openReviewForm(item)"
                        >
                          撰寫評價
                        </button>
                      </template>
                      <span v-else class="text-xs text-muted">—</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <!-- 撰寫評價表單（RVS-F-001） -->
            <form
              v-if="activeReviewItem"
              class="border-t border-line bg-page/60 p-6"
              @submit.prevent="submitReview"
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h3 class="text-sm font-bold text-ink">
                  撰寫商品評價：{{ activeReviewItem.product_name }}
                </h3>
                <button
                  type="button"
                  class="cursor-pointer text-xs text-muted hover:text-ink"
                  @click="closeReviewForm"
                >
                  取消
                </button>
              </div>

              <div class="mt-4">
                <p class="text-xs font-medium text-muted">評分（1～5 星）</p>
                <div class="mt-1.5 flex items-center gap-1" role="radiogroup" aria-label="商品星等評分">
                  <button
                    v-for="star in 5"
                    :key="star"
                    type="button"
                    role="radio"
                    :aria-checked="reviewForm.rating === star"
                    :aria-label="`${star} 星`"
                    class="cursor-pointer text-2xl leading-none transition-transform hover:scale-110"
                    :class="star <= reviewForm.rating ? 'text-amber-500' : 'text-gray-300'"
                    @click="reviewForm.rating = star"
                  >
                    ★
                  </button>
                  <span class="ml-2 text-sm font-medium text-ink">{{ reviewForm.rating }} 星</span>
                </div>
              </div>

              <div class="mt-4">
                <label for="review-comment" class="block text-xs font-medium text-muted">
                  評論內容（選填）
                </label>
                <textarea
                  id="review-comment"
                  v-model="reviewForm.comment"
                  rows="3"
                  maxlength="2000"
                  placeholder="分享您的商品使用心得…"
                  class="mt-1.5 w-full rounded-md border border-line-strong bg-white p-3 text-sm text-ink outline-none focus:border-primary"
                />
              </div>

              <p v-if="reviewError" role="alert" class="mt-2 text-xs text-red-600">
                {{ reviewError }}
              </p>

              <div class="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  class="h-9 cursor-pointer rounded-md border border-line-strong bg-white px-4 text-xs font-medium text-body hover:bg-page"
                  :disabled="reviewSubmitting"
                  @click="closeReviewForm"
                >
                  取消
                </button>
                <button
                  type="submit"
                  class="h-9 cursor-pointer rounded-md bg-primary px-4 text-xs font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                  :disabled="reviewSubmitting"
                >
                  {{ reviewSubmitting ? '送出中…' : '送出評價' }}
                </button>
              </div>
            </form>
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
