<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { errorMessage } from '@/api/client'
import { fetchQuotationParts } from '@/api/quotation'
import { useAuthStore } from '@/stores/auth'
import { useCartStore } from '@/stores/cart'
import { discountLabel, money } from '@/utils/price'
import { stockStatus } from '@/utils/stock'

const DRAFT_KEY = 'sarya_quotation_draft'

const router = useRouter()
const auth = useAuthStore()
const cart = useCartStore()

const categories = ref([])
const loading = ref(true)
const loadError = ref('')
const submitting = ref(false)
const submitError = ref('')
const submitSuccess = ref(false)

// 每個零件類別的已選項目：{ [categoryCode]: { productid, qty } }
const selections = reactive({})

const unitPrice = (product) => product.salePrice ?? product.price

function saveDraft() {
  try {
    const entries = Object.entries(selections).filter(([, sel]) => sel && sel.productid)
    if (entries.length) {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(Object.fromEntries(entries)))
    } else {
      sessionStorage.removeItem(DRAFT_KEY)
    }
  } catch {
    // sessionStorage 不可用時略過
  }
}

function restoreDraft(loadedCategories) {
  let parsed = null
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY)
    if (raw) parsed = JSON.parse(raw)
  } catch {
    return
  }
  if (!parsed || typeof parsed !== 'object') return

  for (const cat of loadedCategories) {
    const saved = parsed[cat.code]
    if (!saved || !Number.isInteger(saved.productid)) continue
    const product = cat.products.find((p) => p.productid === saved.productid)
    if (!product || product.maxQty <= 0) continue
    const qty = Math.max(1, Math.min(Number(saved.qty) || 1, product.maxQty))
    selections[cat.code] = { productid: product.productid, qty }
  }
}

async function loadParts({ restore = false } = {}) {
  loading.value = true
  loadError.value = ''
  try {
    const loaded = await fetchQuotationParts()
    categories.value = loaded
    if (restore) {
      restoreDraft(loaded)
    } else {
      // 重新載入時清理已下架或無庫存的項目，並校正數量上限
      for (const cat of loaded) {
        const sel = selections[cat.code]
        if (!sel) continue
        const product = cat.products.find((p) => p.productid === sel.productid)
        if (!product || product.maxQty <= 0) {
          delete selections[cat.code]
        } else if (sel.qty > product.maxQty) {
          sel.qty = product.maxQty
        }
      }
      saveDraft()
    }
  } catch (e) {
    loadError.value = errorMessage(e)
  } finally {
    loading.value = false
  }
}

onMounted(() => loadParts({ restore: true }))

function selectedProduct(cat) {
  const sel = selections[cat.code]
  if (!sel) return null
  return cat.products.find((p) => p.productid === sel.productid) ?? null
}

function selectProduct(cat, rawId) {
  submitError.value = ''
  submitSuccess.value = false
  if (!rawId) {
    delete selections[cat.code]
    saveDraft()
    return
  }
  const productid = Number(rawId)
  const product = cat.products.find((p) => p.productid === productid)
  if (!product || product.maxQty <= 0) return
  selections[cat.code] = { productid, qty: 1 }
  saveDraft()
}

function changeQty(cat, diff) {
  const sel = selections[cat.code]
  const product = selectedProduct(cat)
  if (!sel || !product) return
  submitError.value = ''
  submitSuccess.value = false
  sel.qty = Math.max(1, Math.min(sel.qty + diff, product.maxQty))
  saveDraft()
}

function clearCategory(code) {
  submitError.value = ''
  submitSuccess.value = false
  delete selections[code]
  saveDraft()
}

function resetAll() {
  submitError.value = ''
  submitSuccess.value = false
  for (const key of Object.keys(selections)) {
    delete selections[key]
  }
  saveDraft()
}

const selectedList = computed(() =>
  categories.value
    .map((cat) => {
      const product = selectedProduct(cat)
      const sel = selections[cat.code]
      if (!product || !sel) return null
      const originalLineTotal = product.price * sel.qty
      const finalLineTotal = unitPrice(product) * sel.qty
      return {
        categoryCode: cat.code,
        categoryName: cat.name,
        product,
        qty: sel.qty,
        originalLineTotal,
        finalLineTotal,
      }
    })
    .filter(Boolean),
)

const totalCount = computed(() => selectedList.value.reduce((sum, item) => sum + item.qty, 0))
const originalSubtotal = computed(() => selectedList.value.reduce((sum, item) => sum + item.originalLineTotal, 0))
const finalTotal = computed(() => selectedList.value.reduce((sum, item) => sum + item.finalLineTotal, 0))
const specialDiscount = computed(() => originalSubtotal.value - finalTotal.value)

async function addAllToCart() {
  if (!selectedList.value.length || submitting.value) return
  submitError.value = ''
  submitSuccess.value = false

  if (!auth.isLoggedIn) {
    saveDraft()
    router.push({ name: 'login', query: { redirect: '/quotation' } })
    return
  }

  if (!auth.roles.includes('customer')) {
    submitError.value = '僅會員帳號可使用購物車功能'
    return
  }

  submitting.value = true
  try {
    const payload = selectedList.value.map((item) => ({
      productid: item.product.productid,
      quantity: item.qty,
    }))
    await cart.addBatch(payload)
    submitSuccess.value = true
  } catch (e) {
    submitError.value = errorMessage(e)
    loadParts()
  } finally {
    submitting.value = false
  }
}

function optionLabel(product) {
  const status = stockStatus(product.availableQty).label
  const priceText = product.salePrice !== null
    ? `${money(product.salePrice)}（原價 ${money(product.price)}）`
    : money(product.price)
  return `${product.name} — ${priceText} [${status}]`
}
</script>

<template>
  <section class="mx-auto max-w-[1200px] px-4 py-8 text-ink">
    <nav aria-label="麵包屑" class="text-xs text-gray-400">
      <RouterLink :to="{ name: 'home' }" class="hover:text-ink">首頁</RouterLink>
      <span class="mx-2">/</span>
      <span>線上估價</span>
    </nav>

    <div class="mt-4 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold">線上估價（組裝電腦）</h1>
        <p class="mt-1 text-sm text-gray-500">依零組件類別挑選搭配，即時試算金額並一鍵加入購物車。</p>
      </div>
      <button
        type="button"
        class="cursor-pointer rounded border border-line bg-white px-4 py-2 text-xs text-gray-600 hover:border-ink hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
        :disabled="!selectedList.length"
        @click="resetAll"
      >
        全部重設
      </button>
    </div>

    <div v-if="loadError" role="alert" class="py-24 text-center">
      <p class="text-lg font-bold">估價零件載入失敗</p>
      <p class="mt-2 text-sm text-gray-500">{{ loadError }}</p>
      <button type="button" class="mt-6 cursor-pointer text-sm underline" @click="loadParts({ restore: true })">重新載入</button>
    </div>

    <p v-else-if="loading" role="status" class="py-24 text-center text-sm text-muted">載入中…</p>

    <div v-else class="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <!-- 左側：8 大零件類別選擇 -->
      <div class="overflow-hidden rounded-lg border border-line bg-white divide-y divide-line">
        <div v-for="cat in categories" :key="cat.code" class="p-5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <label :for="`part-${cat.code}`" class="text-sm font-bold">{{ cat.name }}</label>
            <button
              v-if="selections[cat.code]"
              type="button"
              class="cursor-pointer text-xs text-gray-400 hover:text-ink"
              :aria-label="`清除 ${cat.name}`"
              @click="clearCategory(cat.code)"
            >
              清除
            </button>
          </div>

          <select
            :id="`part-${cat.code}`"
            :aria-label="`選擇 ${cat.name}`"
            :value="selections[cat.code]?.productid ?? ''"
            class="mt-2 w-full rounded border border-line bg-page px-3 py-2 text-sm"
            @change="selectProduct(cat, $event.target.value)"
          >
            <option value="">— 未選擇 —</option>
            <option
              v-for="product in cat.products"
              :key="product.productid"
              :value="product.productid"
              :disabled="product.maxQty <= 0"
            >
              {{ optionLabel(product) }}
            </option>
          </select>

          <div
            v-if="selectedProduct(cat)"
            class="mt-3 flex flex-wrap items-center justify-between gap-4 rounded-md bg-page px-4 py-3 text-sm"
          >
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <RouterLink
                  :to="{ name: 'product-detail', params: { id: selectedProduct(cat).productid } }"
                  class="font-medium hover:underline"
                >
                  {{ selectedProduct(cat).name }}
                </RouterLink>
                <span
                  class="text-xs font-medium"
                  :class="stockStatus(selectedProduct(cat).availableQty).textClass"
                >
                  {{ stockStatus(selectedProduct(cat).availableQty).label }}
                </span>
                <span
                  v-if="selectedProduct(cat).promotion"
                  class="rounded bg-[#f5ebe8] px-2 py-0.5 text-xs text-sale"
                >
                  {{ selectedProduct(cat).promotion }}
                </span>
              </div>

              <div v-if="selectedProduct(cat).specs.length" class="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-500">
                <span v-for="[specName, specVal] in selectedProduct(cat).specs" :key="specName">
                  {{ specName }}：{{ specVal }}
                </span>
              </div>
            </div>

            <div class="flex items-center gap-4">
              <div class="text-right">
                <div class="font-medium">
                  {{ money(unitPrice(selectedProduct(cat))) }}
                  <span
                    v-if="selectedProduct(cat).salePrice !== null"
                    class="ml-1 rounded bg-[#f5ebe8] px-1.5 py-0.5 text-xs text-sale"
                  >
                    {{ discountLabel(selectedProduct(cat).price, selectedProduct(cat).salePrice) }} 折
                  </span>
                </div>
                <div v-if="selectedProduct(cat).salePrice !== null" class="text-xs text-gray-400 line-through">
                  {{ money(selectedProduct(cat).price) }}
                </div>
              </div>

              <div class="inline-flex items-center rounded border border-line bg-white text-sm">
                <button
                  type="button"
                  class="h-8 w-8 disabled:text-gray-300"
                  :aria-label="`減少 ${cat.name} 數量`"
                  :disabled="selections[cat.code].qty <= 1"
                  @click="changeQty(cat, -1)"
                >
                  −
                </button>
                <span class="min-w-7 text-center">{{ selections[cat.code].qty }}</span>
                <button
                  type="button"
                  class="h-8 w-8 disabled:text-gray-300"
                  :aria-label="`增加 ${cat.name} 數量`"
                  :disabled="selections[cat.code].qty >= selectedProduct(cat).maxQty"
                  @click="changeQty(cat, 1)"
                >
                  +
                </button>
              </div>

              <div class="min-w-24 text-right font-bold">
                {{ money(unitPrice(selectedProduct(cat)) * selections[cat.code].qty) }}
                <span v-if="selectedProduct(cat).isBogo" class="block text-xs font-normal text-gray-400">
                  另贈 {{ selections[cat.code].qty }} 件
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 右側：估價明細與總金額 -->
      <aside class="sticky top-6 rounded-lg border border-line bg-white p-6">
        <h2 class="text-base font-bold">估價明細</h2>

        <ul v-if="selectedList.length" class="mt-4 divide-y divide-line text-sm">
          <li v-for="item in selectedList" :key="item.categoryCode" class="py-2.5">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <span class="text-xs text-gray-400">{{ item.categoryName }}</span>
                <p class="truncate font-medium" :title="item.product.name">{{ item.product.name }}</p>
              </div>
              <div class="shrink-0 text-right">
                <span class="text-xs text-gray-400">× {{ item.qty }}</span>
                <p class="font-medium">{{ money(item.finalLineTotal) }}</p>
              </div>
            </div>
          </li>
        </ul>
        <p v-else class="mt-4 py-6 text-center text-sm text-gray-400">尚未選擇任何零件</p>

        <dl class="mt-4 space-y-3 border-t border-line pt-4 text-sm">
          <div class="flex justify-between gap-3">
            <dt>原價小計（{{ totalCount }} 件）</dt>
            <dd>{{ money(originalSubtotal) }}</dd>
          </div>
          <div v-if="specialDiscount > 0" class="flex justify-between gap-3 text-sale">
            <dt>特價折抵</dt>
            <dd>-{{ money(specialDiscount) }}</dd>
          </div>
          <div class="flex items-center justify-between gap-3 border-t border-line pt-4 font-bold">
            <dt>估價總金額</dt>
            <dd class="text-xl">{{ money(finalTotal) }}</dd>
          </div>
        </dl>

        <p v-if="submitError" role="alert" class="mt-4 rounded bg-[#fdf2f2] px-3 py-2 text-xs text-sale">
          {{ submitError }}
        </p>

        <div v-if="submitSuccess" role="status" class="mt-4 rounded bg-[#e6f0e9] px-3 py-2.5 text-xs text-stock">
          <p class="font-medium">已將所選零件全部加入購物車！</p>
          <RouterLink :to="{ name: 'cart' }" class="mt-1 inline-block font-bold underline">前往購物車 →</RouterLink>
        </div>

        <button
          type="button"
          class="mt-5 w-full cursor-pointer rounded bg-primary px-4 py-3 text-sm font-medium text-white hover:bg-ink disabled:cursor-not-allowed disabled:opacity-50"
          :disabled="!selectedList.length || submitting || cart.busy"
          @click="addAllToCart"
        >
          {{ submitting ? '加入中…' : '全部加入購物車' }}
        </button>

        <p class="mt-3 text-xs leading-5 text-gray-400">
          估價金額不含運費、季節折扣與稅額（5%），實際金額以結帳時為準；加入購物車不會保留庫存。
        </p>
      </aside>
    </div>
  </section>
</template>
