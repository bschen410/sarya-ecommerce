<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import {
  assignInventoryBin,
  createAdminStorageBin,
  deleteAdminStorageBin,
  fetchAdminStorageBins,
  updateAdminStorageBin,
} from '@/api/adminStorageBins'
import { fetchAdminInventory } from '@/api/adminWms'
import { errorMessage } from '@/api/client'
import TablePagination from '@/components/TablePagination.vue'
import { usePagination } from '@/composables/usePagination'

const activeTab = ref('bins') // 'bins' | 'assign'

const scope = ref({ is_admin: false, storeid: null })
const warehouses = ref([])

// 儲位維護狀態
const bins = ref([])
const binsPagination = usePagination(bins)
const loading = ref(false)
const error = ref(null)
const notice = ref('')
const actionError = ref('')

const filters = reactive({
  storeid: '',
  keyword: '',
})

const createForm = reactive({
  storeid: '',
  zone: '',
  row_no: '',
  level: '',
})
const creating = ref(false)

// 行內編輯狀態
const editingBinId = ref(null)
const editForm = reactive({
  zone: '',
  row_no: '',
  level: '',
})
const savingEdit = ref(false)
const deletingBinId = ref(null)

// 庫存儲位指派狀態
const inventoryItems = ref([])
const assignPagination = usePagination(inventoryItems)
const allBinsByStore = ref({})
const assignLoading = ref(false)
const assignError = ref(null)
const assignNotice = ref('')
const assignActionError = ref('')
const savingInventoryKey = ref('')

const assignFilters = reactive({
  storeid: '',
  keyword: '',
})

const assignedWarehouseName = computed(() => {
  if (scope.value.is_admin || !warehouses.value.length) return ''
  return warehouses.value[0]?.name ?? `倉庫 #${scope.value.storeid}`
})

const hasBinFilters = computed(() => Boolean(filters.storeid || filters.keyword.trim()))
const hasAssignFilters = computed(() => Boolean(assignFilters.storeid || assignFilters.keyword.trim()))

function clearMessages() {
  notice.value = ''
  actionError.value = ''
}

function clearAssignMessages() {
  assignNotice.value = ''
  assignActionError.value = ''
}

function groupBinsByStore(list) {
  const map = {}
  for (const bin of list) {
    if (!map[bin.storeid]) map[bin.storeid] = []
    map[bin.storeid].push(bin)
  }
  return map
}

async function loadBins() {
  loading.value = true
  error.value = null
  try {
    const res = await fetchAdminStorageBins({
      storeid: scope.value.is_admin && filters.storeid ? filters.storeid : undefined,
      keyword: filters.keyword.trim() || undefined,
    })
    scope.value = res.scope
    warehouses.value = res.warehouses
    bins.value = res.bins
    if (!createForm.storeid && res.warehouses.length) {
      createForm.storeid = String(res.scope.is_admin ? res.warehouses[0].storeid : res.scope.storeid)
    }
  } catch (e) {
    error.value = e
  } finally {
    loading.value = false
  }
}

async function loadAssignData() {
  assignLoading.value = true
  assignError.value = null
  try {
    const selectedStoreid =
      scope.value.is_admin && assignFilters.storeid ? assignFilters.storeid : undefined
    const [invRes, binRes] = await Promise.all([
      fetchAdminInventory({
        storeid: selectedStoreid,
        keyword: assignFilters.keyword.trim() || undefined,
      }),
      fetchAdminStorageBins({
        storeid: selectedStoreid,
      }),
    ])
    scope.value = invRes.scope
    warehouses.value = invRes.warehouses
    inventoryItems.value = invRes.items
    allBinsByStore.value = groupBinsByStore(binRes.bins)
  } catch (e) {
    assignError.value = e
  } finally {
    assignLoading.value = false
  }
}

function switchTab(tab) {
  if (activeTab.value === tab) return
  activeTab.value = tab
  if (tab === 'assign') {
    clearAssignMessages()
    loadAssignData()
  } else {
    clearMessages()
    loadBins()
  }
}

function resetFilters() {
  filters.storeid = ''
  filters.keyword = ''
  loadBins()
}

function resetAssignFilters() {
  assignFilters.storeid = ''
  assignFilters.keyword = ''
  loadAssignData()
}

async function handleCreateBin() {
  clearMessages()
  const zone = createForm.zone.trim()
  const rowNo = createForm.row_no.trim()
  const level = createForm.level.trim()

  if (!zone || !rowNo || !level) {
    actionError.value = '請完整填寫區域、排號與層號'
    return
  }

  creating.value = true
  try {
    const payload = {
      zone,
      row_no: rowNo,
      level,
    }
    if (scope.value.is_admin) {
      payload.storeid = Number(createForm.storeid)
    }
    const created = await createAdminStorageBin(payload)
    createForm.zone = ''
    createForm.row_no = ''
    createForm.level = ''
    notice.value = `已新增儲位 ${created.code}（${created.warehouse_name}）`
    await loadBins()
  } catch (e) {
    actionError.value = errorMessage(e)
  } finally {
    creating.value = false
  }
}

function startEdit(bin) {
  clearMessages()
  editingBinId.value = bin.bin_id
  editForm.zone = bin.zone
  editForm.row_no = bin.row_no
  editForm.level = bin.level
}

function cancelEdit() {
  editingBinId.value = null
}

async function saveEdit(binId) {
  clearMessages()
  const zone = editForm.zone.trim()
  const rowNo = editForm.row_no.trim()
  const level = editForm.level.trim()
  if (!zone || !rowNo || !level) {
    actionError.value = '區域、排號與層號不可為空'
    return
  }

  savingEdit.value = true
  try {
    const updated = await updateAdminStorageBin(binId, {
      zone,
      row_no: rowNo,
      level,
    })
    editingBinId.value = null
    notice.value = `已更新儲位為 ${updated.code}`
    await loadBins()
  } catch (e) {
    actionError.value = errorMessage(e)
  } finally {
    savingEdit.value = false
  }
}

async function handleDeleteBin(bin) {
  clearMessages()
  deletingBinId.value = bin.bin_id
  try {
    await deleteAdminStorageBin(bin.bin_id)
    notice.value = `已刪除儲位 ${bin.code}`
    if (editingBinId.value === bin.bin_id) editingBinId.value = null
    await loadBins()
  } catch (e) {
    actionError.value = errorMessage(e)
  } finally {
    deletingBinId.value = null
  }
}

async function handleAssignChange(row, rawValue) {
  clearAssignMessages()
  const key = `${row.storeid}-${row.productid}`
  const nextBinId = rawValue === '' ? null : Number(rawValue)
  savingInventoryKey.value = key
  try {
    const updated = await assignInventoryBin({
      storeid: row.storeid,
      productid: row.productid,
      bin_id: nextBinId,
    })
    row.bin_id = updated.bin_id
    row.bin_code = updated.bin_code
    assignNotice.value = updated.bin_code
      ? `已將「${row.product_name}」綁定至儲位 ${updated.bin_code}`
      : `已解除「${row.product_name}」的儲位綁定`
  } catch (e) {
    assignActionError.value = errorMessage(e)
    await loadAssignData()
  } finally {
    savingInventoryKey.value = ''
  }
}

onMounted(loadBins)
</script>

<template>
  <section class="p-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h2 class="text-xl font-bold text-ink">儲位維護</h2>
        <p class="mt-1 text-sm text-muted">
          <template v-if="scope.is_admin">系統管理員模式：可維護各倉庫儲位編碼與商品庫存儲位綁定</template>
          <template v-else-if="assignedWarehouseName">
            所屬倉庫：{{ assignedWarehouseName }}（僅限維護所屬倉庫儲位與庫存綁定）
          </template>
          <template v-else>管理倉庫區、排、層儲位編碼並指派商品存放儲位</template>
        </p>
      </div>

      <div
        class="inline-flex rounded-md border border-line-strong bg-page p-0.5"
        role="tablist"
        aria-label="儲位維護功能分頁"
      >
        <button
          type="button"
          role="tab"
          :aria-selected="activeTab === 'bins'"
          class="cursor-pointer rounded px-4 py-1.5 text-sm font-medium transition-colors"
          :class="activeTab === 'bins' ? 'bg-primary text-white shadow-xs' : 'text-body hover:text-ink'"
          @click="switchTab('bins')"
        >
          儲位列表與維護
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="activeTab === 'assign'"
          class="cursor-pointer rounded px-4 py-1.5 text-sm font-medium transition-colors"
          :class="activeTab === 'assign' ? 'bg-primary text-white shadow-xs' : 'text-body hover:text-ink'"
          @click="switchTab('assign')"
        >
          庫存儲位指派
        </button>
      </div>
    </div>

    <!-- Tab 1：儲位列表與維護 -->
    <template v-if="activeTab === 'bins'">
      <!-- 新增儲位表單 -->
      <form
        class="mt-5 rounded-lg border border-line bg-white p-4"
        aria-label="新增儲位表單"
        @submit.prevent="handleCreateBin"
      >
        <h3 class="text-sm font-semibold text-ink">新增儲位</h3>
        <div class="mt-3 flex flex-wrap items-end gap-3">
          <div v-if="scope.is_admin" class="min-w-[160px]">
            <label for="create-storeid" class="block text-xs font-medium text-muted">倉庫</label>
            <select
              id="create-storeid"
              v-model="createForm.storeid"
              class="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            >
              <option v-for="wh in warehouses" :key="wh.storeid" :value="String(wh.storeid)">
                {{ wh.name }}{{ wh.status === 'disabled' ? '（已停用）' : '' }}
              </option>
            </select>
          </div>

          <div class="w-28">
            <label for="create-zone" class="block text-xs font-medium text-muted">區（zone）</label>
            <input
              id="create-zone"
              v-model="createForm.zone"
              type="text"
              maxlength="10"
              placeholder="如 A"
              class="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            />
          </div>

          <div class="w-28">
            <label for="create-row-no" class="block text-xs font-medium text-muted">排（row_no）</label>
            <input
              id="create-row-no"
              v-model="createForm.row_no"
              type="text"
              maxlength="10"
              placeholder="如 1"
              class="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            />
          </div>

          <div class="w-28">
            <label for="create-level" class="block text-xs font-medium text-muted">層（level）</label>
            <input
              id="create-level"
              v-model="createForm.level"
              type="text"
              maxlength="10"
              placeholder="如 1"
              class="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            />
          </div>

          <button
            type="submit"
            :disabled="creating"
            class="h-10 cursor-pointer rounded-md bg-primary px-4 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {{ creating ? '新增中…' : '新增儲位' }}
          </button>
        </div>
      </form>

      <p
        v-if="notice"
        role="status"
        class="mt-4 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800"
      >
        {{ notice }}
      </p>
      <p
        v-if="actionError"
        role="alert"
        class="mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700"
      >
        {{ actionError }}
      </p>

      <!-- 篩選列 -->
      <form
        class="mt-5 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-white p-4"
        @submit.prevent="loadBins"
      >
        <input
          v-model="filters.keyword"
          type="search"
          placeholder="搜尋儲位碼（如 A-1-1）或區 / 排 / 層"
          aria-label="搜尋儲位"
          class="h-10 min-w-[220px] flex-1 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
        />
        <select
          v-if="scope.is_admin"
          v-model="filters.storeid"
          aria-label="篩選倉庫"
          class="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
          @change="loadBins"
        >
          <option value="">全部倉庫</option>
          <option v-for="wh in warehouses" :key="wh.storeid" :value="String(wh.storeid)">
            {{ wh.name }}{{ wh.status === 'disabled' ? '（已停用）' : '' }}
          </option>
        </select>

        <button
          type="submit"
          class="h-10 cursor-pointer rounded-md bg-primary px-4 text-sm font-medium text-white hover:opacity-90"
        >
          查詢
        </button>
        <button
          v-if="hasBinFilters"
          type="button"
          class="h-10 cursor-pointer rounded-md border border-line-strong bg-white px-3 text-sm text-body hover:bg-page"
          @click="resetFilters"
        >
          清除條件
        </button>
      </form>

      <div
        v-if="error"
        role="alert"
        class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted"
      >
        <p>{{ errorMessage(error) }}</p>
        <button type="button" class="mt-3 cursor-pointer text-ink underline" @click="loadBins">重新載入</button>
      </div>

      <div v-else-if="bins.length" class="mt-5 overflow-x-auto rounded-lg border border-line bg-white">
        <table class="w-full min-w-[720px] border-collapse text-left text-sm">
          <thead class="border-b border-line bg-page text-xs font-semibold text-muted">
            <tr>
              <th class="px-4 py-3">儲位碼</th>
              <th class="px-4 py-3">所屬倉庫</th>
              <th class="px-4 py-3">區 / 排 / 層</th>
              <th class="px-4 py-3 text-right">已綁定商品數</th>
              <th class="px-4 py-3 text-right">操作</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-line">
            <tr v-for="bin in binsPagination.paginatedItems.value" :key="bin.bin_id" class="hover:bg-page/60">
              <td class="px-4 py-3 font-mono font-semibold text-ink">{{ bin.code }}</td>
              <td class="px-4 py-3 text-body">
                {{ bin.warehouse_name }}
                <span
                  v-if="bin.warehouse_status === 'disabled'"
                  class="ml-1 rounded bg-gray-100 px-1.5 py-0.5 text-[11px] text-muted"
                >
                  已停用
                </span>
              </td>
              <td class="px-4 py-3">
                <div v-if="editingBinId === bin.bin_id" class="flex flex-wrap items-center gap-2">
                  <input
                    v-model="editForm.zone"
                    type="text"
                    maxlength="10"
                    aria-label="編輯區域"
                    class="h-8 w-16 rounded border border-line-strong px-2 text-xs text-ink"
                  />
                  <input
                    v-model="editForm.row_no"
                    type="text"
                    maxlength="10"
                    aria-label="編輯排號"
                    class="h-8 w-16 rounded border border-line-strong px-2 text-xs text-ink"
                  />
                  <input
                    v-model="editForm.level"
                    type="text"
                    maxlength="10"
                    aria-label="編輯層號"
                    class="h-8 w-16 rounded border border-line-strong px-2 text-xs text-ink"
                  />
                </div>
                <span v-else class="text-body">
                  {{ bin.zone }} 區 · {{ bin.row_no }} 排 · {{ bin.level }} 層
                </span>
              </td>
              <td class="px-4 py-3 text-right">
                <span
                  class="inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium"
                  :class="bin.assigned_count > 0 ? 'bg-sky-50 text-sky-700' : 'bg-page text-muted'"
                >
                  {{ bin.assigned_count }}
                </span>
              </td>
              <td class="px-4 py-3 text-right">
                <div v-if="editingBinId === bin.bin_id" class="inline-flex items-center gap-2">
                  <button
                    type="button"
                    :disabled="savingEdit"
                    class="cursor-pointer rounded bg-primary px-2.5 py-1 text-xs font-medium text-white hover:opacity-90 disabled:opacity-60"
                    @click="saveEdit(bin.bin_id)"
                  >
                    儲存
                  </button>
                  <button
                    type="button"
                    class="cursor-pointer rounded border border-line-strong bg-white px-2.5 py-1 text-xs text-body hover:bg-page"
                    @click="cancelEdit"
                  >
                    取消
                  </button>
                </div>
                <div v-else class="inline-flex items-center gap-2">
                  <button
                    type="button"
                    class="cursor-pointer rounded border border-line-strong bg-white px-2.5 py-1 text-xs text-ink hover:bg-page"
                    @click="startEdit(bin)"
                  >
                    編輯
                  </button>
                  <button
                    type="button"
                    :disabled="deletingBinId === bin.bin_id"
                    class="cursor-pointer rounded border border-red-200 bg-white px-2.5 py-1 text-xs text-red-600 hover:bg-red-50 disabled:opacity-50"
                    @click="handleDeleteBin(bin)"
                  >
                    {{ deletingBinId === bin.bin_id ? '刪除中…' : '刪除' }}
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <TablePagination
          v-model:page="binsPagination.page.value"
          v-model:page-size="binsPagination.pageSize.value"
          :total="binsPagination.total.value"
        />
      </div>

      <p v-else-if="!loading" class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted">
        沒有符合條件的儲位資料
      </p>
    </template>

    <!-- Tab 2：庫存儲位指派 -->
    <template v-else>
      <p
        v-if="assignNotice"
        role="status"
        class="mt-4 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800"
      >
        {{ assignNotice }}
      </p>
      <p
        v-if="assignActionError"
        role="alert"
        class="mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700"
      >
        {{ assignActionError }}
      </p>

      <form
        class="mt-5 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-white p-4"
        @submit.prevent="loadAssignData"
      >
        <input
          v-model="assignFilters.keyword"
          type="search"
          placeholder="搜尋商品名稱、型號、品牌"
          aria-label="搜尋指派儲位商品"
          class="h-10 min-w-[220px] flex-1 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
        />
        <select
          v-if="scope.is_admin"
          v-model="assignFilters.storeid"
          aria-label="篩選指派倉庫"
          class="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
          @change="loadAssignData"
        >
          <option value="">全部倉庫</option>
          <option v-for="wh in warehouses" :key="wh.storeid" :value="String(wh.storeid)">
            {{ wh.name }}{{ wh.status === 'disabled' ? '（已停用）' : '' }}
          </option>
        </select>

        <button
          type="submit"
          class="h-10 cursor-pointer rounded-md bg-primary px-4 text-sm font-medium text-white hover:opacity-90"
        >
          查詢
        </button>
        <button
          v-if="hasAssignFilters"
          type="button"
          class="h-10 cursor-pointer rounded-md border border-line-strong bg-white px-3 text-sm text-body hover:bg-page"
          @click="resetAssignFilters"
        >
          清除條件
        </button>
      </form>

      <div
        v-if="assignError"
        role="alert"
        class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted"
      >
        <p>{{ errorMessage(assignError) }}</p>
        <button type="button" class="mt-3 cursor-pointer text-ink underline" @click="loadAssignData">重新載入</button>
      </div>

      <div v-else-if="inventoryItems.length" class="mt-5 overflow-x-auto rounded-lg border border-line bg-white">
        <table class="w-full min-w-[780px] border-collapse text-left text-sm">
          <thead class="border-b border-line bg-page text-xs font-semibold text-muted">
            <tr>
              <th class="px-4 py-3">商品</th>
              <th class="px-4 py-3">倉庫</th>
              <th class="px-4 py-3 text-right">現有 / 可售</th>
              <th class="px-4 py-3">目前儲位</th>
              <th class="px-4 py-3">指派儲位</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-line">
            <tr
              v-for="row in assignPagination.paginatedItems.value"
              :key="`${row.storeid}-${row.productid}`"
              class="hover:bg-page/60"
            >
              <td class="px-4 py-3">
                <p class="font-medium text-ink">{{ row.product_name }}</p>
                <p class="text-xs text-muted">{{ row.brand }} · {{ row.model || `#${row.productid}` }}</p>
              </td>
              <td class="px-4 py-3 text-body">{{ row.warehouse_name }}</td>
              <td class="px-4 py-3 text-right text-body">
                {{ row.on_hand_qty }} / <span class="font-semibold text-ink">{{ row.available_qty }}</span>
              </td>
              <td class="px-4 py-3 font-mono text-xs text-body">{{ row.bin_code || '未指定' }}</td>
              <td class="px-4 py-3">
                <div class="flex items-center gap-2">
                  <select
                    :value="row.bin_id === null ? '' : String(row.bin_id)"
                    :aria-label="`指派 ${row.product_name} 儲位`"
                    :disabled="savingInventoryKey === `${row.storeid}-${row.productid}`"
                    class="h-9 min-w-[160px] rounded-md border border-line-strong bg-white px-2.5 text-sm text-ink outline-none focus:border-primary disabled:opacity-60"
                    @change="handleAssignChange(row, $event.target.value)"
                  >
                    <option value="">未指定（解除綁定）</option>
                    <option
                      v-for="bin in allBinsByStore[row.storeid] || []"
                      :key="bin.bin_id"
                      :value="String(bin.bin_id)"
                    >
                      {{ bin.code }}
                    </option>
                  </select>
                  <span
                    v-if="savingInventoryKey === `${row.storeid}-${row.productid}`"
                    class="text-xs text-muted"
                  >
                    儲存中…
                  </span>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <TablePagination
          v-model:page="assignPagination.page.value"
          v-model:page-size="assignPagination.pageSize.value"
          :total="assignPagination.total.value"
        />
      </div>

      <p v-else-if="!assignLoading" class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted">
        沒有符合條件的商品庫存
      </p>
    </template>
  </section>
</template>
