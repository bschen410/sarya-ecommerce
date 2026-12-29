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
import { useCatalogStore } from '@/stores/catalog'

const catalog = useCatalogStore()

const TABS = [
  { key: 'categories', label: '分類維護' },
  { key: 'brands', label: '品牌維護' },
  { key: 'spec-fields', label: '規格欄位維護' },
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
const specCategoryFilter = ref('')

function clearFeedback() {
  notice.value = ''
  actionError.value = ''
}

const categoryMap = computed(() => new Map(categories.value.map((c) => [c.code, c])))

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

// =====================================================================
// 分類維護表單
// =====================================================================
const catForm = reactive({
  editingCode: null,
  code: '',
  name: '',
  parent_code: '',
  sort_order: 0,
})
const catSaving = ref(false)

function resetCatForm() {
  catForm.editingCode = null
  catForm.code = ''
  catForm.name = ''
  catForm.parent_code = ''
  catForm.sort_order = 0
}

function startEditCategory(cat) {
  clearFeedback()
  catForm.editingCode = cat.code
  catForm.code = cat.code
  catForm.name = cat.name
  catForm.parent_code = cat.parent_code ?? ''
  catForm.sort_order = cat.sort_order ?? 0
}

async function submitCategory() {
  clearFeedback()
  const code = catForm.code.trim()
  const name = catForm.name.trim()
  if (!catForm.editingCode && !code) {
    actionError.value = '請輸入分類代碼'
    return
  }
  if (!name) {
    actionError.value = '請輸入分類名稱'
    return
  }
  catSaving.value = true
  try {
    if (catForm.editingCode) {
      await updateAdminCategory(catForm.editingCode, {
        name,
        parent_code: catForm.parent_code || null,
        sort_order: Number(catForm.sort_order) || 0,
      })
      notice.value = `已更新分類「${name}」`
    } else {
      await createAdminCategory({
        code,
        name,
        parent_code: catForm.parent_code || null,
        sort_order: Number(catForm.sort_order) || 0,
      })
      notice.value = `已新增分類「${name}」`
    }
    resetCatForm()
    await Promise.all([loadCategories(), loadSpecFields(), catalog.fetchCategories(true)])
  } catch (e) {
    actionError.value = errorMessage(e)
  } finally {
    catSaving.value = false
  }
}

async function handleDeleteCategory(cat) {
  if (!window.confirm(`確定要刪除分類「${cat.name} (${cat.code})」嗎？`)) return
  clearFeedback()
  busyKey.value = `cat:${cat.code}`
  try {
    await deleteAdminCategory(cat.code)
    if (catForm.editingCode === cat.code) resetCatForm()
    notice.value = `已刪除分類「${cat.name}」`
    await Promise.all([loadCategories(), loadSpecFields(), catalog.fetchCategories(true)])
  } catch (e) {
    actionError.value = errorMessage(e)
  } finally {
    busyKey.value = null
  }
}

// =====================================================================
// 品牌維護表單
// =====================================================================
const newBrandName = ref('')
const brandSaving = ref(false)
const renamingBrand = ref(null)
const renameDraft = ref('')

async function submitCreateBrand() {
  clearFeedback()
  const name = newBrandName.value.trim()
  if (!name) {
    actionError.value = '請輸入品牌名稱'
    return
  }
  brandSaving.value = true
  try {
    await createAdminBrand({ name })
    newBrandName.value = ''
    notice.value = `已新增品牌「${name}」`
    await loadBrands()
  } catch (e) {
    actionError.value = errorMessage(e)
  } finally {
    brandSaving.value = false
  }
}

function startRenameBrand(brand) {
  clearFeedback()
  renamingBrand.value = brand.name
  renameDraft.value = brand.name
}

function cancelRenameBrand() {
  renamingBrand.value = null
  renameDraft.value = ''
}

async function submitRenameBrand(oldName) {
  clearFeedback()
  const nextName = renameDraft.value.trim()
  if (!nextName) {
    actionError.value = '請輸入新品牌名稱'
    return
  }
  busyKey.value = `brand:${oldName}`
  try {
    await renameAdminBrand(oldName, nextName)
    cancelRenameBrand()
    notice.value = `已將品牌更名為「${nextName}」`
    await loadBrands()
  } catch (e) {
    actionError.value = errorMessage(e)
  } finally {
    busyKey.value = null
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
// 規格欄位維護表單
// =====================================================================
const specForm = reactive({
  editingId: null,
  category: '',
  name: '',
  unit: '',
})
const specSaving = ref(false)

function resetSpecForm() {
  specForm.editingId = null
  specForm.category = specCategoryFilter.value || categories.value[0]?.code || ''
  specForm.name = ''
  specForm.unit = ''
}

function startEditSpecField(field) {
  clearFeedback()
  specForm.editingId = field.field_id
  specForm.category = field.category
  specForm.name = field.name
  specForm.unit = field.unit ?? ''
}

async function handleSpecCategoryFilterChange() {
  clearFeedback()
  try {
    await loadSpecFields()
    if (!specForm.editingId && specCategoryFilter.value) {
      specForm.category = specCategoryFilter.value
    }
  } catch (e) {
    actionError.value = errorMessage(e)
  }
}

async function submitSpecField() {
  clearFeedback()
  const name = specForm.name.trim()
  const unit = specForm.unit.trim() || null
  if (!specForm.editingId && !specForm.category) {
    actionError.value = '請選擇分類'
    return
  }
  if (!name) {
    actionError.value = '請輸入規格名稱'
    return
  }
  specSaving.value = true
  try {
    if (specForm.editingId) {
      await updateAdminSpecField(specForm.editingId, { name, unit })
      notice.value = `已更新規格欄位「${name}」`
    } else {
      await createAdminSpecField({ category: specForm.category, name, unit })
      notice.value = `已新增規格欄位「${name}」`
    }
    resetSpecForm()
    await Promise.all([loadSpecFields(), loadCategories()])
  } catch (e) {
    actionError.value = errorMessage(e)
  } finally {
    specSaving.value = false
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
    if (specForm.editingId === field.field_id) resetSpecForm()
    notice.value = `已刪除規格欄位「${field.name}」`
    await Promise.all([loadSpecFields(), loadCategories()])
  } catch (e) {
    actionError.value = errorMessage(e)
  } finally {
    busyKey.value = null
  }
}

onMounted(async () => {
  await loadAll()
  if (!specForm.category && categories.value.length) {
    specForm.category = categories.value[0].code
  }
})
</script>

<template>
  <section class="p-6">
    <div>
      <h2 class="text-xl font-bold text-ink">分類、品牌與規格欄位維護</h2>
      <p class="mt-1 text-sm text-muted">管理商品分類樹、品牌清單與各分類的規格屬性欄位（PCS-F-003、PCS-F-006）</p>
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
    <div v-else-if="activeTab === 'categories'" class="mt-5 space-y-5">
      <form
        class="rounded-lg border border-line bg-white p-4"
        @submit.prevent="submitCategory"
      >
        <h3 class="text-sm font-bold text-ink">
          {{ catForm.editingCode ? `編輯分類：${catForm.editingCode}` : '新增分類' }}
        </h3>
        <div class="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label for="cat-code" class="block text-xs font-medium text-muted">分類代碼</label>
            <input
              id="cat-code"
              v-model="catForm.code"
              type="text"
              maxlength="50"
              placeholder="例如 ssd"
              :disabled="Boolean(catForm.editingCode)"
              class="mt-1 h-9 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary disabled:bg-page disabled:text-muted"
            />
          </div>
          <div>
            <label for="cat-name" class="block text-xs font-medium text-muted">分類名稱</label>
            <input
              id="cat-name"
              v-model="catForm.name"
              type="text"
              maxlength="100"
              placeholder="例如 SSD 固態硬碟"
              class="mt-1 h-9 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            />
          </div>
          <div>
            <label for="cat-parent" class="block text-xs font-medium text-muted">上層分類</label>
            <select
              id="cat-parent"
              v-model="catForm.parent_code"
              class="mt-1 h-9 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            >
              <option value="">（無／頂層分類）</option>
              <option
                v-for="c in categories"
                :key="c.code"
                :value="c.code"
                :disabled="c.code === catForm.editingCode"
              >
                {{ c.name }} ({{ c.code }})
              </option>
            </select>
          </div>
          <div>
            <label for="cat-sort" class="block text-xs font-medium text-muted">排序值</label>
            <input
              id="cat-sort"
              v-model.number="catForm.sort_order"
              type="number"
              class="mt-1 h-9 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            />
          </div>
        </div>
        <div class="mt-3 flex items-center gap-2">
          <button
            type="submit"
            :disabled="catSaving"
            class="h-9 cursor-pointer rounded-md bg-ink px-4 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
          >
            {{ catForm.editingCode ? '儲存分類' : '新增分類' }}
          </button>
          <button
            v-if="catForm.editingCode"
            type="button"
            class="h-9 cursor-pointer rounded-md border border-line-strong bg-white px-3 text-sm text-body hover:bg-page"
            @click="resetCatForm"
          >
            取消編輯
          </button>
        </div>
      </form>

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
            <tr v-for="c in categories" :key="c.code" class="hover:bg-page/60">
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
                    @click="startEditCategory(c)"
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
      </div>
    </div>

    <!-- 頁籤 2：品牌維護 -->
    <div v-else-if="activeTab === 'brands'" class="mt-5 space-y-5">
      <form
        class="flex flex-wrap items-end gap-3 rounded-lg border border-line bg-white p-4"
        @submit.prevent="submitCreateBrand"
      >
        <div class="min-w-[240px] flex-1">
          <label for="new-brand-name" class="block text-xs font-medium text-muted">新增品牌名稱</label>
          <input
            id="new-brand-name"
            v-model="newBrandName"
            type="text"
            maxlength="100"
            placeholder="例如 NVIDIA"
            class="mt-1 h-9 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
          />
        </div>
        <button
          type="submit"
          :disabled="brandSaving"
          class="h-9 cursor-pointer rounded-md bg-ink px-4 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
        >
          新增品牌
        </button>
      </form>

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
            <tr v-for="b in brands" :key="b.name" class="hover:bg-page/60">
              <td class="px-4 py-3 font-medium text-ink">
                <div v-if="renamingBrand === b.name" class="flex items-center gap-2">
                  <input
                    v-model="renameDraft"
                    type="text"
                    maxlength="100"
                    aria-label="新品牌名稱"
                    class="h-8 w-56 rounded border border-line-strong bg-white px-2.5 text-sm text-ink outline-none focus:border-primary"
                  />
                  <button
                    type="button"
                    class="cursor-pointer rounded bg-ink px-2.5 py-1 text-xs text-white hover:opacity-90"
                    :disabled="busyKey === `brand:${b.name}`"
                    @click="submitRenameBrand(b.name)"
                  >
                    確認更名
                  </button>
                  <button
                    type="button"
                    class="cursor-pointer rounded border border-line-strong bg-white px-2.5 py-1 text-xs text-body hover:bg-page"
                    @click="cancelRenameBrand"
                  >
                    取消
                  </button>
                </div>
                <span v-else>{{ b.name }}</span>
              </td>
              <td class="px-4 py-3 text-right text-body">{{ b.product_count }}</td>
              <td class="px-4 py-3 text-right">
                <div class="inline-flex items-center gap-2">
                  <button
                    type="button"
                    class="cursor-pointer rounded border border-line-strong bg-white px-2.5 py-1 text-xs text-ink hover:bg-page"
                    @click="startRenameBrand(b)"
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
      </div>
    </div>

    <!-- 頁籤 3：規格欄位維護 -->
    <div v-else class="mt-5 space-y-5">
      <div class="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-white p-4">
        <label for="spec-filter-cat" class="text-sm font-medium text-ink">依分類篩選</label>
        <select
          id="spec-filter-cat"
          v-model="specCategoryFilter"
          class="h-9 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
          @change="handleSpecCategoryFilterChange"
        >
          <option value="">全部分類</option>
          <option v-for="c in categories" :key="c.code" :value="c.code">{{ c.name }} ({{ c.code }})</option>
        </select>
      </div>

      <form
        class="rounded-lg border border-line bg-white p-4"
        @submit.prevent="submitSpecField"
      >
        <h3 class="text-sm font-bold text-ink">
          {{ specForm.editingId ? `編輯規格欄位 #${specForm.editingId}` : '新增規格欄位' }}
        </h3>
        <div class="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label for="spec-cat" class="block text-xs font-medium text-muted">所屬分類</label>
            <select
              id="spec-cat"
              v-model="specForm.category"
              :disabled="Boolean(specForm.editingId)"
              class="mt-1 h-9 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary disabled:bg-page disabled:text-muted"
            >
              <option value="" disabled>請選擇分類</option>
              <option v-for="c in categories" :key="c.code" :value="c.code">{{ c.name }} ({{ c.code }})</option>
            </select>
          </div>
          <div>
            <label for="spec-name" class="block text-xs font-medium text-muted">規格名稱</label>
            <input
              id="spec-name"
              v-model="specForm.name"
              type="text"
              maxlength="100"
              placeholder="例如 腳位、核心數"
              class="mt-1 h-9 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            />
          </div>
          <div>
            <label for="spec-unit" class="block text-xs font-medium text-muted">單位（選填）</label>
            <input
              id="spec-unit"
              v-model="specForm.unit"
              type="text"
              maxlength="20"
              placeholder="例如 GHz、GB、W"
              class="mt-1 h-9 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            />
          </div>
        </div>
        <div class="mt-3 flex items-center gap-2">
          <button
            type="submit"
            :disabled="specSaving"
            class="h-9 cursor-pointer rounded-md bg-ink px-4 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
          >
            {{ specForm.editingId ? '儲存規格欄位' : '新增規格欄位' }}
          </button>
          <button
            v-if="specForm.editingId"
            type="button"
            class="h-9 cursor-pointer rounded-md border border-line-strong bg-white px-3 text-sm text-body hover:bg-page"
            @click="resetSpecForm"
          >
            取消編輯
          </button>
        </div>
      </form>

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
            <tr v-for="f in specFields" :key="f.field_id" class="hover:bg-page/60">
              <td class="px-4 py-3 text-body">{{ f.category_name }} <span class="text-xs text-muted">({{ f.category }})</span></td>
              <td class="px-4 py-3 font-medium text-ink">{{ f.name }}</td>
              <td class="px-4 py-3 text-muted">{{ f.unit || '—' }}</td>
              <td class="px-4 py-3 text-right text-body">{{ f.value_count }}</td>
              <td class="px-4 py-3 text-right">
                <div class="inline-flex items-center gap-2">
                  <button
                    type="button"
                    class="cursor-pointer rounded border border-line-strong bg-white px-2.5 py-1 text-xs text-ink hover:bg-page"
                    @click="startEditSpecField(f)"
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
      </div>
      <p v-else class="rounded-lg border border-line bg-white py-10 text-center text-sm text-muted">
        此分類目前沒有規格欄位
      </p>
    </div>
  </section>
</template>
