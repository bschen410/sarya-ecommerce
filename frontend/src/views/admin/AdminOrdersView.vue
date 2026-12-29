<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { fetchAdminOrders } from '@/api/adminOrders'
import { errorMessage } from '@/api/client'
import TablePagination from '@/components/TablePagination.vue'
import { usePagination } from '@/composables/usePagination'
import { money } from '@/utils/price'
import {
  formatDateTime,
  ORDER_STATUS_OPTIONS,
  orderStatusMeta,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  SHIP_METHOD_LABELS,
} from '@/utils/orderStatus'

const orders = ref([])
const ordersPagination = usePagination(orders)
const loading = ref(false)
const error = ref(null)
const dateError = ref('')

const filters = reactive({
  customer: '',
  status: '',
  from: '',
  to: '',
})

const hasFilters = computed(() =>
  Boolean(filters.customer.trim() || filters.status || filters.from || filters.to),
)

async function load() {
  dateError.value = ''
  if (filters.from && filters.to && filters.from > filters.to) {
    dateError.value = '開始日期不可晚於結束日期'
    return
  }
  loading.value = true
  error.value = null
  try {
    const res = await fetchAdminOrders({
      customer: filters.customer.trim() || undefined,
      status: filters.status || undefined,
      from: filters.from || undefined,
      to: filters.to || undefined,
    })
    orders.value = res.orders
  } catch (e) {
    error.value = e
  } finally {
    loading.value = false
  }
}

function resetFilters() {
  filters.customer = ''
  filters.status = ''
  filters.from = ''
  filters.to = ''
  load()
}

onMounted(load)
</script>

<template>
  <section class="p-6">
    <div>
      <h2 class="text-xl font-bold text-ink">訂單列表</h2>
      <p class="mt-1 text-sm text-muted">
        <template v-if="loading">載入中…</template>
        <template v-else-if="!error">共 {{ orders.length }} 筆訂單</template>
      </p>
    </div>

    <!-- 篩選列 -->
    <form
      class="mt-5 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-white p-4"
      @submit.prevent="load"
    >
      <input
        v-model="filters.customer"
        type="search"
        placeholder="搜尋會員姓名、帳號、Email 或訂單編號"
        aria-label="搜尋會員或訂單編號"
        class="h-10 min-w-[240px] flex-1 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
      />
      <select
        v-model="filters.status"
        aria-label="篩選訂單狀態"
        class="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
        @change="load"
      >
        <option value="">全部狀態</option>
        <option v-for="opt in ORDER_STATUS_OPTIONS" :key="opt.value" :value="opt.value">
          {{ opt.label }}
        </option>
      </select>
      <div class="flex items-center gap-2 text-sm text-muted">
        <input
          v-model="filters.from"
          type="date"
          aria-label="開始日期"
          class="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
        />
        <span>至</span>
        <input
          v-model="filters.to"
          type="date"
          aria-label="結束日期"
          class="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
        />
      </div>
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

    <p v-if="dateError" role="alert" class="mt-3 text-xs text-red-600">{{ dateError }}</p>

    <!-- 錯誤狀態 -->
    <div v-if="error" role="alert" class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted">
      <p>{{ errorMessage(error) }}</p>
      <button type="button" class="mt-3 cursor-pointer text-ink underline" @click="load">重新載入</button>
    </div>

    <!-- 訂單表格 -->
    <div v-else-if="orders.length" class="mt-5 overflow-x-auto rounded-lg border border-line bg-white">
      <table class="w-full min-w-[820px] border-collapse text-left text-sm">
        <thead class="border-b border-line bg-page text-xs font-semibold text-muted">
          <tr>
            <th class="px-4 py-3">訂單編號</th>
            <th class="px-4 py-3">訂購時間</th>
            <th class="px-4 py-3">會員</th>
            <th class="px-4 py-3">配送 / 付款</th>
            <th class="px-4 py-3 text-right">金額</th>
            <th class="px-4 py-3">狀態</th>
            <th class="px-4 py-3 text-right">操作</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-line">
          <tr v-for="o in ordersPagination.paginatedItems.value" :key="o.orderid" class="hover:bg-page/60">
            <td class="px-4 py-3 font-medium text-ink">
              #{{ o.orderid }}
              <p class="text-xs font-normal text-muted">{{ o.item_count }} 件商品</p>
            </td>
            <td class="px-4 py-3 text-body">{{ formatDateTime(o.order_time) }}</td>
            <td class="px-4 py-3">
              <p class="font-medium text-ink">{{ o.customer_name }}</p>
              <p class="text-xs text-muted">{{ o.customer_loginid }}</p>
            </td>
            <td class="px-4 py-3">
              <p class="text-ink">{{ SHIP_METHOD_LABELS[o.ship_method] ?? o.ship_method }}</p>
              <p class="text-xs text-muted">
                {{ PAYMENT_METHOD_LABELS[o.payment_method] ?? o.payment_method }}
                <template v-if="o.payment_status">
                  · {{ PAYMENT_STATUS_LABELS[o.payment_status] ?? o.payment_status }}
                </template>
              </p>
            </td>
            <td class="px-4 py-3 text-right font-semibold text-ink">{{ money(o.total) }}</td>
            <td class="px-4 py-3">
              <span
                class="inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium"
                :class="orderStatusMeta(o.status).badgeClass"
              >
                {{ orderStatusMeta(o.status).label }}
              </span>
            </td>
            <td class="px-4 py-3 text-right">
              <RouterLink
                :to="{ name: 'admin-order-detail', params: { id: o.orderid } }"
                class="inline-flex rounded border border-line-strong bg-white px-3 py-1 text-xs font-medium text-ink hover:bg-page"
              >
                查看明細
              </RouterLink>
            </td>
          </tr>
        </tbody>
      </table>
      <TablePagination
        v-model:page="ordersPagination.page.value"
        v-model:page-size="ordersPagination.pageSize.value"
        :total="ordersPagination.total.value"
      />
    </div>

    <p v-else-if="!loading" class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted">
      目前沒有符合條件的訂單
    </p>
  </section>
</template>
