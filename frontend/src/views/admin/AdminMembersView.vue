<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { fetchAdminMembers, updateAdminMemberStatus } from '@/api/adminUsers'
import { errorMessage } from '@/api/client'
import { formatDateTime } from '@/utils/orderStatus'

const members = ref([])
const loading = ref(false)
const error = ref(null)
const notice = ref('')
const actionError = ref('')
const busyId = ref(null)

const filters = reactive({
  keyword: '',
  status: '',
})

const STATUS_META = {
  active: { label: '啟用中', badgeClass: 'bg-emerald-50 text-stock' },
  suspended: { label: '已停權', badgeClass: 'bg-[#f3e9e6] text-sale' },
  unverified: { label: '未驗證', badgeClass: 'bg-amber-50 text-amber-700' },
}

const hasFilters = computed(() => Boolean(filters.keyword.trim() || filters.status))

async function load() {
  loading.value = true
  error.value = null
  try {
    const res = await fetchAdminMembers({
      keyword: filters.keyword.trim() || undefined,
      status: filters.status || undefined,
    })
    members.value = res.members ?? []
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

async function toggleStatus(member) {
  const nextStatus = member.status === 'suspended' ? 'active' : 'suspended'
  busyId.value = member.user_id
  notice.value = ''
  actionError.value = ''
  try {
    await updateAdminMemberStatus(member.user_id, nextStatus)
    notice.value = `已${nextStatus === 'suspended' ? '停權' : '恢復啟用'}會員「${member.loginid}」`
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
        <h2 class="text-xl font-bold text-ink">會員管理</h2>
        <p class="mt-1 text-sm text-muted">檢視會員資料、沙幣餘額與帳號狀態；停權後該會員將立即無法登入或操作。</p>
      </div>
      <span v-if="!loading && !error" class="text-sm text-muted">共 {{ members.length }} 位會員</span>
    </header>

    <!-- 篩選列 -->
    <form
      class="flex flex-wrap items-center gap-3 rounded-[10px] border border-line bg-white p-4"
      @submit.prevent="load"
    >
      <input
        v-model="filters.keyword"
        type="search"
        placeholder="搜尋帳號、姓名、Email 或手機"
        aria-label="搜尋會員"
        class="h-9 min-w-[220px] flex-1 rounded-md border border-line-strong px-3 text-sm outline-none focus:border-primary"
      />
      <select
        v-model="filters.status"
        aria-label="篩選會員狀態"
        class="h-9 rounded-md border border-line-strong bg-white px-3 text-sm"
        @change="load"
      >
        <option value="">全部狀態</option>
        <option value="active">啟用中</option>
        <option value="suspended">已停權</option>
        <option value="unverified">未驗證</option>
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

    <div v-if="loading && !members.length" role="status" class="rounded-[10px] border border-line bg-white py-16 text-center text-sm text-muted">
      載入會員資料中…
    </div>
    <div v-else-if="error" role="alert" class="rounded-[10px] border border-line bg-white py-14 text-center text-sm text-muted">
      <p>{{ errorMessage(error) }}</p>
      <button type="button" class="mt-3 cursor-pointer text-ink underline" @click="load">重新載入</button>
    </div>
    <div v-else-if="!members.length" class="rounded-[10px] border border-line bg-white py-16 text-center text-sm text-muted">
      沒有符合條件的會員帳號。
    </div>
    <div v-else class="overflow-x-auto rounded-[10px] border border-line bg-white">
      <table class="w-full border-collapse text-left text-sm">
        <thead class="border-b border-line bg-page text-xs text-muted">
          <tr>
            <th class="px-4 py-3 font-medium">帳號</th>
            <th class="px-4 py-3 font-medium">姓名</th>
            <th class="px-4 py-3 font-medium">聯絡方式</th>
            <th class="px-4 py-3 text-right font-medium">沙幣餘額</th>
            <th class="px-4 py-3 text-right font-medium">訂單數</th>
            <th class="px-4 py-3 font-medium">註冊時間</th>
            <th class="px-4 py-3 font-medium">狀態</th>
            <th class="px-4 py-3 text-right font-medium">操作</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-line">
          <tr v-for="m in members" :key="m.user_id" class="hover:bg-page/50">
            <td class="px-4 py-3 font-mono text-xs font-medium text-ink">{{ m.loginid }}</td>
            <td class="px-4 py-3 font-medium text-ink">{{ m.name }}</td>
            <td class="px-4 py-3">
              <div class="text-body">{{ m.email }}</div>
              <div class="text-xs text-muted">{{ m.phone }}</div>
            </td>
            <td class="px-4 py-3 text-right font-medium text-ink">{{ m.sand_coin }}</td>
            <td class="px-4 py-3 text-right text-body">{{ m.order_count }}</td>
            <td class="px-4 py-3 text-xs text-muted">{{ formatDateTime(m.registered_at) }}</td>
            <td class="px-4 py-3">
              <span
                class="inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium"
                :class="STATUS_META[m.status]?.badgeClass ?? 'bg-gray-100 text-muted'"
              >
                {{ STATUS_META[m.status]?.label ?? m.status }}
              </span>
            </td>
            <td class="px-4 py-3 text-right">
              <button
                type="button"
                :disabled="busyId === m.user_id"
                class="h-8 cursor-pointer rounded-md border border-line-strong bg-white px-3 text-xs font-medium hover:bg-page disabled:cursor-not-allowed disabled:opacity-40"
                :class="m.status === 'suspended' ? 'text-stock' : 'text-sale'"
                @click="toggleStatus(m)"
              >
                {{ m.status === 'suspended' ? '恢復啟用' : '停權' }}
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
