<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { errorMessage } from '@/api/client'
import { fetchProducts } from '@/api/products'
import { useAuthStore } from '@/stores/auth'
import { useCartStore } from '@/stores/cart'
import { useCatalogStore } from '@/stores/catalog'
import { discountLabel, money } from '@/utils/price'
import { categoryIcon } from '@/utils/categoryIcons'
import HomeProductCard from '@/components/HomeProductCard.vue'

const router = useRouter()
const auth = useAuthStore()
const cart = useCartStore()
const catalog = useCatalogStore()

const products = ref([])
const loading = ref(false)
const error = ref(null)
const cartNotice = ref('')
const addedProductId = ref(null)
const now = ref(Date.now())
const activeSlide = ref(0)
const carouselPaused = ref(false)

let tickTimer = null
let slideTimer = null
let addedTimer = null
let noticeTimer = null

const FEATURED_CATEGORIES = [
  { code: 'cpu', fallbackName: 'CPU 處理器' },
  { code: 'motherboard', fallbackName: '主機板' },
  { code: 'memory', fallbackName: '記憶體' },
  { code: 'gpu', fallbackName: '顯示卡' },
  { code: 'storage', fallbackName: '儲存裝置' },
  { code: 'psu', fallbackName: '電源供應器' },
  { code: 'case', fallbackName: '機殼' },
  { code: 'cooler', fallbackName: '散熱器' },
  { code: 'monitor', fallbackName: '螢幕' },
  { code: 'keyboard', fallbackName: '鍵盤' },
  { code: 'mouse', fallbackName: '滑鼠' },
  { code: 'laptop', fallbackName: '筆記型電腦' },
]

const BUILD_STEPS = [
  { num: '01', title: '選 CPU 與主機板', note: '自動篩出相同腳位' },
  { num: '02', title: '補齊記憶體、顯卡、儲存', note: '即時總價' },
  { num: '03', title: '確認電源瓦數', note: '依顯卡建議功率提示' },
]

function collectDescendantCodes(node, set) {
  set.add(node.code)
  for (const child of node.children ?? []) {
    collectDescendantCodes(child, set)
  }
}

function findCategoryNode(code, nodes = catalog.categories) {
  for (const node of nodes) {
    if (node.code === code) return node
    const found = findCategoryNode(code, node.children ?? [])
    if (found) return found
  }
  return null
}

// 12 個精選分類格：名稱與商品數（含子分類）皆由 API 資料計算
const categoryTiles = computed(() =>
  FEATURED_CATEGORIES.map(({ code, fallbackName }) => {
    const node = findCategoryNode(code)
    const codes = new Set([code])
    if (node) collectDescendantCodes(node, codes)
    else if (code === 'storage') {
      codes.add('ssd')
      codes.add('hdd')
    }
    const count = products.value.filter((p) => codes.has(p.category)).length
    return {
      code,
      name: node?.name ?? fallbackName,
      icon: categoryIcon(code),
      count,
    }
  }),
)

const promoProducts = computed(() =>
  products.value.filter((p) => p.salePrice !== null || p.isBogo).slice(0, 5),
)

// Hero 右側輪播商品：優先顯示有商品圖或特價中的商品，最多 5 筆
const heroSlides = computed(() => {
  const withImage = products.value.filter((p) => p.image)
  const source = withImage.length ? withImage : promoProducts.value.length ? promoProducts.value : products.value
  return source.slice(0, 5)
})

const currentSlide = computed(() => heroSlides.value[activeSlide.value] ?? null)

watch(heroSlides, (slides) => {
  if (activeSlide.value >= slides.length) activeSlide.value = 0
})

function nextSlide() {
  if (heroSlides.value.length <= 1) return
  activeSlide.value = (activeSlide.value + 1) % heroSlides.value.length
}

function prevSlide() {
  if (heroSlides.value.length <= 1) return
  activeSlide.value = (activeSlide.value - 1 + heroSlides.value.length) % heroSlides.value.length
}

function goToSlide(index) {
  activeSlide.value = index
}

const newArrivals = computed(() => products.value.slice(0, 8))

// 最快結束的活動倒數
const countdown = computed(() => {
  const endTimes = promoProducts.value
    .map((p) => (p.promotionEndDate ? new Date(p.promotionEndDate).getTime() : NaN))
    .filter((ts) => Number.isFinite(ts) && ts > now.value)
  if (!endTimes.length) return null
  const diffMs = Math.max(0, Math.min(...endTimes) - now.value)
  const totalMinutes = Math.floor(diffMs / 60000)
  const days = Math.floor(totalMinutes / (60 * 24))
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60)
  const minutes = totalMinutes % 60
  return {
    days: String(days).padStart(2, '0'),
    hours: String(hours).padStart(2, '0'),
    minutes: String(minutes).padStart(2, '0'),
  }
})

// 活動摘要列：依活動說明分組，最多顯示 3 筆
const activePromotions = computed(() => {
  const seen = new Map()
  for (const p of products.value) {
    if (!p.promotion) continue
    const key = `${p.promotion}|${p.promotionEndDate ?? ''}`
    if (seen.has(key)) continue
    const tag = p.isBogo ? '買一送一' : p.salePrice ? `${discountLabel(p.price, p.salePrice)} 折` : '特價'
    const endTs = p.promotionEndDate ? new Date(p.promotionEndDate).getTime() : NaN
    const daysLeft = Number.isFinite(endTs) ? Math.max(1, Math.ceil((endTs - now.value) / 86400000)) : null
    seen.set(key, {
      key,
      tag,
      description: p.promotion,
      daysLeft,
      category: p.category,
    })
    if (seen.size >= 3) break
  }
  return [...seen.values()]
})

async function load() {
  loading.value = true
  error.value = null
  try {
    const [, result] = await Promise.all([
      catalog.fetchCategories(),
      fetchProducts({ sort: 'newest' }),
    ])
    products.value = result.products
  } catch (e) {
    error.value = e
  } finally {
    loading.value = false
  }
}

function showNotice(msg) {
  cartNotice.value = msg
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => {
    cartNotice.value = ''
  }, 3000)
}

async function quickAdd(product) {
  if (!auth.isLoggedIn) {
    router.push({ name: 'login', query: { redirect: '/' } })
    return
  }
  if (!auth.roles.includes('customer')) {
    showNotice('僅會員帳號可使用購物車')
    return
  }
  try {
    await cart.addItem(product.productid, 1)
    addedProductId.value = product.productid
    clearTimeout(addedTimer)
    addedTimer = setTimeout(() => {
      addedProductId.value = null
    }, 1500)
  } catch (e) {
    showNotice(errorMessage(e))
  }
}

onMounted(() => {
  load()
  tickTimer = setInterval(() => {
    now.value = Date.now()
  }, 60000)
  slideTimer = setInterval(() => {
    if (!carouselPaused.value) nextSlide()
  }, 4000)
})

onUnmounted(() => {
  clearInterval(tickTimer)
  clearInterval(slideTimer)
  clearTimeout(addedTimer)
  clearTimeout(noticeTimer)
})
</script>

<template>
  <div>
    <!-- Hero 區 -->
    <section class="bg-ink text-[#e9edf1]">
      <div class="mx-auto grid max-w-[1200px] grid-cols-1 items-center gap-12 px-4 py-16 lg:grid-cols-[1.08fr_0.92fr] lg:py-[80px]">
        <div>
          <p class="text-xs font-medium tracking-[1.4px] uppercase text-[#9aa7b3]">
            年終慶 · 至 1/15
          </p>
          <h1 class="mt-5 text-4xl leading-[1.2] font-bold tracking-[-1px] text-[#e9edf1] lg:text-[52px]">
            把每一個零件，<br />
            都挑到剛剛好。
          </h1>
          <p class="mt-5 max-w-[460px] text-base leading-[1.8] text-[#9aa7b3]">
            CPU、顯示卡到機殼一次配齊。滿 NT$20,000 整筆 9 折，結帳輸入
            <strong class="font-semibold tracking-[0.6px] text-[#e9edf1]">SEASON90</strong>。
          </p>

          <div class="mt-8 flex flex-wrap gap-3">
            <a
              href="#build-pc"
              class="inline-flex h-11 items-center justify-center rounded-[6px] bg-white px-6 text-sm font-medium text-ink transition-opacity hover:opacity-90"
            >
              開始線上估價
            </a>
            <RouterLink
              :to="{ name: 'products', query: { category: 'components' } }"
              class="inline-flex h-11 items-center justify-center rounded-[6px] border border-[#3c4853] px-6 text-sm font-medium text-[#e9edf1] transition-colors hover:border-[#9aa7b3]"
            >
              逛零組件
            </RouterLink>
          </div>
        </div>

        <!-- 右側商品圖片自動輪播 -->
        <div
          class="relative overflow-hidden rounded-2xl border border-[#3c4853] bg-[#2e3943]"
          role="region"
          aria-roledescription="carousel"
          aria-label="精選商品輪播"
          @mouseenter="carouselPaused = true"
          @mouseleave="carouselPaused = false"
          @focusin="carouselPaused = true"
          @focusout="carouselPaused = false"
        >
          <template v-if="currentSlide">
            <RouterLink
              :to="{ name: 'product-detail', params: { id: currentSlide.productid } }"
              class="group block"
            >
              <div class="relative flex h-[280px] items-center justify-center bg-[#34414c] p-8 sm:h-[320px]">
                <img
                  v-if="currentSlide.image"
                  :src="currentSlide.image"
                  :alt="currentSlide.name"
                  class="max-h-full max-w-full object-contain transition-transform duration-300 group-hover:scale-105"
                />
                <img
                  v-else
                  :src="categoryIcon(currentSlide.category)"
                  :alt="currentSlide.name"
                  class="h-32 w-32 object-contain brightness-0 invert opacity-75 transition-transform duration-300 group-hover:scale-105"
                />

                <span
                  v-if="currentSlide.salePrice"
                  class="absolute top-4 left-4 rounded bg-[#f3e9e6] px-2.5 py-1 text-xs font-medium text-[#a2685c]"
                >
                  {{ discountLabel(currentSlide.price, currentSlide.salePrice) }} 折
                </span>
                <span
                  v-else-if="currentSlide.isBogo"
                  class="absolute top-4 left-4 rounded bg-[#f3e9e6] px-2.5 py-1 text-xs font-medium text-[#a2685c]"
                >
                  買一送一
                </span>
              </div>

              <div class="flex items-end justify-between gap-4 px-6 py-5">
                <div class="min-w-0">
                  <p class="text-xs tracking-[0.6px] text-[#9aa7b3]">{{ currentSlide.brand }}</p>
                  <p class="mt-1 truncate text-base font-medium text-[#e9edf1] group-hover:text-white">
                    {{ currentSlide.name }}
                  </p>
                </div>
                <div class="shrink-0 text-right">
                  <p v-if="currentSlide.salePrice" class="text-lg font-semibold text-[#e9edf1]">
                    {{ money(currentSlide.salePrice) }}
                  </p>
                  <p v-if="currentSlide.salePrice" class="text-xs text-[#9aa7b3] line-through">
                    {{ money(currentSlide.price) }}
                  </p>
                  <p v-else class="text-lg font-semibold text-[#e9edf1]">
                    {{ money(currentSlide.price) }}
                  </p>
                </div>
              </div>
            </RouterLink>

            <template v-if="heroSlides.length > 1">
              <button
                type="button"
                aria-label="上一個商品"
                class="absolute top-[140px] left-3 flex size-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-ink/70 text-[#e9edf1] transition-colors hover:bg-ink sm:top-[160px]"
                @click="prevSlide"
              >
                ‹
              </button>
              <button
                type="button"
                aria-label="下一個商品"
                class="absolute top-[140px] right-3 flex size-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-ink/70 text-[#e9edf1] transition-colors hover:bg-ink sm:top-[160px]"
                @click="nextSlide"
              >
                ›
              </button>

              <div class="flex items-center justify-center gap-2 pb-4">
                <button
                  v-for="(slide, idx) in heroSlides"
                  :key="slide.productid"
                  type="button"
                  class="h-1.5 cursor-pointer rounded-full transition-all"
                  :class="idx === activeSlide ? 'w-6 bg-white' : 'w-1.5 bg-[#9aa7b3]/50 hover:bg-[#9aa7b3]'"
                  :aria-label="`切換至第 ${idx + 1} 項商品`"
                  :aria-current="idx === activeSlide ? 'true' : undefined"
                  @click="goToSlide(idx)"
                />
              </div>
            </template>
          </template>
          <div v-else class="flex h-[360px] items-center justify-center text-sm text-[#9aa7b3]">
            {{ loading ? '載入精選商品中…' : '尚無精選商品' }}
          </div>
        </div>
      </div>
    </section>

    <!-- 商品分類 -->
    <section class="mx-auto max-w-[1200px] px-4 py-[72px]">
      <div class="flex items-end justify-between gap-4">
        <div>
          <p class="text-xs font-medium tracking-[1.4px] uppercase text-muted">Categories</p>
          <h2 class="mt-1 text-[26px] leading-[1.4] font-bold tracking-[-0.3px] text-[#1d262e]">
            商品分類
          </h2>
        </div>
        <RouterLink
          :to="{ name: 'products' }"
          class="text-sm font-medium text-primary transition-colors hover:text-ink"
        >
          全部商品 →
        </RouterLink>
      </div>

      <ul class="mt-7 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <li v-for="cat in categoryTiles" :key="cat.code">
          <RouterLink
            :to="{ name: 'products', query: { category: cat.code } }"
            class="flex h-full flex-col justify-between rounded-[10px] border border-[#dfe4e9] bg-white p-5 transition-colors hover:border-line-strong"
          >
            <img :src="cat.icon" alt="" class="h-[44px] w-[44px]" aria-hidden="true" />
            <div class="mt-4">
              <p class="text-sm font-medium text-[#1d262e]">{{ cat.name }}</p>
              <p class="mt-0.5 text-xs text-muted">{{ cat.count }} 項商品</p>
            </div>
          </RouterLink>
        </li>
      </ul>
    </section>

    <!-- 限時特價 -->
    <section class="border-y border-[#dfe4e9] bg-white py-[72px]">
      <div class="mx-auto max-w-[1200px] px-4">
        <div class="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p class="text-xs font-medium tracking-[1.4px] uppercase text-muted">Limited offer</p>
            <h2 class="mt-1 text-[26px] leading-[1.4] font-bold tracking-[-0.3px] text-[#1d262e]">
              限時特價
            </h2>
          </div>

          <div v-if="countdown" class="flex items-center gap-3 text-[13px]" aria-label="限時特價倒數">
            <span class="text-muted">最快結束</span>
            <div class="flex items-center gap-1.5 text-body">
              <span class="inline-flex h-[27px] min-w-[33px] items-center justify-center rounded bg-ink px-2 font-semibold text-white">
                {{ countdown.days }}
              </span>
              <span>天</span>
              <span class="inline-flex h-[27px] min-w-[33px] items-center justify-center rounded bg-ink px-2 font-semibold text-white">
                {{ countdown.hours }}
              </span>
              <span>時</span>
              <span class="inline-flex h-[27px] min-w-[33px] items-center justify-center rounded bg-ink px-2 font-semibold text-white">
                {{ countdown.minutes }}
              </span>
              <span>分</span>
            </div>
          </div>
        </div>

        <div v-if="error" role="alert" class="mt-7 rounded-[10px] border border-[#dfe4e9] bg-page py-12 text-center text-sm text-muted">
          <p>商品載入失敗，請稍後再試</p>
          <button type="button" class="mt-3 cursor-pointer text-ink underline" @click="load">
            重新載入
          </button>
        </div>
        <div v-else-if="loading && !products.length" class="mt-7 py-12 text-center text-sm text-muted">
          載入中…
        </div>
        <template v-else-if="promoProducts.length">
          <ul class="mt-7 grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
            <li v-for="product in promoProducts" :key="product.productid">
              <HomeProductCard
                :product="product"
                badge="sale"
                :busy="cart.busy"
                :added="addedProductId === product.productid"
                @add="quickAdd"
              />
            </li>
          </ul>

          <ul v-if="activePromotions.length" class="mt-7 grid grid-cols-1 gap-3 md:grid-cols-3">
            <li v-for="promo in activePromotions" :key="promo.key">
              <RouterLink
                :to="{ name: 'products', query: { category: promo.category } }"
                class="flex items-center gap-3 rounded-[6px] bg-[#f4f6f8] px-4 py-3.5 text-[13px] transition-colors hover:bg-media"
              >
                <span class="shrink-0 rounded bg-[#f3e9e6] px-2 py-0.5 text-xs font-medium text-[#a2685c]">
                  {{ promo.tag }}
                </span>
                <span class="truncate text-[#1d262e]">{{ promo.description }}</span>
                <span v-if="promo.daysLeft !== null" class="ml-auto shrink-0 text-muted">
                  剩 {{ promo.daysLeft }} 天
                </span>
              </RouterLink>
            </li>
          </ul>
        </template>
        <p v-else class="mt-7 py-12 text-center text-sm text-muted">目前沒有進行中的限時特價活動</p>
      </div>
    </section>

    <!-- 新品上架 -->
    <section class="mx-auto max-w-[1200px] px-4 py-[72px]">
      <div class="flex items-end justify-between gap-4">
        <div>
          <p class="text-xs font-medium tracking-[1.4px] uppercase text-muted">New arrivals</p>
          <h2 class="mt-1 text-[26px] leading-[1.4] font-bold tracking-[-0.3px] text-[#1d262e]">
            新品上架
          </h2>
        </div>
        <RouterLink
          :to="{ name: 'products', query: { sort: 'newest' } }"
          class="text-sm font-medium text-primary transition-colors hover:text-ink"
        >
          查看更多 →
        </RouterLink>
      </div>

      <div v-if="loading && !products.length" class="mt-7 py-12 text-center text-sm text-muted">
        載入中…
      </div>
      <ul v-else-if="newArrivals.length" class="mt-7 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <li v-for="product in newArrivals" :key="product.productid">
          <HomeProductCard
            :product="product"
            badge="new"
            :busy="cart.busy"
            :added="addedProductId === product.productid"
            @add="quickAdd"
          />
        </li>
      </ul>
      <p v-else-if="!error" class="mt-7 py-12 text-center text-sm text-muted">目前沒有上架商品</p>
    </section>

    <!-- 線上估價 CTA -->
    <section id="build-pc" class="mx-auto max-w-[1200px] px-4">
      <div class="grid grid-cols-1 items-center gap-10 rounded-2xl bg-ink px-6 py-10 text-[#e9edf1] lg:grid-cols-[1fr_1.15fr_auto] lg:px-14 lg:py-14">
        <div>
          <p class="text-xs font-medium tracking-[1.4px] uppercase text-[#9aa7b3]">Build your PC</p>
          <h2 class="mt-3 text-[28px] leading-[1.4] font-bold tracking-[-0.3px] text-[#e9edf1]">
            自己的電腦，自己配。
          </h2>
          <p class="mt-3 text-sm leading-[1.8] text-[#9aa7b3]">
            依零件類別逐項挑選，系統即時計算總價並提示腳位、記憶體類型與電源瓦數是否相容。估好的清單可一鍵加入購物車。
          </p>
        </div>

        <ol class="divide-y divide-[#3c4853] border-b border-[#3c4853]">
          <li
            v-for="step in BUILD_STEPS"
            :key="step.num"
            class="flex items-center gap-6 py-3.5 text-sm"
          >
            <span class="font-medium text-[#9aa7b3]">{{ step.num }}</span>
            <span class="text-[#e9edf1]">{{ step.title }}</span>
            <span class="ml-auto text-xs text-[#9aa7b3]">{{ step.note }}</span>
          </li>
        </ol>

        <div>
          <RouterLink
            :to="{ name: 'products', query: { category: 'components' } }"
            class="inline-flex h-11 items-center justify-center rounded-[6px] bg-white px-6 text-sm font-medium text-ink transition-opacity hover:opacity-90"
          >
            開始估價
          </RouterLink>
        </div>
      </div>
    </section>

    <!-- 快速加入購物車錯誤提示 -->
    <div
      v-if="cartNotice"
      role="alert"
      class="fixed right-6 bottom-6 z-50 rounded-lg bg-ink px-4 py-3 text-sm text-white shadow-lg"
    >
      {{ cartNotice }}
    </div>
  </div>
</template>
