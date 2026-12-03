<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { products } from '@/mocks/products'
import { categories } from '@/mocks/categories'
import { discountLabel } from '@/utils/price'
import { useAuthStore } from '@/stores/auth'
import { useCartStore } from '@/stores/cart'
import QuantityStepper from '@/components/QuantityStepper.vue'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const cart = useCartStore()
const product = computed(() => products.find((p) => p.productid === Number(route.params.id)))
const category = computed(() => categories.find((c) => c.code === product.value?.category))
const discount = computed(() => discountLabel(product.value.price, product.value.salePrice))
const savings = computed(() => product.value.price - product.value.salePrice)

// 購買數量
const qty = ref(1)
const message = ref('')
const inStock = computed(() => (product.value?.availableQty ?? 0) > 0)
// 可加入的上限 = 可售數量 − 購物車裡已有的數量（SCS-F-002、BR-004）
const maxQty = computed(() => Math.max((product.value?.availableQty ?? 0) - cart.qtyOf(product.value?.productid), 0))

// 從一個商品切到另一個商品時，元件不會重建，要手動重設
watch(
  () => route.params.id,
  () => {
    qty.value = 1
    message.value = ''
  },
)

// 加入購物車前須登入（SRS 1.2：加入購物車和結帳前須經 AMS 註冊或登入）
function addToCart() {
  if (!auth.isLoggedIn) {
    router.push({ name: 'login', query: { redirect: route.fullPath } })
    return false
  }
  if (!auth.roles.includes('customer')) {
    message.value = '只有會員帳號可以購物'
    return false
  }
  cart.addItem(product.value.productid, qty.value)
  qty.value = 1
  message.value = '已加入購物車'
  return true
}

function buyNow() {
  if (addToCart()) router.push({ name: 'cart' })
}
</script>

<template>
  <section class="mx-auto max-w-[1200px] py-8">
    <template v-if="product">
      <!-- 麵包屑 -->
      <nav aria-label="目前位置" class="text-xs text-gray-500">
        <ol class="flex items-center gap-2">
          <li><RouterLink :to="{ name: 'home' }" class="hover:text-ink">首頁</RouterLink></li>
          <template v-if="category">
            <li aria-hidden="true">/</li>
            <li>
              <RouterLink :to="{ name: 'products', query: { category: category.code } }" class="hover:text-ink">
                {{ category.name }}
              </RouterLink>
            </li>
          </template>
        </ol>
      </nav>

      <!-- 左右兩欄：左邊圖片、右邊商品資訊 -->
      <div class="mt-6 grid grid-cols-2 gap-14">
        <!-- 主圖：SRS 每個商品只有一張圖（product.image），沒有圖時顯示佔位圖示 -->
        <div class="relative flex aspect-square items-center justify-center overflow-hidden rounded-xl border border-line bg-white">
          <span v-if="product.salePrice" class="absolute top-4 left-4 rounded bg-sale/10 px-2 py-1 text-xs text-sale">
            限時 {{ discount }} 折
          </span>
          <img v-if="product.image" :src="product.image" :alt="product.name" class="h-full w-full object-contain" />
          <svg v-else width="96" height="96" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"
            stroke-linecap="round" stroke-linejoin="round" class="text-gray-300" aria-hidden="true">
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <circle cx="9" cy="9" r="2" />
            <path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21" />
          </svg>
        </div>

        <div>
          <p class="text-xs text-gray-400">{{ product.brand }}</p>
          <h1 class="mt-1 text-2xl font-bold text-ink">{{ product.name }}</h1>

          <!-- 價格區塊 -->
          <div class="mt-6 rounded-xl border border-line bg-white p-6">
            <div v-if="product.salePrice" class="flex flex-wrap items-baseline gap-3">
              <p class="text-3xl font-bold text-sale">NT${{ product.salePrice.toLocaleString() }}</p>
              <p class="text-sm text-gray-400 line-through">NT${{ product.price.toLocaleString() }}</p>
              <span class="rounded bg-sale/10 px-2 py-0.5 text-xs text-sale">省 NT${{ savings.toLocaleString() }}</span>
            </div>
            <p v-else class="text-3xl font-bold text-ink">NT${{ product.price.toLocaleString() }}</p>
          </div>

          <!-- 庫存狀態：依團隊決定先只顯示有貨 / 缺貨，不顯示數量 -->
          <p class="mt-5 flex items-center gap-2 text-sm font-medium" :class="inStock ? 'text-stock' : 'text-gray-400'">
            <span class="h-2 w-2 rounded-full bg-current" aria-hidden="true"></span>
            {{ inStock ? '現貨' : '缺貨' }}
          </p>

          <!-- 數量與購買按鈕 -->
          <div class="mt-4 flex gap-3">
            <QuantityStepper v-model="qty" :max="maxQty" :disabled="maxQty === 0" />
            <button
              type="button"
              class="h-12 flex-1 cursor-pointer rounded-lg border border-line bg-white text-sm font-medium text-ink hover:border-ink disabled:cursor-not-allowed disabled:opacity-40"
              :disabled="maxQty === 0"
              @click="addToCart"
            >
              加入購物車
            </button>
            <button
              type="button"
              class="h-12 flex-1 cursor-pointer rounded-lg bg-ink text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
              :disabled="maxQty === 0"
              @click="buyNow"
            >
              直接購買
            </button>
          </div>
          <!-- role="status"：內容改變時螢幕閱讀器會唸出來 -->
          <p role="status" class="mt-2 min-h-5 text-sm text-gray-500">
            <template v-if="message">{{ message }}</template>
            <template v-else-if="inStock && maxQty === 0">購物車裡已有全部可售數量</template>
          </p>
        </div>
      </div>
    </template>

    <div v-else class="py-24 text-center">
      <p class="text-lg font-bold text-ink">商品不存在</p>
      <p class="mt-2 text-sm text-gray-500">這個商品可能已下架，或網址有誤。</p>
      <RouterLink :to="{ name: 'products' }" class="mt-6 inline-block text-sm text-ink underline">
        回商品列表
      </RouterLink>
    </div>
  </section>
</template>
