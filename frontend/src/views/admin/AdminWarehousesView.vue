<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import {
  createAdminWarehouse,
  deleteAdminWarehouse,
  fetchAdminWarehouses,
  patchAdminWarehouse,
  updateAdminWarehouse,
} from '@/api/adminWms'
import { errorMessage } from '@/api/client'

const warehouses = ref([])
const loading = ref(false)
const error = ref(null)
const notice = ref('')
const actionError = ref('')
const busyId = ref(null)

const filters = reactive({
  keyword: '',
  status: '',
})

const modalOpen = ref(false)
const editingWarehouse = ref(null)
const saving = ref(false)
const modalError = ref('')

const form = reactive({
  name: '',
  address: '',
  phone: '',
  email: '',
  status: 'active',
})

const hasFilters = computed(() => Boolean(filters.keyword.trim() || filters.status))

async function load() {
  loading.value = true
  error.value = null
  try {
    const res = await fetchAdminWarehouses({
      keyword: filters.keyword.trim() || undefined,
      status: filters.status || undefined,
    })
    warehouses.value = res.warehouses
  } catch (e) {
    error.value = e
  } finally {
    loading.value = false
  }
}

function resetFilters() {
  filters.keyword = ''
  filters.status = ''
  load()
}

function openCreate() {
  editingWarehouse.value = null
  form.name = ''
  form.address = ''
  form.phone = ''
  form.email = ''
  form.status = 'active'
  modalError.value = ''
  modalOpen.value = true
}

function openEdit(wh) {
  editingWarehouse.value = wh
  form.name = wh.name ?? ''
  form.address = wh.address ?? ''
  form.phone = wh.phone ?? ''
  form.email = wh.email ?? ''
  form.status = wh.status ?? 'active'
  modalError.value = ''
  modalOpen.value = true
}

function closeModal() {
  if (saving.value) return
  modalOpen.value = false
}

async function handleSave() {
  modalError.value = ''
  if (!form.name.trim()) {
    modalError.value = '請輸入倉庫名稱'
    return
  }

  saving.value = true
  notice.value = ''
  actionError.value = ''
  const payload = {
    name: form.name.trim(),
    address: form.address.trim() || null,
    phone: form.phone.trim() || null,
    email: form.email.trim() || null,
    status: form.status,
  }

  try {
    if (editingWarehouse.value) {
      await updateAdminWarehouse(editingWarehouse.value.storeid, payload)
      notice.value = `已更新倉庫「${payload.name}」`
    } else {
      await createAdminWarehouse(payload)
      notice.value = `已新增倉庫「${payload.name}」`
    }
    modalOpen.value = false
    await load()
  } catch (e) {
    modalError.value = errorMessage(e)
  } finally {
    saving.value = false
  }
}

async function toggleStatus(wh) {
  const nextStatus = wh.status === 'active' ? 'disabled' : 'active'
  busyId.value = wh.storeid
  notice.value = ''
  actionError.value = ''
  try {
    const updated = await patchAdminWarehouse(wh.storeid, { status: nextStatus })
    const idx = warehouses.value.findIndex((item) => item.storeid === wh.storeid)
    if (idx !== -1) warehouses.value[idx] = updated
    notice.value =
      nextStatus === 'active' ? `已啟用倉庫「${wh.name}」` : `已停用倉庫「${wh.name}」`
  } catch (e) {
    actionError.value = errorMessage(e)
  } finally {
    busyId.value = null
  }
}

async function handleDelete(wh) {
  if (!window.confirm(`確定要刪除「${wh.name}」嗎？若已有庫存或交易紀錄將無法刪除，須改用停用。`)) return
  busyId.value = wh.storeid
  notice.value = ''
  actionError.value = ''
  try {
    const res = await deleteAdminWarehouse(wh.storeid)
    notice.value = res.message || `已刪除倉庫「${wh.name}」`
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
        <h2 class="text-xl font-bold text-ink">倉庫資料管理</h2>
        <p class="mt-1 text-sm text-muted">
          <template v-if="loading">載入中…</template>
          <template v-else-if="!error">共 {{ warehouses.length }} 座倉庫（有庫存或交易紀錄之倉庫僅可停用，不可刪除）</template>
        </p>
      </div>
      <button
        type="button"
        class="h-10 cursor-pointer rounded-md bg-ink px-4 text-sm font-medium text-white hover:opacity-90"
        @click="openCreate"
      >
        + 新增倉庫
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
        placeholder="搜尋倉庫名稱、地址、電話、Email"
        aria-label="搜尋倉庫"
        class="h-10 min-w-[220px] flex-1 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
      />
      <select
        v-model="filters.status"
        aria-label="篩選倉庫狀態"
        class="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
        @change="load"
      >
        <option value="">全部狀態</option>
        <option value="active">啟用中</option>
        <option value="disabled">已停用</option>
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

    <!-- 錯誤狀態 -->
    <div
      v-if="error"
      role="alert"
      class="mt-6 rounded-lg border border-line bg-white py-12 text-center text-sm text-muted"
    >
      <p>{{ errorMessage(error) }}</p>
      <button type="button" class="mt-3 cursor-pointer text-ink underline" @click="load">重新載入</button>
    </div>

    <!-- 倉庫表格 -->
    <div v-else-if="warehouses.length" class="mt-5 overflow-x-auto rounded-lg border border-line bg-white">
      <table class="w-full min-w-[820px] border-collapse text-left text-sm">
        <thead class="border-b border-line bg-page text-xs font-semibold text-muted">
          <tr>
            <th class="px-4 py-3">編號 / 名稱</th>
            <th class="px-4 py-3">地址與聯絡方式</th>
            <th class="px-4 py-3 text-right">在庫 SKU</th>
            <th class="px-4 py-3 text-right">現有 / 預扣 / 可售</th>
            <th class="px-4 py-3 text-right">指派人數</th>
            <th class="px-4 py-3">狀態</th>
            <th class="px-4 py-3 text-right">操作</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-line">
          <tr v-for="wh in warehouses" :key="wh.storeid" class="hover:bg-page/60">
            <td class="px-4 py-3">
              <p class="font-medium text-ink">{{ wh.name }}</p>
              <p class="text-xs text-muted">倉庫編號 #{{ wh.storeid }}</p>
            </td>
            <td class="px-4 py-3">
              <p class="text-ink">{{ wh.address || '—' }}</p>
              <p class="text-xs text-muted">
                <span>{{ wh.phone || '無電話' }}</span>
                <span v-if="wh.email"> · {{ wh.email }}</span>
              </p>
            </td>
            <td class="px-4 py-3 text-right text-body">{{ wh.sku_count.toLocaleString('zh-TW') }}</td>
            <td class="px-4 py-3 text-right text-body">
              {{ wh.total_on_hand.toLocaleString('zh-TW') }} /
              {{ wh.total_reserved.toLocaleString('zh-TW') }} /
              <span class="font-medium text-ink">{{ wh.total_available.toLocaleString('zh-TW') }}</span>
            </td>
            <td class="px-4 py-3 text-right text-body">{{ wh.staff_count }}</td>
            <td class="px-4 py-3">
              <span
                class="inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium"
                :class="
                  wh.status === 'active'
                    ? 'bg-emerald-50 text-stock'
                    : 'bg-gray-100 text-muted'
                "
              >
                {{ wh.status === 'active' ? '啟用中' : '已停用' }}
              </span>
            </td>
            <td class="px-4 py-3 text-right">
              <div class="inline-flex items-center gap-2">
                <button
                  type="button"
                  class="cursor-pointer rounded border border-line-strong bg-white px-2.5 py-1 text-xs text-ink hover:bg-page"
                  :disabled="busyId === wh.storeid"
                  @click="openEdit(wh)"
                >
                  編輯
                </button>
                <button
                  type="button"
                  class="cursor-pointer rounded border border-line-strong bg-white px-2.5 py-1 text-xs text-body hover:bg-page disabled:opacity-50"
                  :disabled="busyId === wh.storeid"
                  @click="toggleStatus(wh)"
                >
                  {{ wh.status === 'active' ? '停用' : '啟用' }}
                </button>
                <button
                  type="button"
                  class="cursor-pointer rounded border border-red-200 bg-white px-2.5 py-1 text-xs text-red-600 hover:bg-red-50 disabled:opacity-50"
                  :disabled="busyId === wh.storeid"
                  @click="handleDelete(wh)"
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
      沒有符合條件的倉庫
    </p>

    <!-- 新增／編輯倉庫 Modal -->
    <div
      v-if="modalOpen"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      :aria-label="editingWarehouse ? '編輯倉庫資料' : '新增倉庫'"
    >
      <div class="w-full max-w-lg rounded-lg border border-line bg-white p-6 shadow-xl">
        <div class="flex items-center justify-between">
          <h3 class="text-lg font-bold text-ink">
            {{ editingWarehouse ? `編輯倉庫 #${editingWarehouse.storeid}` : '新增倉庫' }}
          </h3>
          <button
            type="button"
            aria-label="關閉視窗"
            title="關閉"
            class="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-muted transition-colors hover:bg-page hover:text-ink"
            @click="closeModal"
          >
            <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        </div>

        <form class="mt-4 space-y-4" @submit.prevent="handleSave">
          <div>
            <label class="block text-sm font-medium text-ink" for="wh-name">倉庫名稱 *</label>
            <input
              id="wh-name"
              v-model="form.name"
              type="text"
              maxlength="100"
              required
              placeholder="例如：新竹物流中心"
              class="mt-1 h-10 w-full rounded-md border border-line-strong px-3 text-sm text-ink outline-none focus:border-primary"
            />
          </div>

          <div>
            <label class="block text-sm font-medium text-ink" for="wh-address">地址</label>
            <input
              id="wh-address"
              v-model="form.address"
              type="text"
              maxlength="255"
              placeholder="完整倉庫地址"
              class="mt-1 h-10 w-full rounded-md border border-line-strong px-3 text-sm text-ink outline-none focus:border-primary"
            />
          </div>

          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label class="block text-sm font-medium text-ink" for="wh-phone">聯絡電話</label>
              <input
                id="wh-phone"
                v-model="form.phone"
                type="text"
                maxlength="30"
                placeholder="02-2299-0000"
                class="mt-1 h-10 w-full rounded-md border border-line-strong px-3 text-sm text-ink outline-none focus:border-primary"
              />
            </div>
            <div>
              <label class="block text-sm font-medium text-ink" for="wh-email">Email</label>
              <input
                id="wh-email"
                v-model="form.email"
                type="email"
                maxlength="255"
                placeholder="wh@sarya.local"
                class="mt-1 h-10 w-full rounded-md border border-line-strong px-3 text-sm text-ink outline-none focus:border-primary"
              />
            </div>
          </div>

          <div>
            <label class="block text-sm font-medium text-ink" for="wh-status">狀態</label>
            <select
              id="wh-status"
              v-model="form.status"
              class="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            >
              <option value="active">啟用中</option>
              <option value="disabled">已停用</option>
            </select>
          </div>

          <p v-if="modalError" role="alert" class="rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">
            {{ modalError }}
          </p>

          <div class="flex justify-end gap-2 pt-2">
            <button
              type="button"
              class="h-10 cursor-pointer rounded-md border border-line-strong bg-white px-4 text-sm text-body hover:bg-page"
              :disabled="saving"
              @click="closeModal"
            >
              取消
            </button>
            <button
              type="submit"
              class="h-10 cursor-pointer rounded-md bg-primary px-4 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
              :disabled="saving"
            >
              {{ saving ? '儲存中…' : '儲存' }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </section>
</template>
