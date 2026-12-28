<script setup>
import { computed, ref } from 'vue'
import { useCartStore } from '@/stores/cart'
import { cartProducts, recommendedProductIds } from '@/mocks/cart'
import ProductCard from '@/components/ProductCard.vue'
import ProductIcon from '@/components/ProductIcon.vue'

const cart = useCartStore()
cart.initializeDemo()

const selectedIds = ref(cart.items.map((item) => item.productid))
const productsById = new Map(cartProducts.map((product) => [product.productid, product]))
const items = computed(() => cart.items.map((item) => ({
  ...item,
  product: cart.products[item.productid] ?? productsById.get(item.productid), // 示範商品才用假資料
})))
const selectedItems = computed(() => items.value.filter((item) => selectedIds.value.includes(item.productid)))
const selectedCount = computed(() => selectedItems.value.reduce((sum, item) => sum + item.qty, 0))
const subtotal = computed(() => selectedItems.value.reduce(
  (sum, item) => sum + (item.product.salePrice ?? item.product.price) * item.qty, 0,
))
const allSelected = computed(() => items.value.length > 0 && selectedItems.value.length === items.value.length)
const recommendations = recommendedProductIds.map((id) => productsById.get(id))
const money = (amount) => `NT$${amount.toLocaleString('zh-TW')}`

function selectAll(event) {
  selectedIds.value = event.target.checked ? items.value.map((item) => item.productid) : []
}

function changeQuantity(productid, change) {
  cart.setItems(cart.items.map((item) => item.productid === productid
    ? { ...item, qty: Math.max(1, item.qty + change) }
    : item))
}

function removeItem(productid) {
  cart.setItems(cart.items.filter((item) => item.productid !== productid))
  selectedIds.value = selectedIds.value.filter((id) => id !== productid)
}

function addItem(productid) {
  const existing = cart.items.find((item) => item.productid === productid)
  if (existing) changeQuantity(productid, 1)
  else cart.setItems([...cart.items, { productid, qty: 1 }])
  if (!selectedIds.value.includes(productid)) selectedIds.value.push(productid)
}
</script>

<template>
  <section class="mx-auto max-w-[1200px] px-4 py-8 text-ink">
    <nav aria-label="麵包屑" class="text-xs text-gray-400">
      <RouterLink :to="{ name: 'home' }" class="hover:text-ink">首頁</RouterLink>
      <span class="mx-2">/</span>
      <span>購物車</span>
    </nav>

    <h1 class="sr-only">購物車</h1>
    <ol aria-label="結帳進度" class="mt-9 grid grid-cols-3 border-b border-line text-xs sm:text-sm">
      <li class="-mb-px flex items-center gap-2 border-b-2 border-ink pb-4 font-bold">
        <span class="flex h-5 w-5 items-center justify-center rounded-full bg-ink text-xs text-white">1</span>購物車
      </li>
      <li class="flex items-center gap-2 pb-4 text-gray-400">
        <span class="flex h-5 w-5 items-center justify-center rounded-full bg-media text-xs">2</span>填寫資料與付款
      </li>
      <li class="flex items-center gap-2 pb-4 text-gray-400">
        <span class="flex h-5 w-5 items-center justify-center rounded-full bg-media text-xs">3</span>完成訂單
      </li>
    </ol>

    <p class="mt-5 text-xs text-gray-500" role="note">目前顯示示範商品，購物車資料不會儲存，結帳功能尚未開放。</p>

    <div class="mt-4 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div>
        <div class="rounded-md bg-[#e6f0e9] px-4 py-3 text-xs leading-5 text-stock">
          <template v-if="subtotal >= 3000">已達免運門檻</template>
          <template v-else>再買 {{ money(3000 - subtotal) }} 即可達免運門檻</template>
          <template v-if="subtotal < 20000">，再買 {{ money(20000 - subtotal) }} 可用 SEASON90 整筆 9 折</template>
          <template v-else>，已達 SEASON90 整筆 9 折門檻</template>
        </div>

        <div class="mt-3 overflow-hidden rounded-lg border border-line bg-white">
          <div class="grid grid-cols-[minmax(0,1fr)_120px_100px_100px_24px] items-center gap-3 border-b border-line px-5 py-4 text-xs text-gray-400 max-md:hidden">
            <label class="flex items-center gap-3 text-gray-600">
              <input type="checkbox" class="h-4 w-4 accent-[#526675]" :checked="allSelected" :disabled="!items.length" @change="selectAll" />
              全選（{{ items.length }}）
            </label>
            <span>單價</span><span>數量</span><span>小計</span><span />
          </div>
          <label v-if="items.length" class="flex items-center gap-3 border-b border-line px-4 py-3 text-xs text-gray-600 md:hidden">
            <input type="checkbox" class="h-4 w-4 accent-[#526675]" :checked="allSelected" @change="selectAll" />
            全選（{{ items.length }}）
          </label>
          <ul v-if="items.length" class="divide-y divide-line">
            <li v-for="item in items" :key="item.productid" class="grid grid-cols-[minmax(0,1fr)_120px_100px_100px_24px] items-center gap-3 px-5 py-5 max-md:grid-cols-[minmax(0,1fr)_auto] max-md:gap-y-4 max-md:px-4">
              <div class="flex min-w-0 items-center gap-3">
                <input v-model="selectedIds" type="checkbox" :value="item.productid" :aria-label="`選擇 ${item.product.name}`" class="h-4 w-4 shrink-0 accent-[#526675]" />
                <div class="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg bg-media text-[#8da2b1]">
                  <ProductIcon :type="item.product.icon" class="h-9 w-9" />
                </div>
                <div class="min-w-0 text-sm">
                  <p class="font-medium">{{ item.product.name }}</p>
                  <div class="mt-1 flex flex-wrap items-center gap-2 text-xs text-gray-400">
                    <span v-if="item.product.model">{{ item.product.model }}</span>
                    <span v-if="item.product.promotion" class="rounded bg-[#f5ebe8] px-2 py-1 text-sale">{{ item.product.promotion }}</span>
                  </div>
                  <p class="mt-1 text-xs text-stock">現貨</p>
                </div>
              </div>
              <div class="text-sm max-md:col-start-1 max-md:pl-7">
                <span class="font-medium">{{ money(item.product.salePrice ?? item.product.price) }}</span>
                <span v-if="item.product.salePrice" class="block text-xs text-gray-400 line-through">{{ money(item.product.price) }}</span>
              </div>
              <div class="inline-flex w-fit items-center rounded border border-line text-sm max-md:col-start-1 max-md:row-start-3 max-md:ml-7">
                <button type="button" class="h-8 w-8 disabled:text-gray-300" :aria-label="`減少 ${item.product.name} 數量`" :disabled="item.qty <= 1" @click="changeQuantity(item.productid, -1)">−</button>
                <span class="min-w-6 text-center">{{ item.qty }}</span>
                <button type="button" class="h-8 w-8" :aria-label="`增加 ${item.product.name} 數量`" @click="changeQuantity(item.productid, 1)">+</button>
              </div>
              <div class="text-sm font-bold max-md:col-start-2 max-md:row-start-3">
                {{ money((item.product.salePrice ?? item.product.price) * item.qty) }}
                <span v-if="item.product.note" class="block text-xs font-normal text-gray-400">{{ item.product.note }}</span>
              </div>
              <button type="button" class="text-xl text-gray-400 hover:text-ink max-md:col-start-2 max-md:row-start-1" :aria-label="`移除 ${item.product.name}`" @click="removeItem(item.productid)">×</button>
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
          <div class="flex justify-between gap-3"><dt>運費</dt><dd>{{ subtotal >= 3000 ? '免運' : '結帳時計算' }}</dd></div>
          <div class="flex justify-between gap-3 text-gray-400"><dt>折扣碼、沙幣折抵</dt><dd>結帳時使用</dd></div>
          <div class="flex items-center justify-between gap-3 border-t border-line pt-4 font-bold">
            <dt>{{ subtotal >= 3000 ? '預估總額' : '預估商品金額' }}</dt><dd class="text-xl">{{ money(subtotal) }}</dd>
          </div>
        </dl>
        <button type="button" disabled class="mt-5 w-full cursor-not-allowed rounded bg-[#526675] px-4 py-3 text-sm font-medium text-white opacity-70">前往結帳</button>
        <p class="mt-3 text-xs leading-5 text-gray-400">結帳功能尚未開放；運費、優惠及庫存以後端資料為準。</p>
      </aside>
    </div>

    <section class="mt-16">
      <h2 class="text-xl font-bold">常一起買</h2>
      <ul class="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <li v-for="product in recommendations" :key="product.productid" class="relative">
          <ProductCard :product="product">
            <template #media>
              <div class="flex h-full items-center justify-center text-[#8da2b1]">
                <ProductIcon :type="product.icon" class="h-12 w-12" />
              </div>
            </template>
            <template #details>
              <p class="mt-2 text-xs text-gray-400">{{ product.specs }}</p>
            </template>
          </ProductCard>
          <button type="button" class="absolute right-4 bottom-8 flex h-8 w-8 items-center justify-center rounded-full border border-line bg-white text-lg text-gray-400 hover:border-ink hover:text-ink" :aria-label="`加入購物車：${product.name}`" @click="addItem(product.productid)">+</button>
        </li>
      </ul>
    </section>
  </section>
</template>
