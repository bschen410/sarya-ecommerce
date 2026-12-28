<script setup>
// WMBS-N-106 結帳頁。要結帳的商品編號由購物車以 ?items=2,16 帶入，重新整理後仍可繼續。
// 金額一律顯示後端試算的結果；任何會影響金額的選項改變時都重新試算。
import { computed, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { createOrder, fetchAddresses, previewCheckout } from '@/api/checkout'
import { errorMessage } from '@/api/client'
import { useCartStore } from '@/stores/cart'
import { money } from '@/utils/price'
import { validateCard } from '@/utils/validators'
import AddressForm from '@/components/AddressForm.vue'
import AmountSummary from '@/components/AmountSummary.vue'
import CheckoutSteps from '@/components/CheckoutSteps.vue'
import FormField from '@/components/FormField.vue'
import OptionCard from '@/components/OptionCard.vue'
import ProductThumb from '@/components/ProductThumb.vue'

const route = useRoute()
const router = useRouter()
const cart = useCartStore()

const productids = String(route.query.items ?? '').split(',').map(Number).filter((id) => Number.isInteger(id) && id > 0)
if (!productids.length) router.replace({ name: 'cart' })

// ---------- 收件地址 ----------
const addresses = ref([])
const addressId = ref(null)
const addingAddress = ref(false)
const addressError = ref('')
async function loadAddresses() {
  addressError.value = ''
  try {
    addresses.value = await fetchAddresses()
    addressId.value = addresses.value[0]?.address_id ?? null
    addingAddress.value = !addresses.value.length
  } catch (e) {
    addressError.value = errorMessage(e)
  }
}
function onAddressSaved(address) {
  addresses.value.push(address)
  addressId.value = address.address_id
  addingAddress.value = false
}

// ---------- 配送、付款、折扣 ----------
const SHIP_METHODS = [
  { value: 'home_delivery', title: '宅配到府', note: '1–2 個工作天' },
  { value: 'store_pickup', title: '超商取貨', note: '2–3 個工作天，7-11 / 全家' },
]
const PAYMENT_METHODS = [
  { value: 'credit_card', title: '信用卡', note: 'VISA / Master / JCB，一次付清' },
  { value: 'atm', title: 'ATM 轉帳', note: '取得虛擬帳號，24 小時內付款' },
]
const shipMethod = ref('home_delivery')
const paymentMethod = ref('credit_card')

// 模擬付款：卡片資料只在這裡檢查格式，不會送到後端，也不會儲存
const card = reactive({ number: '', expiry: '', cvc: '' })
const cardErrors = ref({})

const code = ref('')
const appliedCode = ref('')
const codeMessage = ref('')
const codeError = ref('')

const useCoin = ref(false)
const coin = ref(0)

// ---------- 試算 ----------
const quote = ref(null)
const quoteError = ref('')
const quoting = ref(false)
const notice = ref('') // 送出失敗或條件改變時的提示

const request = computed(() => ({
  productids,
  ship_method: shipMethod.value,
  coin_used: useCoin.value ? coin.value : 0,
  discount_code: appliedCode.value,
}))

let latest = 0
async function refresh() {
  const order = ++latest
  quoting.value = true
  quoteError.value = ''
  try {
    const result = await previewCheckout(request.value)
    if (order === latest) quote.value = result
  } catch (e) {
    if (order !== latest) return
    if (e.status === 409 && (request.value.coin_used || appliedCode.value)) {
      // 可能是沙幣餘額或折扣碼的條件變了：取消這兩項後會自動重新試算
      notice.value = `${errorMessage(e)}，已取消沙幣折抵與折扣碼`
      useCoin.value = false
      appliedCode.value = ''
      codeMessage.value = ''
    } else {
      quote.value = null
      quoteError.value = errorMessage(e)
    }
  } finally {
    if (order === latest) quoting.value = false
  }
}
if (productids.length) {
  loadAddresses()
  watch(request, refresh, { immediate: true })
}

function onCoinInput(event) {
  const value = Math.floor(Number(event.target.value)) || 0
  coin.value = Math.min(Math.max(value, 0), quote.value.max_coin)
  event.target.value = coin.value // 超過上限被修正時，輸入框也要更新
}
watch(useCoin, (checked) => {
  if (checked) coin.value = quote.value.max_coin
})

// 符合條件的折扣本來就會自動套用，這裡只確認折扣碼有效
async function applyCode() {
  const value = code.value.trim().toUpperCase()
  codeError.value = ''
  codeMessage.value = ''
  if (!value) {
    appliedCode.value = ''
    return
  }
  try {
    const result = await previewCheckout({ ...request.value, discount_code: value })
    const found = result.discounts.find((d) => d.code.toUpperCase() === value)
    codeMessage.value = `已套用 ${value}：${found.description ?? '折扣'}`
    appliedCode.value = value
  } catch (e) {
    appliedCode.value = ''
    codeError.value = errorMessage(e)
  }
}

// ---------- 送出 ----------
const agreed = ref(false)
const submitting = ref(false)

async function submit() {
  if (submitting.value || quoting.value || !quote.value) return
  notice.value = ''
  cardErrors.value = paymentMethod.value === 'credit_card' ? validateCard(card) : {}
  if (!addressId.value) notice.value = '請選擇或新增收件地址'
  else if (Object.values(cardErrors.value).some(Boolean)) notice.value = '請確認信用卡資料'
  else if (!agreed.value) notice.value = '請先同意購物條款與隱私權政策'
  if (notice.value) return

  submitting.value = true
  try {
    const order = await createOrder({
      ...request.value,
      address_id: addressId.value,
      payment_method: paymentMethod.value,
      expected_total: quote.value.total, // 與後端重新計算的金額不同時會回 409
    })
    cart.load()
    await router.replace({ name: 'order-complete', params: { id: order.orderid } })
  } catch (e) {
    notice.value = errorMessage(e)
    if (e.status === 409) refresh() // 金額、庫存或沙幣有變動，更新後請會員重新確認
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <section class="mx-auto max-w-[1200px] px-4 py-8 text-ink">
    <nav aria-label="麵包屑" class="text-xs text-gray-400">
      <RouterLink :to="{ name: 'home' }" class="hover:text-ink">首頁</RouterLink>
      <span class="mx-2">/</span>
      <RouterLink :to="{ name: 'cart' }" class="hover:text-ink">購物車</RouterLink>
      <span class="mx-2">/</span>
      <span>結帳</span>
    </nav>
    <h1 class="sr-only">結帳</h1>
    <CheckoutSteps :current="2" />

    <div v-if="quoteError" role="alert" class="py-24 text-center">
      <p class="text-lg font-bold">無法結帳</p>
      <p class="mt-2 text-sm text-muted">{{ quoteError }}</p>
      <p class="mt-6 flex justify-center gap-6 text-sm">
        <RouterLink :to="{ name: 'cart' }" class="underline">回購物車</RouterLink>
        <button type="button" class="cursor-pointer underline" @click="refresh">重新試算</button>
      </p>
    </div>
    <p v-else-if="!quote" role="status" class="py-24 text-center text-sm text-muted">載入中…</p>

    <div v-else class="mt-6 grid items-start gap-7 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div class="space-y-4">
        <section class="rounded-[10px] border border-line bg-white p-6">
          <h2 class="flex items-center gap-3 font-bold"><span class="grid size-6 place-items-center rounded-full bg-ink text-xs font-normal text-white">1</span>收件資訊</h2>
          <p v-if="addressError" role="alert" class="mt-4 text-sm text-sale">
            {{ addressError }} <button type="button" class="cursor-pointer underline" @click="loadAddresses">重新載入</button>
          </p>
          <div v-else class="mt-4 grid gap-3 sm:grid-cols-2">
            <OptionCard
              v-for="(address, index) in addresses" :key="address.address_id"
              v-model="addressId" name="address" :value="address.address_id" :title="address.recipient"
            >
              <span class="ml-2 whitespace-nowrap text-muted">{{ address.recv_phone }}</span>
              <span class="mt-1 block text-[13px] text-muted">{{ address.zip_code }} {{ address.detail }}</span>
              <template v-if="index === 0" #end><span class="rounded bg-media px-2 py-0.5 text-xs text-body">預設</span></template>
            </OptionCard>
            <button type="button" class="cursor-pointer rounded-md border border-line-strong px-4 py-4 text-left text-sm text-primary hover:border-primary" :aria-expanded="addingAddress" @click="addingAddress = !addingAddress">
              ＋ 新增收件地址
            </button>
          </div>
          <AddressForm v-if="addingAddress" @saved="onAddressSaved" />
        </section>

        <section class="rounded-[10px] border border-line bg-white p-6">
          <h2 class="flex items-center gap-3 font-bold"><span class="grid size-6 place-items-center rounded-full bg-ink text-xs font-normal text-white">2</span>配送方式</h2>
          <div class="mt-4 grid gap-3 sm:grid-cols-2">
            <OptionCard v-for="m in SHIP_METHODS" :key="m.value" v-model="shipMethod" name="ship" :value="m.value" :title="m.title">
              <span class="mt-1 block text-[13px] text-muted">{{ m.note }}</span>
              <template #end>{{ quote.shipping_fees[m.value] ? money(quote.shipping_fees[m.value]) : '免運' }}</template>
            </OptionCard>
          </div>
        </section>

        <section class="rounded-[10px] border border-line bg-white p-6">
          <h2 class="flex items-center gap-3 font-bold"><span class="grid size-6 place-items-center rounded-full bg-ink text-xs font-normal text-white">3</span>付款方式</h2>
          <div class="mt-4 grid gap-3 sm:grid-cols-2">
            <OptionCard v-for="m in PAYMENT_METHODS" :key="m.value" v-model="paymentMethod" name="payment" :value="m.value" :title="m.title">
              <span class="mt-1 block text-[13px] text-muted">{{ m.note }}</span>
            </OptionCard>
          </div>
          <div v-if="paymentMethod === 'credit_card'" class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <!-- FormField 的 class 會套在 input 上，版面寬度要設在外層 -->
            <div class="col-span-full">
              <FormField v-model="card.number" label="卡號" inputmode="numeric" placeholder="0000 0000 0000 0000" autocomplete="off" maxlength="19" :error="cardErrors.number" />
            </div>
            <FormField v-model="card.expiry" label="有效期限" inputmode="numeric" placeholder="MM / YY" autocomplete="off" maxlength="7" :error="cardErrors.expiry" />
            <FormField v-model="card.cvc" label="安全碼" type="password" inputmode="numeric" placeholder="CVC" autocomplete="off" maxlength="3" :error="cardErrors.cvc" />
            <p class="col-span-full text-xs text-muted">課程專案的模擬付款，不會實際扣款；卡片資料不會送出或儲存，請勿填寫真實卡號。</p>
          </div>
        </section>

        <section class="rounded-[10px] border border-line bg-white p-6">
          <h2 class="flex items-center gap-3 font-bold"><span class="grid size-6 place-items-center rounded-full bg-ink text-xs font-normal text-white">4</span>折扣與沙幣</h2>
          <form class="mt-4 flex items-end gap-2" @submit.prevent="applyCode">
            <div class="flex-1">
              <FormField v-model="code" label="折扣碼" placeholder="輸入折扣碼，例如 SEASON90" autocomplete="off" />
            </div>
            <button type="submit" class="h-11 cursor-pointer rounded-md border border-line-strong px-5 text-sm font-medium hover:border-ink">套用</button>
          </form>
          <p v-if="codeError" role="alert" class="mt-2 text-xs text-sale">{{ codeError }}</p>
          <p v-else-if="codeMessage" role="status" class="mt-2 text-xs text-stock">{{ codeMessage }}</p>
          <ul class="mt-4 space-y-2 text-[13px]">
            <li v-for="d in quote.discounts" :key="d.code" class="flex items-center gap-2.5">
              <span class="shrink-0 rounded bg-[#e5eee8] px-2 py-0.5 text-xs font-medium text-stock">自動套用</span>{{ d.code }} {{ d.description }}
            </li>
          </ul>
          <div class="mt-4 flex min-h-13 flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-4 text-sm">
            <label class="flex cursor-pointer items-center gap-3 text-body">
              <input v-model="useCoin" type="checkbox" class="size-4 accent-primary" :disabled="!quote.max_coin" />使用沙幣折抵
            </label>
            <span class="text-muted">可用 {{ quote.coin_balance.toLocaleString('zh-TW') }} 枚 · 1 枚折 NT$1</span>
            <input v-if="useCoin" type="number" :value="coin" min="0" :max="quote.max_coin" aria-label="沙幣折抵數量" class="ml-auto h-9 w-30 rounded-md border border-line-strong px-3.5" @change="onCoinInput" />
          </div>
        </section>
      </div>

      <aside class="rounded-[10px] border border-line bg-white p-6 lg:sticky lg:top-6">
        <h2 class="text-[17px] font-bold">訂單明細</h2>
        <ul class="my-4 space-y-3 border-b border-line pb-4 text-[13px]">
          <li v-for="item in quote.items" :key="item.productid" class="flex items-center gap-3">
            <ProductThumb :product="item" class="size-11" />
            <div class="min-w-0 flex-1">
              <p class="line-clamp-2">{{ item.name }}</p>
              <p class="text-xs text-muted">× {{ item.quantity }}<template v-if="item.gift_quantity">，另贈 {{ item.gift_quantity }} 件</template></p>
            </div>
            <span>{{ money(item.final_price * item.quantity) }}</span>
          </li>
        </ul>
        <AmountSummary :amounts="quote" :aria-busy="quoting" :class="{ 'opacity-50': quoting }" />
        <label class="mt-5 flex cursor-pointer items-center gap-3 text-xs text-body">
          <input v-model="agreed" type="checkbox" class="size-4 accent-primary" />我已閱讀並同意購物條款與隱私權政策
        </label>
        <p v-if="notice" role="alert" class="mt-3 text-[13px] text-sale">{{ notice }}</p>
        <button type="button" :disabled="submitting || quoting" class="mt-4 h-11 w-full cursor-pointer rounded-md bg-primary text-sm font-medium text-white hover:bg-ink disabled:cursor-not-allowed disabled:opacity-50" @click="submit">
          {{ submitting ? '處理中…' : '確認下單' }}
        </button>
      </aside>
    </div>
  </section>
</template>
