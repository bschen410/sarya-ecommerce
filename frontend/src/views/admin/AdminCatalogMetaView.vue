<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import {
  createAdminBrand,
  createAdminCategory,
  createAdminSpecField,
  deleteAdminBrand,
  deleteAdminCategory,
  deleteAdminSpecField,
  fetchAdminBrands,
  fetchAdminCategories,
  fetchAdminSpecFields,
  renameAdminBrand,
  updateAdminCategory,
  updateAdminSpecField,
} from '@/api/adminCatalog'
import { errorMessage } from '@/api/client'
import TablePagination from '@/components/TablePagination.vue'
import { usePagination } from '@/composables/usePagination'
import { useCatalogStore } from '@/stores/catalog'

const catalog = useCatalogStore()

const TABS = [
  { key: 'categories', label: '分類維護', createLabel: '+ 新增分類' },
  { key: 'brands', label: '品牌維護', createLabel: '+ 新增品牌' },
  { key: 'spec-fields', label: '規格欄位維護', createLabel: '+ 新增規格欄位' },
]

const activeTab = ref('categories')
const loading = ref(false)
const loadError = ref(null)
const notice = ref('')
const actionError = ref('')
const busyKey = ref(null)

const categories = ref([])
const brands = ref([])
const specFields = ref([])
const categoriesPagination = usePagination(categories)
const brandsPagination = usePagination(brands)
const specFieldsPagination = usePagination(specFields)
const specCategoryFilter = ref('')

const currentTabMeta = computed(() => TABS.find((t) => t.key === activeTab.value) ?? TABS[0])
const categoryMap = computed(() => new Map(categories.value.map((c) => [c.code, c])))

function clearFeedback() {
  notice.value = ''
  actionError.value = ''
}

async function loadCategories() {
  const res = await fetchAdminCategories()
  categories.value = res.categories
}

async function loadBrands() {
  const res = await fetchAdminBrands()
  brands.value = res.brands
}

async function loadSpecFields() {
  const res = await fetchAdminSpecFields({
    category: specCategoryFilter.value || undefined,
  })
  specFields.value = res.spec_fields
}

async function loadAll() {
  loading.value = true
  loadError.value = null
  try {
    await Promise.all([loadCategories(), loadBrands(), loadSpecFields()])
  } catch (e) {
    loadError.value = e
  } finally {
    loading.value = false
  }
}

function switchTab(key) {
  activeTab.value = key
  clearFeedback()
}

function openCreateForActiveTab() {
  if (activeTab.value === 'categories') openCreateCategory()
  else if (activeTab.value === 'brands') openCreateBrand()
  else openCreateSpecField()
}

// =====================================================================
// 分類 Modal
// =====================================================================
const catModal = reactive({
  open: false,
  editingCode: null,
  code: '',
  name: '',
  parent_code: '',
  sort_order: 0,
  saving: false,
  error: '',
})

function openCreateCategory() {
  clearFeedback()
  catModal.open = true
  catModal.editingCode = null
  catModal.code = ''
  catModal.name = ''
  catModal.parent_code = ''
  catModal.sort_order = 0
  catModal.error = ''
}

function openEditCategory(cat) {
  clearFeedback()
  catModal.open = true
  catModal.editingCode = cat.code
  catModal.code = cat.code
  catModal.name = cat.name
  catModal.parent_code = cat.parent_code ?? ''
  catModal.sort_order = cat.sort_order ?? 0
  catModal.error = ''
}

function closeCatModal() {
  if (catModal.saving) return
  catModal.open = false
}

async function submitCategory() {
  catModal.error = ''
  const code = catModal.code.trim()
  const name = catModal.name.trim()
  if (!catModal.editingCode && !code) {
    catModal.error = '請輸入分類代碼'
    return
  }
  if (!name) {
    catModal.error = '請輸入分類名稱'
    return
  }
  catModal.saving = true
  clearFeedback()
  try {
    if (catModal.editingCode) {
      await updateAdminCategory(catModal.editingCode, {
        name,
        parent_code: catModal.parent_code || null,
        sort_order: Number(catModal.sort_order) || 0,
      })
      notice.value = `已更新分類「${name}」`
    } else {
      await createAdminCategory({
        code,
        name,
        parent_code: catModal.parent_code || null,
        sort_order: Number(catModal.sort_order) || 0,
      })
      notice.value = `已新增分類「${name}」`
    }
    catModal.open = false
    await Promise.all([loadCategories(), loadSpecFields(), catalog.fetchCategories(true)])
  } catch (e) {
    catModal.error = errorMessage(e)
  } finally {
    catModal.saving = false
  }
}

async function handleDeleteCategory(cat) {
  if (!window.confirm(`確定要刪除分類「${cat.name} (${cat.code})」嗎？`)) return
  clearFeedback()
  busyKey.value = `cat:${cat.code}`
  try {
    await deleteAdminCategory(cat.code)
    notice.value = `已刪除分類「${cat.name}」`
    await Promise.all([loadCategories(), loadSpecFields(), catalog.fetchCategories(true)])
  } catch (e) {
    actionError.value = errorMessage(e)
  } finally {
    busyKey.value = null
  }
}

// =====================================================================
// 品牌 Modal
// =====================================================================
const brandModal = reactive({
  open: false,
  editingName: null,
  name: '',
  saving: false,
  error: '',
})

function openCreateBrand() {
  clearFeedback()
  brandModal.open = true
  brandModal.editingName = null
  brandModal.name = ''
  brandModal.error = ''
}

function openRenameBrand(brand) {
  clearFeedback()
  brandModal.open = true
  brandModal.editingName = brand.name
  brandModal.name = brand.name
  brandModal.error = ''
}

function closeBrandModal() {
  if (brandModal.saving) return
  brandModal.open = false
}

async function submitBrand() {
  brandModal.error = ''
  const name = brandModal.name.trim()
  if (!name) {
    brandModal.error = brandModal.editingName ? '請輸入新品牌名稱' : '請輸入品牌名稱'
    return
  }
  brandModal.saving = true
  clearFeedback()
  try {
    if (brandModal.editingName) {
      await renameAdminBrand(brandModal.editingName, name)
      notice.value = `已將品牌更名為「${name}」`
    } else {
      await createAdminBrand({ name })
      notice.value = `已新增品牌「${name}」`
    }
    brandModal.open = false
    await loadBrands()
  } catch (e) {
    brandModal.error = errorMessage(e)
  } finally {
    brandModal.saving = false
  }
}

async function handleDeleteBrand(brand) {
  if (!window.confirm(`確定要刪除品牌「${brand.name}」嗎？`)) return
  clearFeedback()
  busyKey.value = `brand:${brand.name}`
  try {
    await deleteAdminBrand(brand.name)
    notice.value = `已刪除品牌「${brand.name}」`
    await loadBrands()
  } catch (e) {
    actionError.value = errorMessage(e)
  } finally {
    busyKey.value = null
  }
}

// =====================================================================
// 規格欄位 Modal
// =====================================================================
const specModal = reactive({
  open: false,
  editingId: null,
  category: '',
  name: '',
  unit: '',
  saving: false,
  error: '',
})

function openCreateSpecField() {
  clearFeedback()
  specModal.open = true
  specModal.editingId = null
  specModal.category = specCategoryFilter.value || categories.value[0]?.code || ''
  specModal.name = ''
  specModal.unit = ''
  specModal.error = ''
}

function openEditSpecField(field) {
  clearFeedback()
  specModal.open = true
  specModal.editingId = field.field_id
  specModal.category = field.category
  specModal.name = field.name
  specModal.unit = field.unit ?? ''
  specModal.error = ''
}

function closeSpecModal() {
  if (specModal.saving) return
  specModal.open = false
}

async function handleSpecCategoryFilterChange() {
  clearFeedback()
  try {
    await loadSpecFields()
  } catch (e) {
    actionError.value = errorMessage(e)
  }
}

async function submitSpecField() {
  specModal.error = ''
  const name = specModal.name.trim()
  const unit = specModal.unit.trim() || null
  if (!specModal.editingId && !specModal.category) {
    specModal.error = '請選擇所屬分類'
    return
  }
  if (!name) {
    specModal.error = '請輸入規格名稱'
    return
  }
  specModal.saving = true
  clearFeedback()
  try {
    if (specModal.editingId) {
      await updateAdminSpecField(specModal.editingId, { name, unit })
      notice.value = `已更新規格欄位「${name}」`
    } else {
      await createAdminSpecField({ category: specModal.category, name, unit })
      notice.value = `已新增規格欄位「${name}」`
    }
    specModal.open = false
    await Promise.all([loadSpecFields(), loadCategories()])
  } catch (e) {
    specModal.error = errorMessage(e)
  } finally {
    specModal.saving = false
  }
}

async function handleDeleteSpecField(field) {
  const hasValues = field.value_count > 0
  const confirmMsg = hasValues
    ? `規格欄位「${field.name}」已有 ${field.value_count} 筆商品規格值，刪除將一併清除，確定要強制刪除嗎？`
    : `確定要刪除規格欄位「${field.name}」嗎？`
  if (!window.confirm(confirmMsg)) return
  clearFeedback()
  busyKey.value = `spec:${field.field_id}`
  try {
    await deleteAdminSpecField(field.field_id, { force: hasValues })
    notice.value = `已刪除規格欄位「${field.name}」`
    await Promise.all([loadSpecFields(), loadCategories()])
  } catch (e) {
    actionError.value = errorMessage(e)
  } finally {
    busyKey.value = null
  }
}

onMounted(loadAll)
</script>

<template>
  <section class="p-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h2 class="text-xl font-bold text-ink">分類、品牌與規格欄位維護</h2>
        <p class="mt-1 text-sm text-muted">管理商品分類樹、品牌清單與各分類的規格屬性欄位（PCS-F-003、PCS-F-006）</p>
      </div>
      <button
        type="button"
        class="h-10 cursor-pointer rounded-md bg-ink px-4 text-sm font-medium text-white hover:opacity-90"
        @click="openCreateForActiveTab"
      >
        {{ currentTabMeta.createLabel }}
      </button>
    </div>

    <!-- 頁籤列 -->
    <div role="tablist" class="mt-5 flex gap-2 border-b border-line">
      <button
        v-for="tab in TABS"
        :key="tab.key"
        type="button"
        role="tab"
        :aria-selected="activeTab === tab.key"
        class="cursor-pointer border-b-2 px-4 py-2.5 text-sm font-medium transition-colors"
        :class="
          activeTab === tab.key
            ? 'border-ink text-ink'
            : 'border-transparent text-muted hover:text-ink'
        "
        @click="switchTab(tab.key)"
      >
        {{ tab.label }}
      </button>
    </div>

    <!-- 操作訊息 -->
    <p v-if="notice" role="status" class="mt-4 rounded-md bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
      {{ notice }}
    </p>
    <p v-if="actionError" role="alert" class="mt-4 rounded-md bg-red-50 px-4 py-2.5 text-sm text-red-700">
      {{ actionError }}
    </p>

    <div v-if="loadError" role="alert" class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted">
      <p>{{ errorMessage(loadError) }}</p>
      <button type="button" class="mt-3 cursor-pointer text-ink underline" @click="loadAll">重新載入</button>
    </div>

    <p v-else-if="loading" class="mt-6 text-sm text-muted">載入中…</p>

    <!-- 頁籤 1：分類維護 -->
    <div v-else-if="activeTab === 'categories'" class="mt-5">
      <div class="overflow-x-auto rounded-lg border border-line bg-white">
        <table class="w-full min-w-[700px] border-collapse text-left text-sm">
          <thead class="border-b border-line bg-page text-xs font-semibold text-muted">
            <tr>
              <th class="px-4 py-3">代碼</th>
              <th class="px-4 py-3">名稱</th>
              <th class="px-4 py-3">上層分類</th>
              <th class="px-4 py-3 text-right">排序</th>
              <th class="px-4 py-3 text-right">商品數</th>
              <th class="px-4 py-3 text-right">子分類</th>
              <th class="px-4 py-3 text-right">規格欄位</th>
              <th class="px-4 py-3 text-right">操作</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-line">
            <tr v-for="c in categoriesPagination.paginatedItems.value" :key="c.code" class="hover:bg-page/60">
              <td class="px-4 py-3 font-mono text-xs text-ink">{{ c.code }}</td>
              <td class="px-4 py-3 font-medium text-ink">{{ c.name }}</td>
              <td class="px-4 py-3 text-muted">
                {{ c.parent_code ? `${categoryMap.get(c.parent_code)?.name ?? c.parent_code} (${c.parent_code})` : '—' }}
              </td>
              <td class="px-4 py-3 text-right text-body">{{ c.sort_order }}</td>
              <td class="px-4 py-3 text-right text-body">{{ c.product_count }}</td>
              <td class="px-4 py-3 text-right text-body">{{ c.child_count }}</td>
              <td class="px-4 py-3 text-right text-body">{{ c.spec_field_count }}</td>
              <td class="px-4 py-3 text-right">
                <div class="inline-flex items-center gap-2">
                  <button
                    type="button"
                    class="cursor-pointer rounded border border-line-strong bg-white px-2.5 py-1 text-xs text-ink hover:bg-page"
                    :disabled="busyKey === `cat:${c.code}`"
                    @click="openEditCategory(c)"
                  >
                    編輯
                  </button>
                  <button
                    type="button"
                    class="cursor-pointer rounded border border-red-200 bg-white px-2.5 py-1 text-xs text-red-600 hover:bg-red-50 disabled:opacity-50"
                    :disabled="busyKey === `cat:${c.code}`"
                    @click="handleDeleteCategory(c)"
                  >
                    刪除
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <TablePagination
          v-model:page="categoriesPagination.page.value"
          v-model:page-size="categoriesPagination.pageSize.value"
          :total="categoriesPagination.total.value"
        />
      </div>
    </div>

    <!-- 頁籤 2：品牌維護 -->
    <div v-else-if="activeTab === 'brands'" class="mt-5">
      <div class="overflow-x-auto rounded-lg border border-line bg-white">
        <table class="w-full min-w-[520px] border-collapse text-left text-sm">
          <thead class="border-b border-line bg-page text-xs font-semibold text-muted">
            <tr>
              <th class="px-4 py-3">品牌名稱</th>
              <th class="px-4 py-3 text-right">商品數</th>
              <th class="px-4 py-3 text-right">操作</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-line">
            <tr v-for="b in brandsPagination.paginatedItems.value" :key="b.name" class="hover:bg-page/60">
              <td class="px-4 py-3 font-medium text-ink">{{ b.name }}</td>
              <td class="px-4 py-3 text-right text-body">{{ b.product_count }}</td>
              <td class="px-4 py-3 text-right">
                <div class="inline-flex items-center gap-2">
                  <button
                    type="button"
                    class="cursor-pointer rounded border border-line-strong bg-white px-2.5 py-1 text-xs text-ink hover:bg-page"
                    :disabled="busyKey === `brand:${b.name}`"
                    @click="openRenameBrand(b)"
                  >
                    更名
                  </button>
                  <button
                    type="button"
                    class="cursor-pointer rounded border border-red-200 bg-white px-2.5 py-1 text-xs text-red-600 hover:bg-red-50 disabled:opacity-50"
                    :disabled="busyKey === `brand:${b.name}`"
                    @click="handleDeleteBrand(b)"
                  >
                    刪除
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <TablePagination
          v-model:page="brandsPagination.page.value"
          v-model:page-size="brandsPagination.pageSize.value"
          :total="brandsPagination.total.value"
        />
      </div>
    </div>

    <!-- 頁籤 3：規格欄位維護 -->
    <div v-else class="mt-5 space-y-5">
      <div class="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-white p-4">
        <label for="spec-filter-cat" class="text-sm font-medium text-ink">依分類篩選</label>
        <select
          id="spec-filter-cat"
          v-model="specCategoryFilter"
          class="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
          @change="handleSpecCategoryFilterChange"
        >
          <option value="">全部分類</option>
          <option v-for="c in categories" :key="c.code" :value="c.code">{{ c.name }} ({{ c.code }})</option>
        </select>
      </div>

      <div v-if="specFields.length" class="overflow-x-auto rounded-lg border border-line bg-white">
        <table class="w-full min-w-[620px] border-collapse text-left text-sm">
          <thead class="border-b border-line bg-page text-xs font-semibold text-muted">
            <tr>
              <th class="px-4 py-3">所屬分類</th>
              <th class="px-4 py-3">規格名稱</th>
              <th class="px-4 py-3">單位</th>
              <th class="px-4 py-3 text-right">已填商品數</th>
              <th class="px-4 py-3 text-right">操作</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-line">
            <tr v-for="f in specFieldsPagination.paginatedItems.value" :key="f.field_id" class="hover:bg-page/60">
              <td class="px-4 py-3 text-body">{{ f.category_name }} <span class="text-xs text-muted">({{ f.category }})</span></td>
              <td class="px-4 py-3 font-medium text-ink">{{ f.name }}</td>
              <td class="px-4 py-3 text-muted">{{ f.unit || '—' }}</td>
              <td class="px-4 py-3 text-right text-body">{{ f.value_count }}</td>
              <td class="px-4 py-3 text-right">
                <div class="inline-flex items-center gap-2">
                  <button
                    type="button"
                    class="cursor-pointer rounded border border-line-strong bg-white px-2.5 py-1 text-xs text-ink hover:bg-page"
                    :disabled="busyKey === `spec:${f.field_id}`"
                    @click="openEditSpecField(f)"
                  >
                    編輯
                  </button>
                  <button
                    type="button"
                    class="cursor-pointer rounded border border-red-200 bg-white px-2.5 py-1 text-xs text-red-600 hover:bg-red-50 disabled:opacity-50"
                    :disabled="busyKey === `spec:${f.field_id}`"
                    @click="handleDeleteSpecField(f)"
                  >
                    刪除
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <TablePagination
          v-model:page="specFieldsPagination.page.value"
          v-model:page-size="specFieldsPagination.pageSize.value"
          :total="specFieldsPagination.total.value"
        />
      </div>
      <p v-else class="rounded-lg border border-line bg-white py-10 text-center text-sm text-muted">
        此分類目前沒有規格欄位
      </p>
    </div>

    <!-- Modal 1：新增 / 編輯分類 -->
    <div
      v-if="catModal.open"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      :aria-label="catModal.editingCode ? '編輯分類' : '新增分類'"
      @click.self="closeCatModal"
    >
      <div class="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-line bg-white p-6 shadow-xl">
        <div class="flex items-center justify-between border-b border-line pb-4">
          <h2 class="text-lg font-bold text-ink">{{ catModal.editingCode ? '編輯分類' : '新增分類' }}</h2>
          <button
            type="button"
            class="cursor-pointer rounded p-1 text-muted hover:bg-page hover:text-ink"
            aria-label="關閉視窗"
            @click="closeCatModal"
          >
            ✕
          </button>
        </div>

        <p v-if="catModal.error" role="alert" class="mt-4 rounded-md bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
          {{ catModal.error }}
        </p>

        <form class="mt-5 space-y-4" @submit.prevent="submitCategory">
          <div>
            <label for="cat-code" class="block text-sm font-medium text-ink">
              分類代碼 <span v-if="!catModal.editingCode" class="text-red-500">*</span>
            </label>
            <input
              id="cat-code"
              v-model="catModal.code"
              type="text"
              maxlength="50"
              placeholder="例如 ssd"
              :disabled="Boolean(catModal.editingCode)"
              class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary disabled:bg-page disabled:text-muted"
            />
          </div>

          <div>
            <label for="cat-name" class="block text-sm font-medium text-ink">
              分類名稱 <span class="text-red-500">*</span>
            </label>
            <input
              id="cat-name"
              v-model="catModal.name"
              type="text"
              maxlength="100"
              placeholder="例如 SSD 固態硬碟"
              class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            />
          </div>

          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label for="cat-parent" class="block text-sm font-medium text-ink">上層分類</label>
              <select
                id="cat-parent"
                v-model="catModal.parent_code"
                class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
              >
                <option value="">（無／頂層分類）</option>
                <option
                  v-for="c in categories"
                  :key="c.code"
                  :value="c.code"
                  :disabled="c.code === catModal.editingCode"
                >
                  {{ c.name }} ({{ c.code }})
                </option>
              </select>
            </div>

            <div>
              <label for="cat-sort" class="block text-sm font-medium text-ink">排序值</label>
              <input
                id="cat-sort"
                v-model.number="catModal.sort_order"
                type="number"
                class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
              />
            </div>
          </div>

          <div class="flex justify-end gap-3 border-t border-line pt-4">
            <button
              type="button"
              class="h-10 cursor-pointer rounded-md border border-line-strong bg-white px-4 text-sm font-medium text-body hover:bg-page"
              :disabled="catModal.saving"
              @click="closeCatModal"
            >
              取消
            </button>
            <button
              type="submit"
              class="h-10 cursor-pointer rounded-md bg-ink px-5 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              :disabled="catModal.saving"
            >
              {{ catModal.saving ? '儲存中…' : catModal.editingCode ? '儲存變更' : '新增分類' }}
            </button>
          </div>
        </form>
      </div>
    </div>

    <!-- Modal 2：新增 / 更名品牌 -->
    <div
      v-if="brandModal.open"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      :aria-label="brandModal.editingName ? '更名品牌' : '新增品牌'"
      @click.self="closeBrandModal"
    >
      <div class="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-line bg-white p-6 shadow-xl">
        <div class="flex items-center justify-between border-b border-line pb-4">
          <h2 class="text-lg font-bold text-ink">{{ brandModal.editingName ? '更名品牌' : '新增品牌' }}</h2>
          <button
            type="button"
            class="cursor-pointer rounded p-1 text-muted hover:bg-page hover:text-ink"
            aria-label="關閉視窗"
            @click="closeBrandModal"
          >
            ✕
          </button>
        </div>

        <p v-if="brandModal.error" role="alert" class="mt-4 rounded-md bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
          {{ brandModal.error }}
        </p>

        <form class="mt-5 space-y-4" @submit.prevent="submitBrand">
          <p v-if="brandModal.editingName" class="text-xs text-muted">
            原品牌名稱：<span class="font-medium text-ink">{{ brandModal.editingName }}</span>（更名後將自動同步更新關聯商品）
          </p>

          <div>
            <label for="brand-name-input" class="block text-sm font-medium text-ink">
              {{ brandModal.editingName ? '新品牌名稱' : '品牌名稱' }} <span class="text-red-500">*</span>
            </label>
            <input
              id="brand-name-input"
              v-model="brandModal.name"
              type="text"
              maxlength="100"
              placeholder="例如 NVIDIA"
              class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            />
          </div>

          <div class="flex justify-end gap-3 border-t border-line pt-4">
            <button
              type="button"
              class="h-10 cursor-pointer rounded-md border border-line-strong bg-white px-4 text-sm font-medium text-body hover:bg-page"
              :disabled="brandModal.saving"
              @click="closeBrandModal"
            >
              取消
            </button>
            <button
              type="submit"
              class="h-10 cursor-pointer rounded-md bg-ink px-5 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              :disabled="brandModal.saving"
            >
              {{ brandModal.saving ? '儲存中…' : brandModal.editingName ? '儲存變更' : '新增品牌' }}
            </button>
          </div>
        </form>
      </div>
    </div>

    <!-- Modal 3：新增 / 編輯規格欄位 -->
    <div
      v-if="specModal.open"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      :aria-label="specModal.editingId ? '編輯規格欄位' : '新增規格欄位'"
      @click.self="closeSpecModal"
    >
      <div class="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-line bg-white p-6 shadow-xl">
        <div class="flex items-center justify-between border-b border-line pb-4">
          <h2 class="text-lg font-bold text-ink">{{ specModal.editingId ? '編輯規格欄位' : '新增規格欄位' }}</h2>
          <button
            type="button"
            class="cursor-pointer rounded p-1 text-muted hover:bg-page hover:text-ink"
            aria-label="關閉視窗"
            @click="closeSpecModal"
          >
            ✕
          </button>
        </div>

        <p v-if="specModal.error" role="alert" class="mt-4 rounded-md bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
          {{ specModal.error }}
        </p>

        <form class="mt-5 space-y-4" @submit.prevent="submitSpecField">
          <div>
            <label for="spec-cat" class="block text-sm font-medium text-ink">
              所屬分類 <span v-if="!specModal.editingId" class="text-red-500">*</span>
            </label>
            <select
              id="spec-cat"
              v-model="specModal.category"
              :disabled="Boolean(specModal.editingId)"
              class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary disabled:bg-page disabled:text-muted"
            >
              <option value="" disabled>請選擇分類</option>
              <option v-for="c in categories" :key="c.code" :value="c.code">{{ c.name }} ({{ c.code }})</option>
            </select>
          </div>

          <div>
            <label for="spec-name" class="block text-sm font-medium text-ink">
              規格名稱 <span class="text-red-500">*</span>
            </label>
            <input
              id="spec-name"
              v-model="specModal.name"
              type="text"
              maxlength="100"
              placeholder="例如 腳位、核心數"
              class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            />
          </div>

          <div>
            <label for="spec-unit" class="block text-sm font-medium text-ink">單位（選填）</label>
            <input
              id="spec-unit"
              v-model="specModal.unit"
              type="text"
              maxlength="20"
              placeholder="例如 GHz、GB、W"
              class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            />
          </div>

          <div class="flex justify-end gap-3 border-t border-line pt-4">
            <button
              type="button"
              class="h-10 cursor-pointer rounded-md border border-line-strong bg-white px-4 text-sm font-medium text-body hover:bg-page"
              :disabled="specModal.saving"
              @click="closeSpecModal"
            >
              取消
            </button>
            <button
              type="submit"
              class="h-10 cursor-pointer rounded-md bg-ink px-5 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              :disabled="specModal.saving"
            >
              {{ specModal.saving ? '儲存中…' : specModal.editingId ? '儲存變更' : '新增規格欄位' }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </section>
</template>
