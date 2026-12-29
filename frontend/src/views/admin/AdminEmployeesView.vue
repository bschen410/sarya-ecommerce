<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import {
  createAdminEmployee,
  fetchAdminEmployees,
  updateAdminEmployee,
  updateAdminEmployeeStatus,
} from '@/api/adminUsers'
import { errorMessage } from '@/api/client'
import FormField from '@/components/FormField.vue'
import PasswordField from '@/components/PasswordField.vue'
import { useAuthStore } from '@/stores/auth'
import { validateEmployee } from '@/utils/validators'

const auth = useAuthStore()

const employees = ref([])
const warehouses = ref([])
const loading = ref(false)
const error = ref(null)
const notice = ref('')
const actionError = ref('')
const busyId = ref(null)

const filters = reactive({
  keyword: '',
  role: '',
  status: '',
  storeid: '',
})

const modalOpen = ref(false)
const editingEmployee = ref(null)
const saving = ref(false)
const modalError = ref('')
const formTouched = ref(false)
const form = reactive({
  loginid: '',
  password: '',
  name: '',
  email: '',
  roles: [],
  storeid: '',
})

const ROLE_LABELS = {
  admin: { label: '系統管理員', badgeClass: 'bg-purple-50 text-purple-700' },
  sales: { label: '銷售人員', badgeClass: 'bg-sky-50 text-sky-700' },
  warehouse: { label: '倉管人員', badgeClass: 'bg-amber-50 text-amber-700' },
}

const STATUS_META = {
  active: { label: '啟用中', badgeClass: 'bg-emerald-50 text-stock' },
  disabled: { label: '已停用', badgeClass: 'bg-gray-100 text-muted' },
}

const hasFilters = computed(() => Boolean(filters.keyword.trim() || filters.role || filters.status || filters.storeid))
const formErrors = computed(() =>
  formTouched.value
    ? validateEmployee(form, {
        isEdit: Boolean(editingEmployee.value),
        isAdmin: Boolean(editingEmployee.value?.is_admin),
      })
    : {},
)

async function load() {
  loading.value = true
  error.value = null
  try {
    const res = await fetchAdminEmployees({
      keyword: filters.keyword.trim() || undefined,
      role: filters.role || undefined,
      status: filters.status || undefined,
      storeid: filters.storeid || undefined,
    })
    employees.value = res.employees ?? []
    warehouses.value = res.warehouses ?? []
  } catch (e) {
    error.value = e
  } finally {
    loading.value = false
  }
}

function resetFilters() {
  filters.keyword = ''
  filters.role = ''
  filters.status = ''
  filters.storeid = ''
  load()
}

function openCreate() {
  editingEmployee.value = null
  form.loginid = ''
  form.password = ''
  form.name = ''
  form.email = ''
  form.roles = ['sales']
  form.storeid = ''
  formTouched.value = false
  modalError.value = ''
  modalOpen.value = true
}

function openEdit(emp) {
  editingEmployee.value = emp
  form.loginid = emp.loginid
  form.password = ''
  form.name = emp.name
  form.email = emp.email
  form.roles = emp.roles.filter((r) => r === 'sales' || r === 'warehouse')
  form.storeid = emp.storeid ? String(emp.storeid) : ''
  formTouched.value = false
  modalError.value = ''
  modalOpen.value = true
}

function closeModal() {
  if (saving.value) return
  modalOpen.value = false
}

function toggleRole(role) {
  const idx = form.roles.indexOf(role)
  if (idx >= 0) {
    form.roles.splice(idx, 1)
  } else {
    form.roles.push(role)
  }
}

async function handleSubmit() {
  formTouched.value = true
  modalError.value = ''
  const errs = validateEmployee(form, {
    isEdit: Boolean(editingEmployee.value),
    isAdmin: Boolean(editingEmployee.value?.is_admin),
  })
  if (Object.values(errs).some(Boolean)) return

  saving.value = true
  notice.value = ''
  actionError.value = ''
  try {
    const storeid = form.storeid ? Number(form.storeid) : null
    if (editingEmployee.value) {
      await updateAdminEmployee(editingEmployee.value.user_id, {
        name: form.name.trim(),
        email: form.email.trim(),
        roles: [...form.roles],
        storeid,
      })
      notice.value = `已更新員工「${editingEmployee.value.loginid}」資料`
    } else {
      const created = await createAdminEmployee({
        loginid: form.loginid.trim(),
        password: form.password,
        name: form.name.trim(),
        email: form.email.trim(),
        roles: [...form.roles],
        storeid,
      })
      notice.value = `已建立員工帳號「${created.loginid}」`
    }
    modalOpen.value = false
    await load()
  } catch (e) {
    modalError.value = errorMessage(e)
  } finally {
    saving.value = false
  }
}

async function toggleStatus(emp) {
  const nextStatus = emp.status === 'active' ? 'disabled' : 'active'
  busyId.value = emp.user_id
  notice.value = ''
  actionError.value = ''
  try {
    await updateAdminEmployeeStatus(emp.user_id, nextStatus)
    notice.value = `已${nextStatus === 'disabled' ? '停用' : '啟用'}員工「${emp.loginid}」`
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
  <section class="space-y-5 p-6 text-ink">
    <header class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h2 class="text-xl font-bold text-ink">員工帳號管理</h2>
        <p class="mt-1 text-sm text-muted">建立與維護銷售、倉管員工帳號、角色與所屬倉庫；停用後立即生效。</p>
      </div>
      <div class="flex items-center gap-3">
        <span v-if="!loading && !error" class="text-sm text-muted">共 {{ employees.length }} 位員工</span>
        <button
          type="button"
          class="h-9 cursor-pointer rounded-md bg-ink px-4 text-sm font-medium text-white hover:opacity-90"
          @click="openCreate"
        >
          新增員工
        </button>
      </div>
    </header>

    <!-- 篩選列 -->
    <form
      class="flex flex-wrap items-center gap-3 rounded-[10px] border border-line bg-white p-4"
      @submit.prevent="load"
    >
      <input
        v-model="filters.keyword"
        type="search"
        placeholder="搜尋帳號、姓名或 Email"
        aria-label="搜尋員工"
        class="h-9 min-w-[200px] flex-1 rounded-md border border-line-strong px-3 text-sm outline-none focus:border-primary"
      />
      <select
        v-model="filters.role"
        aria-label="篩選角色"
        class="h-9 rounded-md border border-line-strong bg-white px-3 text-sm"
        @change="load"
      >
        <option value="">全部角色</option>
        <option value="admin">系統管理員</option>
        <option value="sales">銷售人員</option>
        <option value="warehouse">倉管人員</option>
      </select>
      <select
        v-model="filters.storeid"
        aria-label="篩選所屬倉庫"
        class="h-9 rounded-md border border-line-strong bg-white px-3 text-sm"
        @change="load"
      >
        <option value="">全部倉庫</option>
        <option v-for="w in warehouses" :key="w.storeid" :value="String(w.storeid)">{{ w.name }}</option>
      </select>
      <select
        v-model="filters.status"
        aria-label="篩選狀態"
        class="h-9 rounded-md border border-line-strong bg-white px-3 text-sm"
        @change="load"
      >
        <option value="">全部狀態</option>
        <option value="active">啟用中</option>
        <option value="disabled">已停用</option>
      </select>
      <button
        type="submit"
        class="h-9 cursor-pointer rounded-md border border-line-strong bg-white px-4 text-sm font-medium text-ink hover:bg-page"
      >
        查詢
      </button>
      <button
        v-if="hasFilters"
        type="button"
        class="h-9 cursor-pointer px-2 text-sm text-muted hover:text-ink"
        @click="resetFilters"
      >
        清除
      </button>
    </form>

    <p v-if="notice" role="status" class="rounded-md bg-emerald-50 px-4 py-2.5 text-sm text-stock">{{ notice }}</p>
    <p v-if="actionError" role="alert" class="rounded-md bg-[#f3e9e6] px-4 py-2.5 text-sm text-sale">{{ actionError }}</p>

    <div v-if="loading && !employees.length" role="status" class="rounded-[10px] border border-line bg-white py-16 text-center text-sm text-muted">
      載入員工資料中…
    </div>
    <div v-else-if="error" role="alert" class="rounded-[10px] border border-line bg-white py-14 text-center text-sm text-muted">
      <p>{{ errorMessage(error) }}</p>
      <button type="button" class="mt-3 cursor-pointer text-ink underline" @click="load">重新載入</button>
    </div>
    <div v-else-if="!employees.length" class="rounded-[10px] border border-line bg-white py-16 text-center text-sm text-muted">
      沒有符合條件的員工帳號。
    </div>
    <div v-else class="overflow-x-auto rounded-[10px] border border-line bg-white">
      <table class="w-full border-collapse text-left text-sm">
        <thead class="border-b border-line bg-page text-xs text-muted">
          <tr>
            <th class="px-4 py-3 font-medium">帳號</th>
            <th class="px-4 py-3 font-medium">姓名</th>
            <th class="px-4 py-3 font-medium">Email</th>
            <th class="px-4 py-3 font-medium">角色</th>
            <th class="px-4 py-3 font-medium">所屬倉庫</th>
            <th class="px-4 py-3 font-medium">狀態</th>
            <th class="px-4 py-3 text-right font-medium">操作</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-line">
          <tr v-for="emp in employees" :key="emp.user_id" class="hover:bg-page/50">
            <td class="px-4 py-3 font-mono text-xs font-medium text-ink">{{ emp.loginid }}</td>
            <td class="px-4 py-3 font-medium text-ink">{{ emp.name }}</td>
            <td class="px-4 py-3 text-body">{{ emp.email }}</td>
            <td class="px-4 py-3">
              <div class="flex flex-wrap gap-1">
                <span
                  v-for="role in emp.roles"
                  :key="role"
                  class="inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium"
                  :class="ROLE_LABELS[role]?.badgeClass ?? 'bg-gray-100 text-muted'"
                >
                  {{ ROLE_LABELS[role]?.label ?? role }}
                </span>
              </div>
            </td>
            <td class="px-4 py-3 text-body">{{ emp.store_name || '—' }}</td>
            <td class="px-4 py-3">
              <span
                class="inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium"
                :class="STATUS_META[emp.status]?.badgeClass ?? 'bg-gray-100 text-muted'"
              >
                {{ STATUS_META[emp.status]?.label ?? emp.status }}
              </span>
            </td>
            <td class="px-4 py-3 text-right">
              <div class="inline-flex items-center gap-2">
                <button
                  type="button"
                  class="h-8 cursor-pointer rounded-md border border-line-strong bg-white px-3 text-xs font-medium text-ink hover:bg-page"
                  @click="openEdit(emp)"
                >
                  編輯
                </button>
                <button
                  type="button"
                  :disabled="busyId === emp.user_id || emp.user_id === auth.user?.user_id"
                  class="h-8 cursor-pointer rounded-md border border-line-strong bg-white px-3 text-xs font-medium hover:bg-page disabled:cursor-not-allowed disabled:opacity-40"
                  :class="emp.status === 'active' ? 'text-sale' : 'text-stock'"
                  @click="toggleStatus(emp)"
                >
                  {{ emp.status === 'active' ? '停用' : '啟用' }}
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 新增 / 編輯員工 Modal -->
    <div
      v-if="modalOpen"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      @click.self="closeModal"
    >
      <div role="dialog" aria-modal="true" class="w-full max-w-lg rounded-[10px] bg-white p-6 shadow-xl">
        <h2 class="text-lg font-bold text-ink">
          {{ editingEmployee ? `編輯員工：${editingEmployee.loginid}` : '新增員工帳號' }}
        </h2>

        <p v-if="modalError" role="alert" class="mt-3 rounded-md bg-[#f3e9e6] px-3.5 py-2.5 text-sm text-sale">
          {{ modalError }}
        </p>

        <form class="mt-4 space-y-4" novalidate @submit.prevent="handleSubmit">
          <FormField
            v-if="!editingEmployee"
            v-model="form.loginid"
            label="登入帳號"
            placeholder="4–50 個英數字或底線，不可含 @"
            :error="formErrors.loginid"
          />
          <PasswordField
            v-if="!editingEmployee"
            v-model="form.password"
            label="初始密碼"
            placeholder="至少 8 碼，含大小寫英文與數字"
            :error="formErrors.password"
          />
          <FormField v-model="form.name" label="姓名" :error="formErrors.name" />
          <FormField v-model="form.email" label="Email" type="email" :error="formErrors.email" />

          <div>
            <p class="text-[13px] font-medium text-body">指派角色</p>
            <div class="mt-2 flex flex-wrap gap-4">
              <label class="inline-flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  :checked="form.roles.includes('sales')"
                  @change="toggleRole('sales')"
                />
                銷售人員
              </label>
              <label class="inline-flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  :checked="form.roles.includes('warehouse')"
                  @change="toggleRole('warehouse')"
                />
                倉管人員
              </label>
            </div>
            <p v-if="formErrors.roles" class="mt-1 text-xs text-sale">{{ formErrors.roles }}</p>
          </div>

          <div class="flex flex-col gap-1.5">
            <label for="emp-storeid" class="text-[13px] font-medium text-body">
              所屬倉庫{{ form.roles.includes('warehouse') ? '（倉管必填）' : '（選填）' }}
            </label>
            <select
              id="emp-storeid"
              v-model="form.storeid"
              class="h-11 rounded-md border border-line-strong bg-white px-3.5 text-sm text-ink outline-none focus:border-primary"
            >
              <option value="">不指定倉庫</option>
              <option v-for="w in warehouses" :key="w.storeid" :value="String(w.storeid)">{{ w.name }}</option>
            </select>
            <p v-if="formErrors.storeid" class="text-xs text-sale">{{ formErrors.storeid }}</p>
          </div>

          <div class="flex justify-end gap-2 pt-2">
            <button
              type="button"
              class="h-9 cursor-pointer rounded-md border border-line-strong bg-white px-4 text-sm text-body hover:bg-page"
              @click="closeModal"
            >
              取消
            </button>
            <button
              type="submit"
              :disabled="saving"
              class="h-9 cursor-pointer rounded-md bg-ink px-5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
            >
              {{ saving ? '儲存中…' : editingEmployee ? '儲存變更' : '建立員工' }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </section>
</template>
