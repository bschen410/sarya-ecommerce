<script setup>
import { onMounted, ref } from 'vue'
import { errorMessage } from '@/api/client'
import { fetchMemberOrders } from '@/api/memberOrders'
import ProductThumb from '@/components/ProductThumb.vue'
import { useAuthStore } from '@/stores/auth'
import {
  formatDateTime,
  ORDER_STATUS_OPTIONS,
  orderStatusMeta,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  SHIP_METHOD_LABELS,
} from '@/utils/orderStatus'
import { money } from '@/utils/price'

const auth = useAuthStore()

const orders = ref([])
const pagination = ref({ page: 1, limit: 20, total: 0, total_pages: 0 })
const selectedStatus = ref('')
const loading = ref(false)
const error = ref(null)

async function load(page = 1) {
  loading.value = true
  error.value = null
  try {
    const res = await fetchMemberOrders({
      status: selectedStatus.value || undefined,
      page,
    })
    orders.value = res.orders ?? []
    pagination.value = res.pagination ?? {
      page,
      limit: 20,
      total: orders.value.length,
      total_pages: orders.value.length ? 1 : 0,
    }
  } catch (e) {
    error.value = e
  } finally {
    loading.value = false
  }
}

function selectStatus(status) {
  if (selectedStatus.value === status) return
  selectedStatus.value = status
  load(1)
}

function itemSummary(order) {
  if (!order.first_item_name) return `共 ${order.item_count} 件商品`
  if (order.item_count <= 1) return order.first_item_name
  return `${order.first_item_name} 等共 ${order.item_count} 件商品`
}

onMounted(() => load(1))
</script>

<template>
  <section class="mx-auto max-w-[1200px] px-4 py-8 text-ink">
    <header class="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
      <div>
        <h1 class="text-2xl font-bold">會員中心</h1>
        <p class="mt-1 text-sm text-muted">{{ auth.user?.name }}，您好。可於此查詢您的訂單與配送進度。</p>
      </div>
      <p v-if="!loading && !error" class="text-sm text-muted">共 {{ pagination.total }} 筆訂單</p>
    </header>

    <!-- 狀態篩選列 -->
    <div class="mt-6 flex flex-wrap items-center gap-2" role="tablist" aria-label="訂單狀態篩選">
      <button
        type="button"
        role="tab"
        :aria-selected="selectedStatus === ''"
        class="h-9 cursor-pointer rounded-full border px-4 text-sm font-medium transition-colors"
        :class="
          selectedStatus === ''
            ? 'border-ink bg-ink text-white'
            : 'border-line-strong bg-white text-body hover:bg-page'
        "
        @click="selectStatus('')"
      >
        全部
      </button>
      <button
        v-for="opt in ORDER_STATUS_OPTIONS"
        :key="opt.value"
        type="button"
        role="tab"
        :aria-selected="selectedStatus === opt.value"
        class="h-9 cursor-pointer rounded-full border px-4 text-sm font-medium transition-colors"
        :class="
          selectedStatus === opt.value
            ? 'border-ink bg-ink text-white'
            : 'border-line-strong bg-white text-body hover:bg-page'
        "
        @click="selectStatus(opt.value)"
      >
        {{ opt.label }}
      </button>
    </div>

    <!-- 載入狀態 -->
    <div v-if="loading && !orders.length" role="status" class="mt-6 rounded-[10px] border border-line bg-white py-16 text-center text-sm text-muted">
      載入訂單中…
    </div>

    <!-- 錯誤狀態 -->
    <div v-else-if="error" role="alert" class="mt-6 rounded-[10px] border border-line bg-white py-14 text-center text-sm text-muted">
      <p>{{ errorMessage(error) }}</p>
      <button type="button" class="mt-3 cursor-pointer text-ink underline" @click="load(pagination.page)">
        重新載入
      </button>
    </div>

    <!-- 訂單列表 -->
    <div v-else-if="orders.length" class="mt-6 space-y-4">
      <article
        v-for="order in orders"
        :key="order.orderid"
        class="rounded-[10px] border border-line bg-white p-5 transition-colors hover:border-line-strong"
      >
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3.5">
          <div class="flex flex-wrap items-center gap-3">
            <span class="font-bold text-ink">訂單 #{{ order.orderid }}</span>
            <span class="text-xs text-muted">{{ formatDateTime(order.order_time) }}</span>
          </div>
          <span
            class="inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium"
            :class="orderStatusMeta(order.status).badgeClass"
          >
            {{ orderStatusMeta(order.status).label }}
          </span>
        </div>

        <div class="mt-4 flex flex-wrap items-center justify-between gap-4">
          <div class="flex min-w-0 flex-1 items-center gap-3.5">
            <ProductThumb
              :product="{
                image: order.first_item_image,
                category: order.first_item_category,
                name: order.first_item_name || `訂單 #${order.orderid}`,
              }"
              class="size-14 shrink-0"
            />
            <div class="min-w-0">
              <p class="truncate font-medium text-ink">{{ itemSummary(order) }}</p>
              <p class="mt-1 text-xs text-muted">
                {{ SHIP_METHOD_LABELS[order.ship_method] ?? order.ship_method }}
                · {{ PAYMENT_METHOD_LABELS[order.payment_method] ?? order.payment_method }}
                <template v-if="order.payment_status">
                  （{{ PAYMENT_STATUS_LABELS[order.payment_status] ?? order.payment_status }}）
                </template>
              </p>
            </div>
          </div>

          <div class="flex items-center gap-5">
            <div class="text-right">
              <p class="text-xs text-muted">實付總額</p>
              <p class="text-lg font-bold text-ink">{{ money(order.total) }}</p>
            </div>
            <RouterLink
              :to="{ name: 'member-order-detail', params: { id: order.orderid } }"
              class="inline-flex h-9 items-center rounded-md border border-line-strong bg-white px-4 text-sm font-medium text-ink hover:bg-page"
            >
              查看明細
            </RouterLink>
          </div>
        </div>
      </article>

      <!-- 分頁控制 -->
      <nav
        v-if="pagination.total_pages > 1"
        aria-label="訂單分頁"
        class="flex items-center justify-center gap-3 pt-4 text-sm"
      >
        <button
          type="button"
          class="h-9 cursor-pointer rounded-md border border-line-strong bg-white px-3 text-body hover:bg-page disabled:cursor-not-allowed disabled:opacity-40"
          :disabled="pagination.page <= 1 || loading"
          @click="load(pagination.page - 1)"
        >
          上一頁
        </button>
        <span class="text-muted">第 {{ pagination.page }} / {{ pagination.total_pages }} 頁</span>
        <button
          type="button"
          class="h-9 cursor-pointer rounded-md border border-line-strong bg-white px-3 text-body hover:bg-page disabled:cursor-not-allowed disabled:opacity-40"
          :disabled="pagination.page >= pagination.total_pages || loading"
          @click="load(pagination.page + 1)"
        >
          下一頁
        </button>
      </nav>
    </div>

    <!-- 空狀態 -->
    <div v-else class="mt-6 rounded-[10px] border border-line bg-white py-16 text-center">
      <p class="text-sm text-muted">
        {{ selectedStatus ? '此狀態目前沒有訂單。' : '您目前還沒有任何訂單。' }}
      </p>
      <RouterLink
        v-if="!selectedStatus"
        :to="{ name: 'products' }"
        class="mt-4 inline-flex h-9 items-center rounded-md bg-ink px-4 text-sm font-medium text-white hover:opacity-90"
      >
        前往逛逛商品
      </RouterLink>
    </div>
  </section>
</template>
