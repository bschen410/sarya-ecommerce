<script setup>
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { products } from '@/mocks/products'
import { categories } from '@/mocks/categories'
import { discountLabel } from '@/utils/price'
import { useAuthStore } from '@/stores/auth'
import { useCartStore } from '@/stores/cart'
import QuantityStepper from '@/components/QuantityStepper.vue'
import ProductCard from '@/components/ProductCard.vue'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const cart = useCartStore()
const product = computed(() => products.find((p) => p.productid === Number(route.params.id)))
const category = computed(() => categories.find((c) => c.code === product.value.category))

const tabs = [
  { value: 'intro', label: '商品介紹' },
  { value: 'specs', label: '規格' },
  { value: 'reviews', label: '評價' },
]
const tab = ref('intro')
const related = computed(() =>
  products.filter((p) => p.category === product.value.category && p.productid !== product.value.productid).slice(0, 4),
)

const purchaseInfo = computed(() => [
  ['保固', `${product.value.warrantyMonths} 個月`],
  ['配送', '宅配、超商取貨'], // PLS-F-002
  ['付款', '信用卡、ATM 轉帳'], // PLS-F-001
])
const specRows = computed(() => [
  ['品牌', product.value.brand],
  ['型號', product.value.model],
  ...Object.entries(product.value.specs),
  ['保固', `${product.value.warrantyMonths} 個月`],
  ['序號管理', product.value.snRequired ? '是' : '否'],
])

const qty = ref(1)
const message = ref('')
// 可加入上限 = 可售數量 − 購物車已有數量（SCS-F-002、BR-004）
const maxQty = computed(() => Math.max(product.value.availableQty - cart.qtyOf(product.value.productid), 0))

// 加入購物車前須登入（SRS 1.2）；購物車只屬於會員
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
      <nav aria-label="目前位置" class="text-xs text-muted">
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

      <div class="mt-6 grid grid-cols-12 gap-14">
        <!-- SRS 每個商品只有一張圖 -->
        <div class="relative col-span-5 flex aspect-square items-center justify-center overflow-hidden rounded-2xl border border-line bg-white">
          <span v-if="product.salePrice" class="absolute top-4 left-4 rounded bg-sale/10 px-2 py-1 text-xs text-sale">
            限時 {{ discountLabel(product.price, product.salePrice) }} 折
          </span>
          <img v-if="product.image" :src="product.image" :alt="product.name" class="h-full w-full object-contain" />
          <svg v-else width="96" height="96" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"
            stroke-linecap="round" stroke-linejoin="round" class="text-gray-300" aria-hidden="true">
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <circle cx="9" cy="9" r="2" />
            <path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21" />
          </svg>
        </div>

        <div class="col-span-7">
          <h1 class="text-3xl leading-snug font-bold text-ink">{{ product.name }}</h1>

          <div class="mt-6 rounded-xl border border-line bg-white p-6">
            <div v-if="product.salePrice" class="flex flex-wrap items-baseline gap-3">
              <p class="text-3xl font-semibold text-sale">NT${{ product.salePrice.toLocaleString() }}</p>
              <p class="text-sm text-muted line-through">NT${{ product.price.toLocaleString() }}</p>
              <span class="rounded bg-sale/10 px-2 py-0.5 text-xs text-sale">省 NT${{ (product.price - product.salePrice).toLocaleString() }}</span>
            </div>
            <p v-else class="text-3xl font-semibold text-ink">NT${{ product.price.toLocaleString() }}</p>
          </div>

          <!-- 團隊決定：只顯示有貨 / 缺貨，不顯示數量 -->
          <p class="mt-5 flex items-center gap-2 text-sm font-medium" :class="product.availableQty > 0 ? 'text-ink' : 'text-red-400'">
            <span class="h-2 w-2 rounded-full" :class="product.availableQty > 0 ? 'bg-stock' : 'bg-current'" aria-hidden="true"></span>
            {{ product.availableQty > 0 ? '現貨' : '缺貨' }}
          </p>

          <div class="mt-4 flex gap-3">
            <QuantityStepper v-model="qty" :max="maxQty" :disabled="maxQty === 0" />
            <button
              type="button"
              class="h-12 flex-1 cursor-pointer rounded-md border border-line-strong text-sm font-medium text-ink hover:border-ink disabled:cursor-not-allowed disabled:opacity-40"
              :disabled="maxQty === 0"
              @click="addToCart"
            >
              加入購物車
            </button>
            <button
              type="button"
              class="h-12 flex-1 cursor-pointer rounded-md bg-primary text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
              :disabled="maxQty === 0"
              @click="buyNow"
            >
              直接購買
            </button>
          </div>
          <!-- role="status"：內容改變時螢幕閱讀器會唸出來 -->
          <p role="status" class="mt-2 min-h-5 text-sm text-muted">
            <template v-if="message">{{ message }}</template>
            <template v-else-if="product.availableQty > 0 && maxQty === 0">購物車裡已有全部可售數量</template>
          </p>

          <dl class="mt-4 space-y-3 border-t border-line pt-6 text-sm">
            <div v-for="[label, value] in purchaseInfo" :key="label" class="flex">
              <dt class="w-16 shrink-0 text-muted">{{ label }}</dt>
              <dd class="text-body">{{ value }}</dd>
            </div>
          </dl>
        </div>
      </div>

      <div role="tablist" class="mt-16 flex gap-8 border-b border-line text-base">
        <button
          v-for="t in tabs"
          :key="t.value"
          type="button"
          role="tab"
          :aria-selected="tab === t.value"
          class="-mb-px cursor-pointer border-b-2 pb-3"
          :class="tab === t.value ? 'border-ink font-medium text-ink' : 'border-transparent text-muted hover:text-ink'"
          @click="tab = t.value"
        >
          {{ t.label }}
        </button>
      </div>

      <!-- description 可能很長；用 {{ }} 顯示會自動跳脫，不可改用 v-html（WMBS-N-504） -->
      <p v-if="tab === 'intro'" role="tabpanel" class="mt-6 text-sm leading-7 whitespace-pre-line text-body">
        {{ product.description || '尚無商品介紹' }}
      </p>

      <div v-else-if="tab === 'specs'" role="tabpanel" class="mt-6 overflow-hidden rounded-xl border border-line bg-white">
        <dl class="-mb-px grid grid-cols-2 text-sm">
          <div v-for="[label, value] in specRows" :key="label" class="flex border-b border-line px-6 py-4">
            <dt class="w-32 shrink-0 text-muted">{{ label }}</dt>
            <dd class="font-medium text-ink">{{ value }}</dd>
          </div>
        </dl>
      </div>

      <!-- 只有購買且訂單已結案的會員可評價（BR-019） -->
      <p v-else role="tabpanel" class="mt-6 py-16 text-center text-sm text-muted">目前還沒有評價</p>

      <section v-if="related.length" class="mt-20">
        <h2 class="text-2xl font-bold text-ink">同類商品</h2>
        <ul class="mt-6 grid auto-rows-fr grid-cols-4 gap-4">
          <li v-for="p in related" :key="p.productid">
            <ProductCard :product="p" />
          </li>
        </ul>
      </section>
    </template>

    <div v-else class="py-24 text-center">
      <p class="text-lg font-bold text-ink">商品不存在</p>
      <p class="mt-2 text-sm text-muted">這個商品可能已下架，或網址有誤。</p>
      <RouterLink :to="{ name: 'products' }" class="mt-6 inline-block text-sm text-ink underline">
        回商品列表
      </RouterLink>
    </div>
  </section>
</template>
