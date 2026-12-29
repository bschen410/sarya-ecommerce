<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import {
  createAdminProduct,
  deleteAdminProduct,
  fetchAdminProducts,
  patchAdminProduct,
  updateAdminProduct,
} from '@/api/adminProducts'
import { errorMessage } from '@/api/client'
import { useCatalogStore } from '@/stores/catalog'
import { money } from '@/utils/price'
import AdminProductModal from '@/components/AdminProductModal.vue'
import ProductThumb from '@/components/ProductThumb.vue'
import TablePagination from '@/components/TablePagination.vue'
import { usePagination } from '@/composables/usePagination'

const catalog = useCatalogStore()

const products = ref([])
const productsPagination = usePagination(products)
const brands = ref([])
const loading = ref(false)
const error = ref(null)
const notice = ref('')
const actionError = ref('')
const busyId = ref(null)

const filters = reactive({
  keyword: '',
  status: '',
  category: '',
})

const modalOpen = ref(false)
const editingProduct = ref(null)
const saving = ref(false)
const modalError = ref('')

// 攤平分類樹供下拉選單使用
const categoryOptions = computed(() => {
  const list = []
  const walk = (nodes, prefix = '') => {
    for (const node of nodes) {
      const label = prefix ? `${prefix} / ${node.name}` : node.name
      list.push({ code: node.code, name: node.name, label })
      if (node.children?.length) walk(node.children, label)
    }
  }
  walk(catalog.categories)
  return list
})

const categoryNameMap = computed(
  () => new Map(categoryOptions.value.map((c) => [c.code, c.name])),
)

const hasFilters = computed(() => Boolean(filters.keyword.trim() || filters.status || filters.category))

async function load() {
  loading.value = true
  error.value = null
  try {
    const [, res] = await Promise.all([
      catalog.fetchCategories(),
      fetchAdminProducts({
        keyword: filters.keyword.trim() || undefined,
        status: filters.status || undefined,
        category: filters.category || undefined,
      }),
    ])
    products.value = res.products
    brands.value = res.brands
  } catch (e) {
    error.value = e
  } finally {
    loading.value = false
  }
}

function resetFilters() {
  filters.keyword = ''
  filters.status = ''
  filters.category = ''
  load()
}

function openCreate() {
  editingProduct.value = null
  modalError.value = ''
  modalOpen.value = true
}

function openEdit(product) {
  editingProduct.value = product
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
    if (editingProduct.value) {
      await updateAdminProduct(editingProduct.value.productid, payload)
      notice.value = '商品資料已更新'
    } else {
      await createAdminProduct(payload)
      notice.value = '已新增商品'
    }
    modalOpen.value = false
    await load()
  } catch (e) {
    modalError.value = errorMessage(e)
  } finally {
    saving.value = false
  }
}

async function toggleStatus(product) {
  const nextStatus = product.status === 'on_shelf' ? 'off_shelf' : 'on_shelf'
  busyId.value = product.productid
  notice.value = ''
  actionError.value = ''
  try {
    const updated = await patchAdminProduct(product.productid, { status: nextStatus })
    const idx = products.value.findIndex((p) => p.productid === product.productid)
    if (idx !== -1) products.value[idx] = updated
    notice.value = nextStatus === 'on_shelf' ? `已上架「${product.name}」` : `已下架「${product.name}」`
  } catch (e) {
    actionError.value = errorMessage(e)
  } finally {
    busyId.value = null
  }
}

async function handleDelete(product) {
  if (!window.confirm(`確定要刪除「${product.name}」嗎？若已有訂單或庫存紀錄將自動改為下架。`)) return
  busyId.value = product.productid
  notice.value = ''
  actionError.value = ''
  try {
    const res = await deleteAdminProduct(product.productid)
    notice.value = res.message || (res.action === 'deleted' ? '商品已刪除' : '商品已改為下架')
    await load()
  } catch (e) {
    actionError.value = errorMessage(e)
  } finally {
    busyId.value = null
  }
}

onMounted(load)
</script>

<template>
  <section class="p-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h2 class="text-xl font-bold text-ink">商品列表</h2>
        <p class="mt-1 text-sm text-muted">
          <template v-if="loading">載入中…</template>
          <template v-else-if="!error">共 {{ products.length }} 項商品</template>
        </p>
      </div>
      <button
        type="button"
        class="h-10 cursor-pointer rounded-md bg-ink px-4 text-sm font-medium text-white hover:opacity-90"
        @click="openCreate"
      >
        + 新增商品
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
        placeholder="搜尋商品名稱、型號、品牌"
        aria-label="搜尋商品"
        class="h-10 min-w-[220px] flex-1 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
      />
      <select
        v-model="filters.status"
        aria-label="篩選上架狀態"
        class="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
        @change="load"
      >
        <option value="">全部狀態</option>
        <option value="on_shelf">上架中</option>
        <option value="off_shelf">已下架</option>
      </select>
      <select
        v-model="filters.category"
        aria-label="篩選分類"
        class="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
        @change="load"
      >
        <option value="">全部分類</option>
        <option v-for="c in categoryOptions" :key="c.code" :value="c.code">{{ c.label }}</option>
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

    <!-- 操作結果訊息 -->
    <p v-if="notice" role="status" class="mt-4 rounded-md bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
      {{ notice }}
    </p>
    <p v-if="actionError" role="alert" class="mt-4 rounded-md bg-red-50 px-4 py-2.5 text-sm text-red-700">
      {{ actionError }}
    </p>

    <!-- 列表表格 -->
    <div v-if="error" role="alert" class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted">
      <p>{{ errorMessage(error) }}</p>
      <button type="button" class="mt-3 cursor-pointer text-ink underline" @click="load">重新載入</button>
    </div>

    <div v-else-if="products.length" class="mt-5 overflow-x-auto rounded-lg border border-line bg-white">
      <table class="w-full min-w-[780px] border-collapse text-left text-sm">
        <thead class="border-b border-line bg-page text-xs font-semibold text-muted">
          <tr>
            <th class="px-4 py-3">商品</th>
            <th class="px-4 py-3">品牌 / 分類</th>
            <th class="px-4 py-3 text-right">售價</th>
            <th class="px-4 py-3 text-right">可售 / 現有</th>
            <th class="px-4 py-3">狀態</th>
            <th class="px-4 py-3 text-right">操作</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-line">
          <tr v-for="p in productsPagination.paginatedItems.value" :key="p.productid" class="hover:bg-page/60">
            <td class="px-4 py-3">
              <div class="flex items-center gap-3">
                <ProductThumb :product="p" class="h-11 w-11" />
                <div class="min-w-0">
                  <p class="max-w-xs truncate font-medium text-ink" :title="p.name">{{ p.name }}</p>
                  <p class="text-xs text-muted">{{ p.model || `ID #${p.productid}` }}</p>
                </div>
              </div>
            </td>
            <td class="px-4 py-3">
              <p class="text-ink">{{ p.brand }}</p>
              <p class="text-xs text-muted">{{ categoryNameMap.get(p.category) ?? p.category }}</p>
            </td>
            <td class="px-4 py-3 text-right">
              <p class="font-medium text-ink">{{ money(p.price) }}</p>
              <p v-if="p.sale_price !== null" class="text-xs text-sale">特價 {{ money(p.sale_price) }}</p>
            </td>
            <td class="px-4 py-3 text-right text-body">
              {{ p.available_qty }} / {{ p.on_hand_qty }}
            </td>
            <td class="px-4 py-3">
              <span
                class="inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium"
                :class="
                  p.status === 'on_shelf'
                    ? 'bg-emerald-50 text-stock'
                    : 'bg-gray-100 text-muted'
                "
              >
                {{ p.status === 'on_shelf' ? '上架中' : '已下架' }}
              </span>
            </td>
            <td class="px-4 py-3 text-right">
              <div class="inline-flex items-center gap-2">
                <button
                  type="button"
                  class="cursor-pointer rounded border border-line-strong bg-white px-2.5 py-1 text-xs text-ink hover:bg-page"
                  :disabled="busyId === p.productid"
                  @click="openEdit(p)"
                >
                  編輯
                </button>
                <button
                  type="button"
                  class="cursor-pointer rounded border border-line-strong bg-white px-2.5 py-1 text-xs text-body hover:bg-page disabled:opacity-50"
                  :disabled="busyId === p.productid"
                  @click="toggleStatus(p)"
                >
                  {{ p.status === 'on_shelf' ? '下架' : '上架' }}
                </button>
                <button
                  type="button"
                  class="cursor-pointer rounded border border-red-200 bg-white px-2.5 py-1 text-xs text-red-600 hover:bg-red-50 disabled:opacity-50"
                  :disabled="busyId === p.productid"
                  @click="handleDelete(p)"
                >
                  刪除
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
      <TablePagination
        v-model:page="productsPagination.page.value"
        v-model:page-size="productsPagination.pageSize.value"
        :total="productsPagination.total.value"
      />
    </div>

    <p v-else-if="!loading" class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted">
      沒有符合條件的商品
    </p>

    <AdminProductModal
      :open="modalOpen"
      :product="editingProduct"
      :brands="brands"
      :categories="categoryOptions"
      :saving="saving"
      :server-error="modalError"
      @close="closeModal"
      @submit="handleSave"
    />
  </section>
</template>
