<script setup>
import { computed, ref } from 'vue'
import { demoOrders } from '@/mocks/orders'

const cancellableStatuses = ['已接單', '處理中']
const filters = [
  { label: '全部', statuses: null },
  { label: '進行中', statuses: [...cancellableStatuses, '出貨中'] },
  { label: '已結案', statuses: ['已結案'] },
  { label: '已取消', statuses: ['已取消'] },
]
const selectedFilter = ref('全部')
const filteredOrders = computed(() => {
  const statuses = filters.find((filter) => filter.label === selectedFilter.value).statuses
  return statuses ? demoOrders.filter((order) => statuses.includes(order.status)) : demoOrders
})
const expandedOrderId = ref(demoOrders[0].id)
const money = (amount) => `NT$${amount.toLocaleString('zh-TW', {
  minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  maximumFractionDigits: 2,
})}`

function toggleOrder(id) {
  expandedOrderId.value = expandedOrderId.value === id ? null : id
}
</script>

<template>
  <div>
    <div class="flex flex-wrap items-center justify-between gap-4">
      <h2 class="text-xl font-bold">訂單查詢</h2>
      <div role="group" aria-label="篩選訂單狀態" class="flex flex-wrap gap-2">
        <button
          v-for="filter in filters"
          :key="filter.label"
          type="button"
          class="cursor-pointer rounded-full border px-4 py-1.5 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          :class="selectedFilter === filter.label ? 'border-ink bg-ink text-white' : 'border-line-strong bg-white text-body hover:bg-media'"
          :aria-pressed="selectedFilter === filter.label"
          @click="selectedFilter = filter.label"
        >
          {{ filter.label }}
        </button>
      </div>
    </div>
    <p class="mt-2 text-xs text-muted">以下為示範訂單，尚未串接實際資料。</p>
    <p v-if="filteredOrders.length === 0" class="mt-4 rounded-lg border border-line bg-white p-5 text-sm text-muted">
      沒有符合條件的示範訂單。
    </p>
    <ul v-else class="mt-4 space-y-3">
      <li v-for="order in filteredOrders" :key="order.id" class="overflow-hidden rounded-lg border border-line bg-white">
        <button
          type="button"
          class="group grid w-full cursor-pointer grid-cols-2 items-center gap-4 p-5 text-left transition-colors hover:bg-page focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary sm:grid-cols-[1.2fr_1.2fr_1fr_auto]"
          :aria-expanded="expandedOrderId === order.id"
          :aria-controls="`order-details-${order.id}`"
          @click="toggleOrder(order.id)"
        >
          <span>
            <span class="block text-xs text-muted">訂單編號</span>
            <span class="mt-1 block text-sm">{{ order.id }}</span>
          </span>
          <span>
            <span class="block text-xs text-muted">下單時間</span>
            <span class="mt-1 block text-sm">{{ order.date }}</span>
          </span>
          <span>
            <span class="block text-xs text-muted">應付總額</span>
            <span class="mt-1 block text-sm">{{ money(order.total) }}</span>
          </span>
          <span class="flex items-center justify-between gap-4 text-xs sm:justify-end">
            <span
              class="rounded px-2 py-1"
              :class="order.status === '已結案' ? 'bg-[#e6f0e9] text-stock' : 'bg-media text-primary'"
            >{{ order.status }}</span>
            <span class="inline-flex items-center gap-1 rounded-md px-3 py-2 font-medium text-ink transition-colors group-hover:bg-ink group-hover:text-white">
              {{ expandedOrderId === order.id ? '收合' : '展開' }}
              <svg
                class="h-3.5 w-3.5 transition-transform"
                :class="{ 'rotate-180': expandedOrderId === order.id }"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </span>
          </span>
        </button>

        <div :id="`order-details-${order.id}`" v-show="expandedOrderId === order.id" class="border-t border-line p-5">
          <ol class="flex overflow-x-auto pb-2">
            <li v-for="(stage, index) in order.stages" :key="stage.name" class="relative min-w-[90px] flex-1 text-xs">
              <span v-if="index < order.stages.length - 1" class="absolute top-[4px] right-[-5px] left-[5px] h-px bg-primary" aria-hidden="true" />
              <span :class="stage.completed ? 'bg-primary' : 'border border-line-strong bg-white'" class="relative mb-2 block h-2.5 w-2.5 rounded-full" aria-hidden="true" />
              <span class="block" :class="stage.completed ? 'font-bold' : 'text-muted'">{{ stage.name }}</span>
              <span class="sr-only">{{ stage.completed ? '已完成' : '尚未完成' }}</span>
              <span class="mt-1 block text-muted">{{ stage.date }}</span>
            </li>
          </ol>

          <ul class="mt-4 divide-y divide-line">
            <li v-for="item in order.items" :key="item.name" class="flex items-center gap-3 py-3 text-sm">
              <span class="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-media text-xs text-muted" aria-hidden="true">商品</span>
              <span class="min-w-0 flex-1">{{ item.name }}</span>
              <span class="shrink-0 text-xs text-muted">× {{ item.quantity }}</span>
              <span class="shrink-0">{{ money(item.price) }}</span>
            </li>
          </ul>

          <div class="mt-3 flex flex-wrap justify-between gap-4 border-t border-line pt-4 text-xs text-muted">
            <div class="space-y-1">
              <p>配送：{{ order.delivery }}</p>
              <p>付款：{{ order.payment }}</p>
            </div>
            <dl class="ml-auto w-[200px] max-w-full space-y-1.5 text-left tabular-nums">
              <div class="grid grid-cols-[3rem_minmax(0,1fr)] gap-x-4"><dt>小計 </dt><dd>{{ money(order.subtotal) }}</dd></div>
              <div v-if="order.discount > 0" class="grid grid-cols-[3rem_minmax(0,1fr)] gap-x-4"><dt>折扣 </dt><dd class="text-[#356b47]">{{ money(-order.discount) }}</dd></div>
              <div class="grid grid-cols-[3rem_minmax(0,1fr)] gap-x-4"><dt>沙幣 </dt><dd :class="{ 'text-[#356b47]': order.coinUsed > 0 }">{{ money(order.coinUsed ? -order.coinUsed : 0) }}</dd></div>
              <div class="grid grid-cols-[3rem_minmax(0,1fr)] gap-x-4"><dt>運費 </dt><dd>{{ money(order.shippingFee) }}</dd></div>
              <div class="grid grid-cols-[3rem_minmax(0,1fr)] gap-x-4"><dt>稅額 </dt><dd>{{ money(order.tax) }}</dd></div>
              <div class="grid grid-cols-[3rem_minmax(0,1fr)] gap-x-4 pt-1 text-sm font-bold text-ink"><dt>總額 </dt><dd>{{ money(order.total) }}</dd></div>
            </dl>
          </div>
          <div class="mt-5 flex items-center justify-end gap-3">
            <button type="button" disabled class="cursor-not-allowed rounded-md border border-line-strong px-3 py-1.5 text-xs font-medium text-ink">
              {{ cancellableStatuses.includes(order.status) ? '取消訂單' : '再買一次' }}
            </button>
          </div>
        </div>
      </li>
    </ul>
  </div>
</template>
