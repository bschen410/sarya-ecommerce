<script setup>
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { errorMessage } from '@/api/client'
import { fetchProducts } from '@/api/products'
import { useCartStore } from '@/stores/cart'
import { discountLabel, money } from '@/utils/price'
import { stockStatus } from '@/utils/stock'
import CheckoutSteps from '@/components/CheckoutSteps.vue'
import ProductCard from '@/components/ProductCard.vue'
import ProductThumb from '@/components/ProductThumb.vue'

const router = useRouter()
const cart = useCartStore()
cart.load() // 每次進入都重新取得最新價格與庫存

const ISSUES = {
  off_shelf: '已下架，請移除',
  out_of_stock: '缺貨，暫時無法購買',
  insufficient_stock: '庫存不足，請減少數量',
}

// 預設全部勾選，所以只記錄取消勾選的商品；下架或庫存不足的商品不能勾選
const unselectedIds = ref([])
const unitPrice = (product) => product.salePrice ?? product.price
const selectable = computed(() => cart.items.filter((item) => !item.issue))
const selectedItems = computed(() => selectable.value.filter((item) => !unselectedIds.value.includes(item.productid)))
const selectedCount = computed(() => selectedItems.value.reduce((sum, item) => sum + item.qty, 0))
const subtotal = computed(() => selectedItems.value.reduce((sum, item) => sum + unitPrice(item.product) * item.qty, 0))
const allSelected = computed(() => selectable.value.length > 0 && selectedItems.value.length === selectable.value.length)

const isSelected = (item) => selectedItems.value.includes(item)
function select(productids, checked) {
  const others = unselectedIds.value.filter((id) => !productids.includes(id))
  unselectedIds.value = checked ? others : [...others, ...productids]
}
const selectAll = (event) => select(selectable.value.map((item) => item.productid), event.target.checked)

// 免運與季節折扣的門檻提示（BR-009）；實際金額在結帳時由後端計算
// 季節折扣看特價後的小計，免運看再扣掉季節折扣後的金額
const discounted = computed(() => cart.discounts
  .filter((d) => d.type === 'seasonal' && subtotal.value >= d.threshold)
  .reduce((amount, d) => Math.round(amount * d.rate), subtotal.value))
const freeShipping = computed(() => cart.discounts.some((d) => d.type === 'shipping' && discounted.value >= d.threshold))
const hints = computed(() => cart.discounts.map(({ code, type, threshold, rate }) => {
  const [name, amount] = type === 'shipping'
    ? ['免運', discounted.value]
    : [` ${code} 整筆 ${discountLabel(1, rate)} 折`, subtotal.value]
  return amount >= threshold ? `已達${name}門檻` : `再買 ${money(threshold - amount)} 可享${name}`
}))

const message = ref('')
async function change(action) {
  if (cart.busy) return
  message.value = ''
  try {
    await action()
  } catch (e) {
    message.value = errorMessage(e)
    cart.load() // 失敗多半是庫存或上架狀態變了，更新畫面
  }
}
// 庫存變少時，按一次「−」直接降到可購買的數量
const changeQuantity = (item, diff) =>
  change(() => cart.setQty(item.productid, Math.max(1, Math.min(item.qty + diff, item.product.maxQty))))
const removeItem = (item) => change(async () => {
  await cart.removeItem(item.productid)
  select([item.productid], true) // 之後再加入時恢復預設的勾選
})

const checkout = () =>
  router.push({ name: 'checkout', query: { items: selectedItems.value.map((item) => item.productid).join(',') } })

// 常一起買：購物車還沒有的零組件，每個分類挑最新的一項。只是輔助資訊，載入失敗時不顯示
const components = ref([])
fetchProducts({ category: 'components', in_stock: true })
  .then(({ products }) => (components.value = products))
  .catch(() => {})
const recommendations = computed(() => {
  const seen = new Set(cart.items.map((item) => item.product.category))
  return components.value
    .filter(({ category, maxQty }) => maxQty > 0 && !seen.has(category) && seen.add(category))
    .slice(0, 4)
})
</script>

<template>
  <section class="mx-auto max-w-[1200px] px-4 py-8 text-ink">
    <nav aria-label="麵包屑" class="text-xs text-gray-400">
      <RouterLink :to="{ name: 'home' }" class="hover:text-ink">首頁</RouterLink>
      <span class="mx-2">/</span>
      <span>購物車</span>
    </nav>

    <h1 class="sr-only">購物車</h1>
    <CheckoutSteps :current="1" />

    <div v-if="cart.status === 'error'" role="alert" class="py-24 text-center">
      <p class="text-lg font-bold">購物車載入失敗</p>
      <button type="button" class="mt-6 cursor-pointer text-sm underline" @click="cart.load">重新載入</button>
    </div>
    <p v-else-if="cart.status !== 'ready'" role="status" class="py-24 text-center text-sm text-muted">載入中…</p>

    <div v-else class="mt-5 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div>
        <div v-if="hints.length" class="mb-3 rounded-md bg-[#e6f0e9] px-4 py-3 text-xs leading-5 text-stock">
          {{ hints.join('，') }}
        </div>

        <p v-if="message" role="alert" class="mb-3 text-sm text-sale">{{ message }}</p>
        <div class="overflow-hidden rounded-lg border border-line bg-white">
          <div class="grid grid-cols-[minmax(0,1fr)_80px_90px_90px_24px] items-center gap-3 border-b border-line px-5 py-4 text-xs text-gray-400 max-md:hidden">
            <label class="flex items-center gap-3 text-gray-600">
              <input type="checkbox" class="h-4 w-4 accent-[#526675]" :checked="allSelected" :disabled="!selectable.length" @change="selectAll" />
              全選（{{ cart.items.length }}）
            </label>
            <span>單價</span><span>數量</span><span>小計</span><span />
          </div>
          <label v-if="cart.items.length" class="flex items-center gap-3 border-b border-line px-4 py-3 text-xs text-gray-600 md:hidden">
            <input type="checkbox" class="h-4 w-4 accent-[#526675]" :checked="allSelected" :disabled="!selectable.length" @change="selectAll" />
            全選（{{ cart.items.length }}）
          </label>
          <ul v-if="cart.items.length" class="divide-y divide-line">
            <li v-for="item in cart.items" :key="item.productid" class="grid grid-cols-[minmax(0,1fr)_80px_90px_90px_24px] items-center gap-3 px-5 py-5 max-md:grid-cols-[minmax(0,1fr)_auto] max-md:gap-y-4 max-md:px-4">
              <div class="flex min-w-0 items-center gap-3">
                <input type="checkbox" :checked="isSelected(item)" :disabled="!!item.issue" :aria-label="`選擇 ${item.product.name}`" class="h-4 w-4 shrink-0 accent-[#526675]" @change="select([item.productid], $event.target.checked)" />
                <ProductThumb :product="item.product" class="h-16 w-16" />
                <div class="min-w-0 text-sm">
                  <p class="font-medium">{{ item.product.name }}</p>
                  <div class="mt-1 flex flex-wrap items-center gap-2 text-xs text-gray-400">
                    <span v-if="item.product.model">{{ item.product.model }}</span>
                    <span v-if="item.product.promotion" class="rounded bg-[#f5ebe8] px-2 py-1 text-sale">{{ item.product.promotion }}</span>
                  </div>
                  <p v-if="item.issue" class="mt-1 text-xs font-medium text-red-500">{{ ISSUES[item.issue] }}</p>
                  <p v-else class="mt-1 text-xs" :class="stockStatus(item.product.availableQty).textClass">{{ stockStatus(item.product.availableQty).label }}</p>
                </div>
              </div>
              <div class="text-sm max-md:col-start-1 max-md:pl-7">
                <span class="font-medium">{{ money(unitPrice(item.product)) }}</span>
                <span v-if="item.product.salePrice" class="block text-xs text-gray-400 line-through">{{ money(item.product.price) }}</span>
              </div>
              <div class="inline-flex w-fit items-center rounded border border-line text-sm max-md:col-start-1 max-md:row-start-3 max-md:ml-7">
                <button type="button" class="h-8 w-8 disabled:text-gray-300" :aria-label="`減少 ${item.product.name} 數量`" :disabled="cart.busy || item.qty <= 1 || !item.product.maxQty || item.issue === 'off_shelf'" @click="changeQuantity(item, -1)">−</button>
                <span class="min-w-6 text-center">{{ item.qty }}</span>
                <button type="button" class="h-8 w-8 disabled:text-gray-300" :aria-label="`增加 ${item.product.name} 數量`" :disabled="cart.busy || item.qty >= item.product.maxQty || item.issue === 'off_shelf'" @click="changeQuantity(item, 1)">+</button>
              </div>
              <div class="text-sm font-bold max-md:col-start-2 max-md:row-start-3">
                {{ money(unitPrice(item.product) * item.qty) }}
                <span v-if="item.product.isBogo" class="block text-xs font-normal text-gray-400">另贈 {{ item.qty }} 件</span>
              </div>
              <button type="button" class="text-xl text-gray-400 hover:text-ink max-md:col-start-2 max-md:row-start-1" :aria-label="`移除 ${item.product.name}`" :disabled="cart.busy" @click="removeItem(item)">×</button>
            </li>
          </ul>
          <p v-else class="px-5 py-12 text-center text-sm text-gray-500">購物車目前沒有商品。</p>
        </div>
        <RouterLink :to="{ name: 'products' }" class="mt-5 inline-block text-xs text-gray-500 hover:text-ink">← 繼續購物</RouterLink>
      </div>

      <aside class="rounded-lg border border-line bg-white p-6">
        <h2 class="text-base font-bold">訂單摘要</h2>
        <dl class="mt-5 space-y-4 text-sm">
          <div class="flex justify-between gap-3"><dt>商品小計（{{ selectedCount }} 件）</dt><dd>{{ money(subtotal) }}</dd></div>
          <div class="flex justify-between gap-3"><dt>運費</dt><dd>{{ freeShipping ? '免運' : '結帳時計算' }}</dd></div>
          <div class="flex justify-between gap-3"><dt>稅額（5%）</dt><dd>結帳時計算</dd></div>
          <div class="flex justify-between gap-3 text-gray-400"><dt>折扣碼、沙幣折抵</dt><dd>結帳時使用</dd></div>
          <div class="flex items-center justify-between gap-3 border-t border-line pt-4 font-bold">
            <dt>預估商品金額</dt><dd class="text-xl">{{ money(subtotal) }}</dd>
          </div>
        </dl>
        <button type="button" :disabled="cart.busy || !selectedItems.length" class="mt-5 w-full cursor-pointer rounded bg-primary px-4 py-3 text-sm font-medium text-white hover:bg-ink disabled:cursor-not-allowed disabled:opacity-50" @click="checkout">前往結帳</button>
        <p class="mt-3 text-xs leading-5 text-gray-400">加入購物車不會保留庫存，價格與優惠以結帳時為準。</p>
      </aside>
    </div>

    <section v-if="cart.status === 'ready' && recommendations.length" class="mt-16">
      <h2 class="text-xl font-bold">常一起買</h2>
      <ul class="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <li v-for="product in recommendations" :key="product.productid" class="relative">
          <ProductCard :product="product" />
          <button type="button" class="absolute right-4 bottom-8 flex h-8 w-8 items-center justify-center rounded-full border border-line bg-white text-lg text-gray-400 hover:border-ink hover:text-ink" :aria-label="`加入購物車：${product.name}`" :disabled="cart.busy" @click="change(() => cart.addItem(product.productid, 1))">+</button>
        </li>
      </ul>
    </section>
  </section>
</template>
