<script setup>
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { computed, onMounted, reactive, ref } from 'vue'
import {
  changePassword,
  createAddress,
  deleteAddress,
  fetchAddresses,
  fetchProfile,
  getAccountCoins,
  updateAddress,
  updateProfile,
} from '@/api/account'
import { errorMessage } from '@/api/client'
import { fetchMemberOrders } from '@/api/memberOrders'
import FormField from '@/components/FormField.vue'
import PasswordField from '@/components/PasswordField.vue'
import ProductThumb from '@/components/ProductThumb.vue'
import {
  formatDateTime,
  ORDER_STATUS_OPTIONS,
  orderStatusMeta,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  SHIP_METHOD_LABELS,
} from '@/utils/orderStatus'
import { money } from '@/utils/price'
import { validateAddress, validatePasswordChange, validateProfile } from '@/utils/validators'

const router = useRouter()
const auth = useAuthStore()

function logout() {
auth.logout()
router.push({ name: 'home' })
}

// ---------- 頂部區塊切換（預設顯示訂單列表，保留既有行為） ----------
const SECTIONS = [
  { key: 'orders', label: '我的訂單' },
  { key: 'coins', label: '沙幣紀錄' },
  { key: 'profile', label: '個人資料' },
  { key: 'password', label: '修改密碼' },
  { key: 'addresses', label: '收件地址' },
]
const activeSection = ref('orders')

function selectSection(key) {
  if (activeSection.value === key) return
  activeSection.value = key
  if (key === 'coins' && !coinsLoaded.value) loadCoins()
  if (key === 'profile' && !profileLoaded.value) loadProfile()
  if (key === 'addresses' && !addressesLoaded.value) loadAddresses()
}

// ---------- 訂單列表（既有功能） ----------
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

// ---------- 沙幣紀錄（DPS-F-005、WMBS-F-010、BR-018） ----------
const COIN_TYPE_OPTIONS = [
  { value: '', label: '全部' },
  { value: 'earn', label: '訂單回饋' },
  { value: 'redeem', label: '結帳折抵' },
  { value: 'refund', label: '取消退還' },
]
const COIN_TYPE_META = {
  earn: { label: '訂單回饋', badgeClass: 'bg-emerald-50 text-stock' },
  redeem: { label: '結帳折抵', badgeClass: 'bg-[#f3e9e6] text-sale' },
  refund: { label: '取消退還', badgeClass: 'bg-sky-50 text-sky-700' },
}

const sandCoin = ref(0)
const coinLogs = ref([])
const selectedCoinType = ref('')
const coinsLoaded = ref(false)
const coinsLoading = ref(false)
const coinsError = ref(null)

async function loadCoins() {
  coinsLoading.value = true
  coinsError.value = null
  try {
    const res = await getAccountCoins({
      type: selectedCoinType.value || undefined,
    })
    sandCoin.value = Number(res.sand_coin ?? 0)
    coinLogs.value = res.logs ?? []
    coinsLoaded.value = true
  } catch (e) {
    coinsError.value = e
  } finally {
    coinsLoading.value = false
  }
}

function selectCoinType(type) {
  if (selectedCoinType.value === type) return
  selectedCoinType.value = type
  loadCoins()
}

function coinTypeMeta(type) {
  return COIN_TYPE_META[type] ?? { label: type, badgeClass: 'bg-page text-body' }
}

function formatCoinPoints(points) {
  const n = Number(points)
  return n > 0 ? `+${n}` : String(n)
}

// ---------- 個人資料（AMS-F-004） ----------
const profile = ref(null)
const profileLoaded = ref(false)
const profileLoading = ref(false)
const profileLoadError = ref(null)
const profileSaving = ref(false)
const profileNotice = ref('')
const profileSubmitError = ref('')
const profileTouched = ref(false)
const profileForm = reactive({ name: '', email: '', phone: '' })

const profileErrors = computed(() => (profileTouched.value ? validateProfile(profileForm) : {}))

async function loadProfile() {
  profileLoading.value = true
  profileLoadError.value = null
  try {
    const data = await fetchProfile()
    profile.value = data
    profileForm.name = data.name ?? ''
    profileForm.email = data.email ?? ''
    profileForm.phone = data.phone ?? ''
    profileLoaded.value = true
  } catch (e) {
    profileLoadError.value = e
  } finally {
    profileLoading.value = false
  }
}

async function submitProfile() {
  profileTouched.value = true
  profileNotice.value = ''
  profileSubmitError.value = ''
  const errs = validateProfile(profileForm)
  if (Object.values(errs).some(Boolean)) return

  profileSaving.value = true
  try {
    const updated = await updateProfile({
      name: profileForm.name.trim(),
      email: profileForm.email.trim(),
      phone: profileForm.phone.trim(),
    })
    profile.value = updated
    profileForm.name = updated.name
    profileForm.email = updated.email
    profileForm.phone = updated.phone
    if (auth.user) {
      auth.setSession(auth.token, { ...auth.user, name: updated.name })
    }
    profileNotice.value = '個人資料已更新'
  } catch (e) {
    profileSubmitError.value = errorMessage(e)
  } finally {
    profileSaving.value = false
  }
}

// ---------- 修改密碼（AMS-F-004） ----------
const passwordForm = reactive({ current_password: '', new_password: '', confirm: '' })
const passwordTouched = ref(false)
const passwordSaving = ref(false)
const passwordNotice = ref('')
const passwordSubmitError = ref('')

const passwordErrors = computed(() => (passwordTouched.value ? validatePasswordChange(passwordForm) : {}))

async function submitPassword() {
  passwordTouched.value = true
  passwordNotice.value = ''
  passwordSubmitError.value = ''
  const errs = validatePasswordChange(passwordForm)
  if (Object.values(errs).some(Boolean)) return

  passwordSaving.value = true
  try {
    await changePassword({
      current_password: passwordForm.current_password,
      new_password: passwordForm.new_password,
    })
    passwordForm.current_password = ''
    passwordForm.new_password = ''
    passwordForm.confirm = ''
    passwordTouched.value = false
    passwordNotice.value = '密碼已更新，下次登入請使用新密碼'
  } catch (e) {
    passwordSubmitError.value = errorMessage(e)
  } finally {
    passwordSaving.value = false
  }
}

// ---------- 收件地址維護（AMS-F-004） ----------
const addresses = ref([])
const addressesLoaded = ref(false)
const addressesLoading = ref(false)
const addressesLoadError = ref(null)
const addressNotice = ref('')
const addressActionError = ref('')
const addressFormOpen = ref(false)
const editingAddressId = ref(null)
const addressSaving = ref(false)
const addressTouched = ref(false)
const deletingAddressId = ref(null)
const addressForm = reactive({ recipient: '', recv_phone: '', zip_code: '', detail: '' })

const addressErrors = computed(() => (addressTouched.value ? validateAddress(addressForm) : {}))

async function loadAddresses() {
  addressesLoading.value = true
  addressesLoadError.value = null
  try {
    addresses.value = await fetchAddresses()
    addressesLoaded.value = true
  } catch (e) {
    addressesLoadError.value = e
  } finally {
    addressesLoading.value = false
  }
}

function openCreateAddress() {
  editingAddressId.value = null
  addressForm.recipient = ''
  addressForm.recv_phone = ''
  addressForm.zip_code = ''
  addressForm.detail = ''
  addressTouched.value = false
  addressActionError.value = ''
  addressFormOpen.value = true
}

function openEditAddress(addr) {
  editingAddressId.value = addr.address_id
  addressForm.recipient = addr.recipient
  addressForm.recv_phone = addr.recv_phone
  addressForm.zip_code = addr.zip_code
  addressForm.detail = addr.detail
  addressTouched.value = false
  addressActionError.value = ''
  addressFormOpen.value = true
}

function cancelAddressForm() {
  if (addressSaving.value) return
  addressFormOpen.value = false
}

async function submitAddress() {
  addressTouched.value = true
  addressNotice.value = ''
  addressActionError.value = ''
  const errs = validateAddress(addressForm)
  if (Object.values(errs).some(Boolean)) return

  addressSaving.value = true
  try {
    const payload = {
      recipient: addressForm.recipient.trim(),
      recv_phone: addressForm.recv_phone.trim(),
      zip_code: addressForm.zip_code.trim(),
      detail: addressForm.detail.trim(),
    }
    if (editingAddressId.value) {
      await updateAddress(editingAddressId.value, payload)
      addressNotice.value = '收件地址已更新'
    } else {
      await createAddress(payload)
      addressNotice.value = '已新增收件地址'
    }
    addressFormOpen.value = false
    await loadAddresses()
  } catch (e) {
    addressActionError.value = errorMessage(e)
  } finally {
    addressSaving.value = false
  }
}

async function handleDeleteAddress(addr) {
  addressNotice.value = ''
  addressActionError.value = ''
  deletingAddressId.value = addr.address_id
  try {
    await deleteAddress(addr.address_id)
    addressNotice.value = '已刪除收件地址'
    await loadAddresses()
  } catch (e) {
    addressActionError.value = errorMessage(e)
  } finally {
    deletingAddressId.value = null
  }
}

onMounted(() => load(1))
</script>

<template>
  <section class="mx-auto max-w-[1200px] px-4 py-8 text-ink">
    <nav aria-label="麵包屑" class="text-xs text-gray-400">
      <RouterLink :to="{ name: 'home' }" class="hover:text-ink">首頁</RouterLink>
      <span class="mx-2">/</span>
      <span aria-current="page">會員中心</span>
    </nav>

    <header class="mt-7 flex flex-col gap-6 rounded-xl border border-line bg-white p-6 sm:p-8 lg:flex-row lg:items-center lg:justify-between">
      <div class="flex min-w-0 items-center gap-4">
        <div class="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-media text-xl font-bold text-primary" aria-hidden="true">
          {{ auth.user?.name?.slice(0, 1) || '會' }}
        </div>
        <div class="min-w-0">
          <h1 class="text-lg font-bold">{{ auth.user?.name || '會員' }}</h1>
          <p class="mt-1 break-words text-xs text-muted">{{ auth.user?.loginid || '帳號尚未提供' }}</p>
        </div>
      </div>
      <p v-if="activeSection === 'orders' && !loading && !error" class="text-sm text-muted">
        共 {{ pagination.total }} 筆訂單
      </p>
    </header>

    <!-- 會員中心選單 -->
    <div class="mt-7 grid items-start gap-6 md:grid-cols-[200px_minmax(0,1fr)]">
    <nav aria-label="會員中心功能" class="mt-7">
      <ul class="space-y-1 text-sm">
        <li v-for="sec in SECTIONS" :key="sec.key">
          <button
            type="button"
            class="w-full cursor-pointer rounded-lg px-4 py-3 text-left"
            :class="activeSection === sec.key
              ? 'border-l-2 border-primary bg-white font-bold'
              : 'text-muted hover:bg-white'"
            :aria-current="activeSection === sec.key ? 'page' : undefined"
            @click="selectSection(sec.key)"
          >
            {{ sec.label }}
          </button>
        </li>
        <li>
          <button
            type="button"
            class="w-full cursor-pointer rounded-lg px-4 py-3 text-left text-muted hover:bg-white"
            @click="logout"
          >
            登出
          </button>
        </li>
      </ul>
    </nav>
    
    <!-- ==================== 我的訂單 ==================== -->
    <div class="min-w-0">
    <template v-if="activeSection === 'orders'">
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
    </template>

    <!-- ==================== 沙幣紀錄 ==================== -->
    <section v-else-if="activeSection === 'coins'" class="mt-6">
      <div class="rounded-[10px] border border-line bg-white p-5">
        <div class="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p class="text-xs text-muted">目前沙幣餘額</p>
            <p class="mt-1 text-2xl font-bold text-ink">{{ sandCoin }} 點</p>
          </div>
          <p class="text-xs text-muted">
            訂單結案後依實付金額自動回饋 1% 沙幣，結帳時 1 點可折抵 NT$1。
          </p>
        </div>
      </div>

      <!-- 異動類型篩選列 -->
      <div class="mt-5 flex flex-wrap items-center gap-2" role="tablist" aria-label="沙幣異動類型篩選">
        <button
          v-for="opt in COIN_TYPE_OPTIONS"
          :key="opt.value"
          type="button"
          role="tab"
          :aria-selected="selectedCoinType === opt.value"
          class="h-9 cursor-pointer rounded-full border px-4 text-sm font-medium transition-colors"
          :class="
            selectedCoinType === opt.value
              ? 'border-ink bg-ink text-white'
              : 'border-line-strong bg-white text-body hover:bg-page'
          "
          @click="selectCoinType(opt.value)"
        >
          {{ opt.label }}
        </button>
      </div>

      <!-- 載入狀態 -->
      <div v-if="coinsLoading && !coinsLoaded" role="status" class="mt-5 rounded-[10px] border border-line bg-white py-14 text-center text-sm text-muted">
        載入沙幣紀錄中…
      </div>

      <!-- 錯誤狀態 -->
      <div v-else-if="coinsError" role="alert" class="mt-5 rounded-[10px] border border-line bg-white py-12 text-center text-sm text-muted">
        <p>{{ errorMessage(coinsError) }}</p>
        <button type="button" class="mt-3 cursor-pointer text-ink underline" @click="loadCoins">
          重新載入
        </button>
      </div>

      <!-- 異動紀錄列表 -->
      <div v-else-if="coinLogs.length" class="mt-5 overflow-x-auto rounded-[10px] border border-line bg-white">
        <table class="w-full min-w-[540px] border-collapse text-left text-sm">
          <thead class="border-b border-line bg-page text-xs font-medium text-muted">
            <tr>
              <th class="px-5 py-3">異動時間</th>
              <th class="px-5 py-3">類型</th>
              <th class="px-5 py-3">關聯訂單</th>
              <th class="px-5 py-3 text-right">點數變動</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-line">
            <tr v-for="log in coinLogs" :key="log.log_id" class="hover:bg-page/60">
              <td class="px-5 py-3.5 text-muted">{{ formatDateTime(log.created_at) }}</td>
              <td class="px-5 py-3.5">
                <span
                  class="inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium"
                  :class="coinTypeMeta(log.type).badgeClass"
                >
                  {{ coinTypeMeta(log.type).label }}
                </span>
              </td>
              <td class="px-5 py-3.5">
                <RouterLink
                  v-if="log.orderid"
                  :to="{ name: 'member-order-detail', params: { id: log.orderid } }"
                  class="font-medium text-ink underline hover:opacity-80"
                >
                  訂單 #{{ log.orderid }}
                </RouterLink>
                <span v-else class="text-muted">—</span>
              </td>
              <td
                class="px-5 py-3.5 text-right font-bold"
                :class="log.points > 0 ? 'text-stock' : 'text-sale'"
              >
                {{ formatCoinPoints(log.points) }} 點
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- 空狀態 -->
      <div v-else class="mt-5 rounded-[10px] border border-line bg-white py-14 text-center text-sm text-muted">
        {{ selectedCoinType ? '此類型目前沒有沙幣異動紀錄。' : '目前尚無沙幣異動紀錄。' }}
      </div>
    </section>

    <!-- ==================== 個人資料 ==================== -->
    <section v-else-if="activeSection === 'profile'" class="mt-6 max-w-xl">
      <div v-if="profileLoading && !profileLoaded" role="status" class="rounded-[10px] border border-line bg-white py-14 text-center text-sm text-muted">
        載入個人資料中…
      </div>
      <div v-else-if="profileLoadError" role="alert" class="rounded-[10px] border border-line bg-white py-12 text-center text-sm text-muted">
        <p>{{ errorMessage(profileLoadError) }}</p>
        <button type="button" class="mt-3 cursor-pointer text-ink underline" @click="loadProfile">重新載入</button>
      </div>
      <div v-else class="rounded-[10px] border border-line bg-white p-6">
        <div v-if="profile" class="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4 text-sm">
          <div>
            <span class="text-muted">登入帳號：</span>
            <span class="font-medium text-ink">{{ profile.loginid }}</span>
          </div>
          <div>
            <span class="text-muted">沙幣餘額：</span>
            <span class="font-bold text-ink">{{ profile.sand_coin }} 點</span>
          </div>
        </div>

        <p v-if="profileNotice" role="status" class="mb-4 rounded-md bg-emerald-50 px-3.5 py-2.5 text-sm text-stock">
          {{ profileNotice }}
        </p>
        <p v-if="profileSubmitError" role="alert" class="mb-4 rounded-md bg-[#f3e9e6] px-3.5 py-2.5 text-sm text-sale">
          {{ profileSubmitError }}
        </p>

        <form class="space-y-4" novalidate @submit.prevent="submitProfile">
          <FormField v-model="profileForm.name" label="姓名" :error="profileErrors.name" autocomplete="name" />
          <FormField v-model="profileForm.email" label="Email" type="email" :error="profileErrors.email" autocomplete="email" />
          <FormField
            v-model="profileForm.phone"
            label="手機號碼"
            placeholder="0912-345-678"
            :error="profileErrors.phone"
            autocomplete="tel"
          />
          <div class="pt-2">
            <button
              type="submit"
              :disabled="profileSaving"
              class="h-10 cursor-pointer rounded-md bg-ink px-5 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {{ profileSaving ? '儲存中…' : '儲存變更' }}
            </button>
          </div>
        </form>
      </div>
    </section>

    <!-- ==================== 修改密碼 ==================== -->
    <section v-else-if="activeSection === 'password'" class="mt-6 max-w-xl">
      <div class="rounded-[10px] border border-line bg-white p-6">
        <p v-if="passwordNotice" role="status" class="mb-4 rounded-md bg-emerald-50 px-3.5 py-2.5 text-sm text-stock">
          {{ passwordNotice }}
        </p>
        <p v-if="passwordSubmitError" role="alert" class="mb-4 rounded-md bg-[#f3e9e6] px-3.5 py-2.5 text-sm text-sale">
          {{ passwordSubmitError }}
        </p>

        <form class="space-y-4" novalidate @submit.prevent="submitPassword">
          <PasswordField
            v-model="passwordForm.current_password"
            label="目前密碼"
            :error="passwordErrors.current_password"
            autocomplete="current-password"
          />
          <PasswordField
            v-model="passwordForm.new_password"
            label="新密碼"
            placeholder="至少 8 碼，含大小寫英文與數字"
            :error="passwordErrors.new_password"
            autocomplete="new-password"
          />
          <PasswordField
            v-model="passwordForm.confirm"
            label="確認新密碼"
            :error="passwordErrors.confirm"
            autocomplete="new-password"
          />
          <div class="pt-2">
            <button
              type="submit"
              :disabled="passwordSaving"
              class="h-10 cursor-pointer rounded-md bg-ink px-5 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {{ passwordSaving ? '更新中…' : '更新密碼' }}
            </button>
          </div>
        </form>
      </div>
    </section>

    <!-- ==================== 收件地址 ==================== -->
    <section v-else-if="activeSection === 'addresses'" class="mt-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <p class="text-sm text-muted">管理結帳時可選擇的常用收件地址（至少須保留一筆）。</p>
        <button
          type="button"
          class="h-9 cursor-pointer rounded-md bg-ink px-4 text-sm font-medium text-white hover:opacity-90"
          @click="openCreateAddress"
        >
          新增收件地址
        </button>
      </div>

      <p v-if="addressNotice" role="status" class="mt-4 rounded-md bg-emerald-50 px-3.5 py-2.5 text-sm text-stock">
        {{ addressNotice }}
      </p>
      <p v-if="addressActionError" role="alert" class="mt-4 rounded-md bg-[#f3e9e6] px-3.5 py-2.5 text-sm text-sale">
        {{ addressActionError }}
      </p>

      <!-- 新增 / 編輯表單 -->
      <div v-if="addressFormOpen" class="mt-4 max-w-xl rounded-[10px] border border-line-strong bg-white p-5">
        <h2 class="text-base font-bold text-ink">{{ editingAddressId ? '編輯收件地址' : '新增收件地址' }}</h2>
        <form class="mt-4 space-y-3.5" novalidate @submit.prevent="submitAddress">
          <div class="grid gap-3.5 sm:grid-cols-2">
            <FormField v-model="addressForm.recipient" label="收件人" :error="addressErrors.recipient" />
            <FormField v-model="addressForm.recv_phone" label="聯絡手機" placeholder="0912-345-678" :error="addressErrors.recv_phone" />
          </div>
          <div class="grid gap-3.5 sm:grid-cols-[140px_1fr]">
            <FormField v-model="addressForm.zip_code" label="郵遞區號" placeholder="106" :error="addressErrors.zip_code" />
            <FormField v-model="addressForm.detail" label="詳細地址" :error="addressErrors.detail" />
          </div>
          <div class="flex items-center gap-2 pt-2">
            <button
              type="submit"
              :disabled="addressSaving"
              class="h-9 cursor-pointer rounded-md bg-ink px-4 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
            >
              {{ addressSaving ? '儲存中…' : '儲存地址' }}
            </button>
            <button
              type="button"
              class="h-9 cursor-pointer rounded-md border border-line-strong bg-white px-4 text-sm text-body hover:bg-page"
              @click="cancelAddressForm"
            >
              取消
            </button>
          </div>
        </form>
      </div>

      <div v-if="addressesLoading && !addressesLoaded" role="status" class="mt-5 rounded-[10px] border border-line bg-white py-14 text-center text-sm text-muted">
        載入收件地址中…
      </div>
      <div v-else-if="addressesLoadError" role="alert" class="mt-5 rounded-[10px] border border-line bg-white py-12 text-center text-sm text-muted">
        <p>{{ errorMessage(addressesLoadError) }}</p>
        <button type="button" class="mt-3 cursor-pointer text-ink underline" @click="loadAddresses">重新載入</button>
      </div>
      <div v-else class="mt-5 grid gap-4 md:grid-cols-2">
        <article
          v-for="(addr, idx) in addresses"
          :key="addr.address_id"
          class="flex flex-col justify-between rounded-[10px] border border-line bg-white p-5"
        >
          <div>
            <div class="flex items-center gap-2">
              <span class="font-bold text-ink">{{ addr.recipient }}</span>
              <span class="text-sm text-muted">{{ addr.recv_phone }}</span>
              <span v-if="idx === 0" class="rounded-full bg-page px-2 py-0.5 text-xs text-muted">預設</span>
            </div>
            <p class="mt-2 text-sm text-body">{{ addr.zip_code }} {{ addr.detail }}</p>
          </div>
          <div class="mt-4 flex items-center gap-2 border-t border-line pt-3">
            <button
              type="button"
              class="h-8 cursor-pointer rounded-md border border-line-strong bg-white px-3 text-xs font-medium text-ink hover:bg-page"
              @click="openEditAddress(addr)"
            >
              編輯
            </button>
            <button
              type="button"
              :disabled="addresses.length <= 1 || deletingAddressId === addr.address_id"
              class="h-8 cursor-pointer rounded-md border border-line-strong bg-white px-3 text-xs font-medium text-sale hover:bg-[#f3e9e6] disabled:cursor-not-allowed disabled:opacity-40"
              @click="handleDeleteAddress(addr)"
            >
              {{ deletingAddressId === addr.address_id ? '刪除中…' : '刪除' }}
            </button>
          </div>
        </article>
      </div>
    </section>
    </div>
    </div>
  </section>
</template>
