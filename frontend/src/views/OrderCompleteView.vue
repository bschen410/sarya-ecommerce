<script setup>
// 結帳第 3 步：完成訂單。重新整理時依網址的訂單編號重新查詢，只能看自己的訂單。
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import { fetchOrder } from '@/api/checkout'
import { money } from '@/utils/price'
import AmountSummary from '@/components/AmountSummary.vue'
import CheckoutSteps from '@/components/CheckoutSteps.vue'
import ProductThumb from '@/components/ProductThumb.vue'

const route = useRoute()
const order = ref(null)
const status = ref('loading') // loading / ready / not-found / error

async function load() {
  status.value = 'loading'
  try {
    order.value = await fetchOrder(route.params.id)
    status.value = 'ready'
  } catch (e) {
    status.value = [400, 404].includes(e.status) ? 'not-found' : 'error'
  }
}
load()

const SHIP_METHODS = { home_delivery: '宅配到府', store_pickup: '超商取貨' }
const formatTime = (value) => new Date(value).toLocaleString('zh-TW', { dateStyle: 'medium', timeStyle: 'short', hour12: false })
const info = computed(() => [
  ['訂單編號', order.value.orderid],
  ['下單時間', formatTime(order.value.order_time)],
  ['收件人', `${order.value.recipient} ${order.value.recv_phone}`],
  ['收件地址', order.value.ship_address],
  ['配送方式', SHIP_METHODS[order.value.ship_method]],
  ['付款方式', order.value.payment.method === 'atm' ? 'ATM 轉帳（待付款）' : '信用卡（已付款）'],
])
// 虛擬帳號每 4 碼空一格方便核對
const account = computed(() => order.value.payment.txn_no.replace(/(\d{4})(?=\d)/g, '$1 '))
const deadline = computed(() => formatTime(new Date(order.value.payment.created_at).getTime() + 24 * 60 * 60 * 1000))
</script>

<template>
  <section class="mx-auto max-w-[1200px] px-4 py-8 text-ink">
    <CheckoutSteps :current="3" />

    <p v-if="status === 'loading'" role="status" class="py-24 text-center text-sm text-muted">載入中…</p>
    <div v-else-if="status === 'error'" role="alert" class="py-24 text-center">
      <p class="text-lg font-bold">訂單載入失敗</p>
      <button type="button" class="mt-6 cursor-pointer text-sm underline" @click="load">重新載入</button>
    </div>
    <div v-else-if="status === 'not-found'" class="py-24 text-center">
      <p class="text-lg font-bold">找不到訂單</p>
      <RouterLink :to="{ name: 'products' }" class="mt-6 inline-block text-sm underline">回商品列表</RouterLink>
    </div>

    <template v-else>
      <div class="py-10 text-center">
        <h1 class="text-2xl font-bold">訂單已成立</h1>
        <p class="mt-2 text-sm text-muted">感謝您的購買，我們會盡快為您出貨。</p>
      </div>

      <div class="grid items-start gap-7 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div class="space-y-4">
          <section v-if="order.payment.method === 'atm'" class="rounded-[10px] border border-primary bg-[#e4eaef] p-6">
            <h2 class="font-bold">請於期限內完成轉帳</h2>
            <dl class="mt-4 space-y-3 text-sm">
              <div class="flex"><dt class="w-20 shrink-0 text-muted">虛擬帳號</dt><dd class="font-bold tracking-wide">{{ account }}</dd></div>
              <div class="flex"><dt class="w-20 shrink-0 text-muted">轉帳金額</dt><dd class="font-bold">{{ money(order.payment.amount) }}</dd></div>
              <div class="flex"><dt class="w-20 shrink-0 text-muted">付款期限</dt><dd>{{ deadline }}</dd></div>
            </dl>
            <p class="mt-4 text-xs text-muted">課程專案的模擬付款，請勿實際轉帳。</p>
          </section>
          <section class="rounded-[10px] border border-line bg-white p-6">
            <h2 class="font-bold">訂單資訊</h2>
            <dl class="mt-4 space-y-3 text-sm">
              <div v-for="[label, value] in info" :key="label" class="flex">
                <dt class="w-20 shrink-0 text-muted">{{ label }}</dt><dd>{{ value }}</dd>
              </div>
            </dl>
          </section>
        </div>

        <aside class="rounded-[10px] border border-line bg-white p-6">
          <h2 class="text-[17px] font-bold">訂單明細</h2>
          <ul class="my-4 space-y-3 border-b border-line pb-4 text-[13px]">
            <li v-for="(item, index) in order.items" :key="index" class="flex items-center gap-3">
              <ProductThumb :product="item" class="size-11" />
              <div class="min-w-0 flex-1">
                <p class="line-clamp-2">{{ item.product_name }}</p>
                <p class="text-xs text-muted">× {{ item.quantity }}</p>
              </div>
              <span>{{ item.unit_price ? money(item.item_subtotal) : '贈品' }}</span>
            </li>
          </ul>
          <AmountSummary :amounts="order" />
        </aside>
      </div>
      <RouterLink :to="{ name: 'products' }" class="mt-8 inline-block text-sm text-primary hover:underline">← 繼續購物</RouterLink>
    </template>
  </section>
</template>
