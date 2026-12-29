<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import {
  createAdminDiscount,
  deleteAdminDiscount,
  fetchAdminDiscounts,
  updateAdminDiscount,
} from '@/api/adminDiscounts'
import { fetchAdminProducts } from '@/api/adminProducts'
import { errorMessage } from '@/api/client'
import { money } from '@/utils/price'
import AdminDiscountModal from '@/components/AdminDiscountModal.vue'

const discounts = ref([])
const allProducts = ref([])
const loading = ref(false)
const error = ref(null)
const notice = ref('')
const actionError = ref('')
const busyCode = ref(null)

const filters = reactive({
  keyword: '',
  type: '',
  state: '',
})

const modalOpen = ref(false)
const editingDiscount = ref(null)
const saving = ref(false)
const modalError = ref('')

const TYPE_META = {
  shipping: { label: '免運門檻', badgeClass: 'bg-sky-50 text-sky-700' },
  seasonal: { label: '季節折扣', badgeClass: 'bg-purple-50 text-purple-700' },
  special: { label: '特價活動', badgeClass: 'bg-[#f3e9e6] text-sale' },
}

const STATE_META = {
  active: { label: '進行中', badgeClass: 'bg-emerald-50 text-stock' },
  upcoming: { label: '尚未開始', badgeClass: 'bg-amber-50 text-amber-700' },
  expired: { label: '已結束', badgeClass: 'bg-gray-100 text-muted' },
}

const hasFilters = computed(() => Boolean(filters.keyword.trim() || filters.type || filters.state))

function formatRate(rate) {
  const pct = Math.round(rate * 100)
  return `${pct % 10 === 0 ? pct / 10 : pct} 折`
}

function summarizeRule(d) {
  if (d.type === 'shipping') return `滿 ${money(d.threshold)} 免運`
  if (d.type === 'seasonal') {
    const rateText = formatRate(d.rate)
    return d.threshold ? `滿 ${money(d.threshold)} 整筆 ${rateText}` : `整筆 ${rateText}`
  }
  const offer = d.method === 'bogo' ? '買一送一' : `特價 ${formatRate(d.rate)}`
  return `${offer}（${d.products?.length ?? 0} 項商品）`
}

async function load() {
  loading.value = true
  error.value = null
  try {
    const [discRes, prodRes] = await Promise.all([
      fetchAdminDiscounts({
        keyword: filters.keyword.trim() || undefined,
        type: filters.type || undefined,
        state: filters.state || undefined,
      }),
      allProducts.value.length ? Promise.resolve(null) : fetchAdminProducts(),
    ])
    discounts.value = discRes.discounts
    if (prodRes) allProducts.value = prodRes.products
  } catch (e) {
    error.value = e
  } finally {
    loading.value = false
  }
}

function resetFilters() {
  filters.keyword = ''
  filters.type = ''
  filters.state = ''
  load()
}

function openCreate() {
  editingDiscount.value = null
  modalError.value = ''
  modalOpen.value = true
}

function openEdit(discount) {
  editingDiscount.value = discount
  modalError.value = ''
  modalOpen.value = true
}

function closeModal() {
  if (saving.value) return
  modalOpen.value = false
}

async function handleSave(payload) {
  saving.value = true
  modalError.value = ''
  notice.value = ''
  actionError.value = ''
  try {
    if (editingDiscount.value) {
      await updateAdminDiscount(editingDiscount.value.code, payload)
      notice.value = `已更新活動「${editingDiscount.value.code}」`
    } else {
      const created = await createAdminDiscount(payload)
      notice.value = `已建立活動，折扣碼：${created.code}`
    }
    modalOpen.value = false
    await load()
  } catch (e) {
    const msg = errorMessage(e)
    modalError.value = e.data?.code ? `${e.data.code}：${msg}` : msg
  } finally {
    saving.value = false
  }
}

async function handleDelete(discount) {
  if (!window.confirm(`確定要刪除活動「${discount.code}」嗎？`)) return
  busyCode.value = discount.code
  notice.value = ''
  actionError.value = ''
  try {
    const res = await deleteAdminDiscount(discount.code)
    notice.value = res.message || '折扣活動已刪除'
    await load()
  } catch (e) {
    actionError.value = errorMessage(e)
  } finally {
    busyCode.value = null
  }
}

onMounted(load)
</script>

<template>
  <section class="p-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h2 class="text-xl font-bold text-ink">優惠活動列表</h2>
        <p class="mt-1 text-sm text-muted">
          <template v-if="loading">載入中…</template>
          <template v-else-if="!error">共 {{ discounts.length }} 個活動</template>
        </p>
      </div>
      <button
        type="button"
        class="h-10 cursor-pointer rounded-md bg-ink px-4 text-sm font-medium text-white hover:opacity-90"
        @click="openCreate"
      >
        + 新增活動
      </button>
    </div>

    <!-- 搜尋與篩選列 -->
    <form
      class="mt-5 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-white p-4"
      @submit.prevent="load"
    >
      <input
        v-model="filters.keyword"
        type="search"
        placeholder="搜尋折扣碼或活動說明"
        aria-label="搜尋折扣活動"
        class="h-10 min-w-[220px] flex-1 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
      />
      <select
        v-model="filters.type"
        aria-label="篩選活動類型"
        class="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
        @change="load"
      >
        <option value="">全部類型</option>
        <option value="special">特價活動</option>
        <option value="seasonal">季節折扣</option>
        <option value="shipping">免運門檻</option>
      </select>
      <select
        v-model="filters.state"
        aria-label="篩選活動狀態"
        class="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
        @change="load"
      >
        <option value="">全部狀態</option>
        <option value="active">進行中</option>
        <option value="upcoming">尚未開始</option>
        <option value="expired">已結束</option>
      </select>
      <button
        type="submit"
        class="h-10 cursor-pointer rounded-md bg-primary px-4 text-sm font-medium text-white hover:opacity-90"
      >
        搜尋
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

    <p v-if="notice" role="status" class="mt-4 rounded-md bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
      {{ notice }}
    </p>
    <p v-if="actionError" role="alert" class="mt-4 rounded-md bg-red-50 px-4 py-2.5 text-sm text-red-700">
      {{ actionError }}
    </p>

    <div v-if="error" role="alert" class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted">
      <p>{{ errorMessage(error) }}</p>
      <button type="button" class="mt-3 cursor-pointer text-ink underline" @click="load">重新載入</button>
    </div>

    <div v-else-if="discounts.length" class="mt-5 overflow-x-auto rounded-lg border border-line bg-white">
      <table class="w-full min-w-[780px] border-collapse text-left text-sm">
        <thead class="border-b border-line bg-page text-xs font-semibold text-muted">
          <tr>
            <th class="px-4 py-3">折扣碼</th>
            <th class="px-4 py-3">類型</th>
            <th class="px-4 py-3">活動說明 / 優惠內容</th>
            <th class="px-4 py-3">活動期間</th>
            <th class="px-4 py-3">狀態</th>
            <th class="px-4 py-3 text-right">操作</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-line">
          <tr v-for="d in discounts" :key="d.code" class="hover:bg-page/60">
            <td class="px-4 py-3 font-mono font-semibold text-ink">{{ d.code }}</td>
            <td class="px-4 py-3">
              <span
                class="inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium"
                :class="TYPE_META[d.type]?.badgeClass"
              >
                {{ TYPE_META[d.type]?.label ?? d.type }}
              </span>
            </td>
            <td class="px-4 py-3">
              <p class="font-medium text-ink">{{ d.description }}</p>
              <p class="mt-0.5 text-xs text-muted">{{ summarizeRule(d) }}</p>
            </td>
            <td class="px-4 py-3 text-xs text-body">
              {{ d.start_date }} ~ {{ d.end_date }}
            </td>
            <td class="px-4 py-3">
              <span
                class="inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium"
                :class="STATE_META[d.state]?.badgeClass"
              >
                {{ STATE_META[d.state]?.label ?? d.state }}
              </span>
            </td>
            <td class="px-4 py-3 text-right">
              <div class="inline-flex items-center gap-2">
                <button
                  type="button"
                  class="cursor-pointer rounded border border-line-strong bg-white px-2.5 py-1 text-xs text-ink hover:bg-page"
                  :disabled="busyCode === d.code"
                  @click="openEdit(d)"
                >
                  編輯
                </button>
                <button
                  type="button"
                  class="cursor-pointer rounded border border-red-200 bg-white px-2.5 py-1 text-xs text-red-600 hover:bg-red-50 disabled:opacity-50"
                  :disabled="busyCode === d.code"
                  @click="handleDelete(d)"
                >
                  刪除
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <p v-else-if="!loading" class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted">
      沒有符合條件的優惠活動
    </p>

    <AdminDiscountModal
      :open="modalOpen"
      :discount="editingDiscount"
      :products="allProducts"
      :saving="saving"
      :server-error="modalError"
      @close="closeModal"
      @submit="handleSave"
    />
  </section>
</template>
