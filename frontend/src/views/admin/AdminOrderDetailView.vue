<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { fetchAdminOrder, updateAdminOrderStatus } from '@/api/adminOrders'
import { errorMessage } from '@/api/client'
import { money } from '@/utils/price'
import {
  formatDateTime,
  NEXT_ORDER_ACTIONS,
  orderStatusMeta,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  SHIP_METHOD_LABELS,
} from '@/utils/orderStatus'
import ProductThumb from '@/components/ProductThumb.vue'

const route = useRoute()

const order = ref(null)
const loading = ref(false)
const error = ref(null)
const updating = ref(false)
const notice = ref('')
const actionError = ref('')

const actions = computed(() => (order.value ? NEXT_ORDER_ACTIONS[order.value.status] ?? [] : []))

async function load() {
  loading.value = true
  error.value = null
  try {
    order.value = await fetchAdminOrder(route.params.id)
  } catch (e) {
    error.value = e
  } finally {
    loading.value = false
  }
}

async function changeStatus(action) {
  if (action.status === 'cancelled') {
    const ok = window.confirm('確定要取消此訂單嗎？取消後將釋放預扣庫存並退還折抵沙幣。')
    if (!ok) return
  }
  updating.value = true
  notice.value = ''
  actionError.value = ''
  try {
    order.value = await updateAdminOrderStatus(order.value.orderid, action.status)
    notice.value = `訂單狀態已更新為「${orderStatusMeta(action.status).label}」`
  } catch (e) {
    const msg = errorMessage(e)
    actionError.value = e.data?.code ? `${e.data.code}：${msg}` : msg
  } finally {
    updating.value = false
  }
}

onMounted(load)
</script>

<template>
  <section class="p-6">
    <div class="mb-4">
      <RouterLink :to="{ name: 'admin-orders' }" class="text-sm text-primary hover:text-ink">
        ← 返回訂單列表
      </RouterLink>
    </div>

    <div v-if="loading && !order" class="rounded-lg border border-line bg-white py-16 text-center text-sm text-muted">
      載入中…
    </div>

    <div v-else-if="error" role="alert" class="rounded-lg border border-line bg-white py-12 text-center text-sm text-muted">
      <p>{{ errorMessage(error) }}</p>
      <button type="button" class="mt-3 cursor-pointer text-ink underline" @click="load">重新載入</button>
    </div>

    <template v-else-if="order">
      <!-- 訂單標頭與狀態操作 -->
      <div class="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-white p-6">
        <div>
          <div class="flex items-center gap-3">
            <h2 class="text-xl font-bold text-ink">訂單 #{{ order.orderid }}</h2>
            <span
              class="inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium"
              :class="orderStatusMeta(order.status).badgeClass"
            >
              {{ orderStatusMeta(order.status).label }}
            </span>
          </div>
          <p class="mt-1 text-sm text-muted">訂購時間：{{ formatDateTime(order.order_time) }}</p>
        </div>

        <div v-if="actions.length" class="flex flex-wrap items-center gap-2.5">
          <button
            v-for="act in actions"
            :key="act.status"
            type="button"
            class="h-10 cursor-pointer rounded-md px-4 text-sm font-medium transition-opacity disabled:cursor-not-allowed disabled:opacity-50"
            :class="
              act.variant === 'danger'
                ? 'border border-red-200 bg-white text-red-600 hover:bg-red-50'
                : 'bg-ink text-white hover:opacity-90'
            "
            :disabled="updating"
            @click="changeStatus(act)"
          >
            {{ updating ? '處理中…' : act.label }}
          </button>
        </div>
      </div>

      <p v-if="notice" role="status" class="mt-4 rounded-md bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
        {{ notice }}
      </p>
      <p v-if="actionError" role="alert" class="mt-4 rounded-md bg-red-50 px-4 py-2.5 text-sm text-red-700">
        {{ actionError }}
      </p>

      <div class="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-[1.6fr_1fr]">
        <!-- 左欄：商品明細與狀態歷程 -->
        <div class="space-y-5">
          <div class="overflow-hidden rounded-xl border border-line bg-white">
            <div class="border-b border-line px-5 py-3.5">
              <h3 class="text-sm font-bold text-ink">訂購商品（{{ order.items.length }} 項明細）</h3>
            </div>
            <div class="overflow-x-auto">
              <table class="w-full border-collapse text-left text-sm">
                <thead class="border-b border-line bg-page text-xs font-semibold text-muted">
                  <tr>
                    <th class="px-5 py-2.5">商品</th>
                    <th class="px-4 py-2.5">配貨倉庫</th>
                    <th class="px-4 py-2.5 text-right">單價</th>
                    <th class="px-4 py-2.5 text-right">數量</th>
                    <th class="px-5 py-2.5 text-right">小計</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-line">
                  <tr v-for="item in order.items" :key="item.line_no">
                    <td class="px-5 py-3">
                      <div class="flex items-center gap-3">
                        <ProductThumb :product="item" class="h-10 w-10" />
                        <div class="min-w-0">
                          <p class="font-medium text-ink">
                            {{ item.product_name }}
                            <span
                              v-if="item.unit_price === 0"
                              class="ml-1 rounded bg-[#f3e9e6] px-1.5 py-0.5 text-[11px] font-medium text-sale"
                            >
                              贈品
                            </span>
                          </p>
                          <p v-if="item.discount_code" class="text-xs text-muted">活動：{{ item.discount_code }}</p>
                        </div>
                      </div>
                    </td>
                    <td class="px-4 py-3 text-xs text-body">
                      {{ item.ship_store_name || item.reserved_store_name }}
                    </td>
                    <td class="px-4 py-3 text-right text-body">{{ money(item.unit_price) }}</td>
                    <td class="px-4 py-3 text-right text-body">{{ item.quantity }}</td>
                    <td class="px-5 py-3 text-right font-medium text-ink">{{ money(item.item_subtotal) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <!-- 狀態歷程（order_log） -->
          <div class="rounded-xl border border-line bg-white p-5">
            <h3 class="text-sm font-bold text-ink">狀態異動紀錄</h3>
            <ol class="mt-4 space-y-3 border-l-2 border-line pl-4">
              <li v-for="log in order.logs" :key="log.log_id" class="text-sm">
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
                  <span class="ml-auto text-xs text-muted">{{ formatDateTime(log.changed_at) }}</span>
                </div>
                <p class="mt-1 text-xs text-muted">
                  經辦人：{{ log.employee_name || '系統 / 會員' }}
                </p>
              </li>
            </ol>
          </div>
        </div>

        <!-- 右欄：會員／收件、付款與金額明細 -->
        <div class="space-y-5">
          <div class="rounded-xl border border-line bg-white p-5 text-sm">
            <h3 class="font-bold text-ink">會員與收件資訊</h3>
            <dl class="mt-3 space-y-2 text-body">
              <div class="flex justify-between gap-4">
                <dt class="text-muted">會員</dt>
                <dd class="text-right font-medium text-ink">
                  {{ order.customer_name }}（{{ order.customer_loginid }}）
                </dd>
              </div>
              <div class="flex justify-between gap-4">
                <dt class="text-muted">收件人</dt>
                <dd class="text-right text-ink">{{ order.recipient }}</dd>
              </div>
              <div class="flex justify-between gap-4">
                <dt class="text-muted">電話</dt>
                <dd class="text-right text-ink">{{ order.recv_phone }}</dd>
              </div>
              <div class="flex justify-between gap-4">
                <dt class="text-muted">配送方式</dt>
                <dd class="text-right text-ink">
                  {{ SHIP_METHOD_LABELS[order.ship_method] ?? order.ship_method }}
                </dd>
              </div>
              <div class="flex justify-between gap-4">
                <dt class="shrink-0 text-muted">地址</dt>
                <dd class="text-right text-ink">{{ order.ship_address }}</dd>
              </div>
            </dl>
          </div>

          <div class="rounded-xl border border-line bg-white p-5 text-sm">
            <h3 class="font-bold text-ink">付款資訊</h3>
            <dl class="mt-3 space-y-2 text-body">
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
                  <dt class="text-muted">交易編號</dt>
                  <dd class="font-mono text-xs text-ink">{{ order.payment.txn_no }}</dd>
                </div>
              </template>
            </dl>
          </div>

          <div class="rounded-xl border border-line bg-white p-5 text-sm">
            <h3 class="font-bold text-ink">金額明細</h3>
            <dl class="mt-3 space-y-2 text-body">
              <div class="flex justify-between">
                <dt class="text-muted">商品原價小計</dt>
                <dd>{{ money(order.subtotal) }}</dd>
              </div>
              <div v-if="order.discount_amt" class="flex justify-between text-sale">
                <dt>活動折扣</dt>
                <dd>-{{ money(order.discount_amt) }}</dd>
              </div>
              <div v-if="order.coin_used" class="flex justify-between text-sale">
                <dt>沙幣折抵</dt>
                <dd>-{{ money(order.coin_used) }}</dd>
              </div>
              <div class="flex justify-between">
                <dt class="text-muted">運費</dt>
                <dd>{{ order.shipping_fee ? money(order.shipping_fee) : '免運' }}</dd>
              </div>
              <div class="flex justify-between">
                <dt class="text-muted">營業稅（5%）</dt>
                <dd>{{ money(order.tax) }}</dd>
              </div>
              <div class="flex justify-between border-t border-line pt-2.5 text-base font-bold text-ink">
                <dt>實付總額</dt>
                <dd>{{ money(order.total) }}</dd>
              </div>
            </dl>
          </div>
        </div>
      </div>
    </template>
  </section>
</template>
