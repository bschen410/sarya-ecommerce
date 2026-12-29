<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { money } from '@/utils/price'

const props = defineProps({
  open: { type: Boolean, default: false },
  discount: { type: Object, default: null },
  products: { type: Array, default: () => [] },
  saving: { type: Boolean, default: false },
  serverError: { type: String, default: '' },
})

const emit = defineEmits(['close', 'submit'])

const todayStr = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date())

const form = reactive({
  code: '',
  type: 'special',
  description: '',
  start_date: '',
  end_date: '',
  threshold: '',
  method: 'rate',
  rate: '',
  productids: [],
})

const productKeyword = ref('')
const errors = reactive({})

function resetForm() {
  Object.keys(errors).forEach((k) => delete errors[k])
  productKeyword.value = ''
  if (props.discount) {
    form.code = props.discount.code ?? ''
    form.type = props.discount.type ?? 'special'
    form.description = props.discount.description ?? ''
    form.start_date = props.discount.start_date ?? ''
    form.end_date = props.discount.end_date ?? ''
    form.threshold = props.discount.threshold ?? ''
    form.method = props.discount.method ?? 'rate'
    form.rate = props.discount.rate ?? ''
    form.productids = (props.discount.products ?? []).map((p) => p.productid)
  } else {
    const today = todayStr()
    form.code = ''
    form.type = 'special'
    form.description = ''
    form.start_date = today
    form.end_date = today
    form.threshold = ''
    form.method = 'rate'
    form.rate = ''
    form.productids = []
  }
}

watch(
  () => [props.open, props.discount],
  ([open]) => {
    if (open) resetForm()
  },
  { immediate: true },
)

// 切換類型時自動對齊合法的 method
watch(
  () => form.type,
  (type) => {
    if (type === 'shipping') form.method = 'free_shipping'
    else if (type === 'seasonal') form.method = 'rate'
    else if (!['rate', 'bogo'].includes(form.method)) form.method = 'rate'
  },
)

const filteredProducts = computed(() => {
  const kw = productKeyword.value.trim().toLowerCase()
  if (!kw) return props.products
  return props.products.filter((p) =>
    `${p.name} ${p.brand} ${p.model ?? ''}`.toLowerCase().includes(kw),
  )
})

const ratePreview = computed(() => {
  const n = Number(form.rate)
  if (!Number.isFinite(n) || n <= 0 || n >= 1) return ''
  const pct = Math.round(n * 100)
  return `${pct % 10 === 0 ? pct / 10 : pct} 折`
})

function toggleProduct(productid, checked) {
  if (checked) {
    if (!form.productids.includes(productid)) form.productids = [...form.productids, productid]
  } else {
    form.productids = form.productids.filter((id) => id !== productid)
  }
}

function validate() {
  Object.keys(errors).forEach((k) => delete errors[k])
  if (!props.discount && form.code.trim()) {
    if (!/^[A-Za-z0-9_-]{3,32}$/.test(form.code.trim())) {
      errors.code = '折扣碼須為 3–32 碼英數字、底線或連字號'
    }
  }
  if (!form.description.trim()) errors.description = '請輸入活動說明'
  if (!form.start_date) errors.start_date = '請選擇開始日期'
  if (!form.end_date) errors.end_date = '請選擇結束日期'
  if (form.start_date && form.end_date && form.end_date < form.start_date) {
    errors.end_date = '結束日期不可早於開始日期'
  }

  if (form.type === 'shipping') {
    const t = Number(form.threshold)
    if (form.threshold === '' || !Number.isFinite(t) || t < 0) {
      errors.threshold = '請輸入 0 以上的免運門檻金額'
    }
  } else if (form.type === 'seasonal') {
    const r = Number(form.rate)
    if (form.rate === '' || !Number.isFinite(r) || r <= 0 || r >= 1) {
      errors.rate = '折扣率須介於 0 與 1 之間（例如 0.9）'
    }
    if (form.threshold !== '' && form.threshold !== null) {
      const t = Number(form.threshold)
      if (!Number.isFinite(t) || t < 0) errors.threshold = '門檻金額必須是 0 以上的數字'
    }
  } else {
    if (form.method === 'rate') {
      const r = Number(form.rate)
      if (form.rate === '' || !Number.isFinite(r) || r <= 0 || r >= 1) {
        errors.rate = '折扣率須介於 0 與 1 之間（例如 0.88）'
      }
    }
    if (!form.productids.length) {
      errors.productids = '特價活動至少需選擇一項適用商品'
    }
  }
  return Object.keys(errors).length === 0
}

function handleSubmit() {
  if (!validate()) return
  const payload = {
    type: form.type,
    description: form.description.trim(),
    start_date: form.start_date,
    end_date: form.end_date,
  }
  if (!props.discount && form.code.trim()) {
    payload.code = form.code.trim().toUpperCase()
  }
  if (form.type === 'shipping') {
    payload.threshold = Number(form.threshold)
  } else if (form.type === 'seasonal') {
    payload.rate = Number(form.rate)
    payload.threshold = form.threshold === '' || form.threshold === null ? null : Number(form.threshold)
  } else {
    payload.method = form.method
    if (form.method === 'rate') payload.rate = Number(form.rate)
    payload.productids = [...form.productids]
  }
  emit('submit', payload)
}
</script>

<template>
  <div
    v-if="open"
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
    role="dialog"
    aria-modal="true"
    :aria-label="discount ? '編輯優惠活動' : '新增優惠活動'"
    @click.self="emit('close')"
  >
    <div class="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-line bg-white p-6 shadow-xl">
      <div class="flex items-center justify-between border-b border-line pb-4">
        <h2 class="text-lg font-bold text-ink">{{ discount ? '編輯優惠活動' : '新增優惠活動' }}</h2>
        <button
          type="button"
          class="cursor-pointer rounded p-1 text-muted hover:bg-page hover:text-ink"
          aria-label="關閉視窗"
          @click="emit('close')"
        >
          ✕
        </button>
      </div>

      <p v-if="serverError" role="alert" class="mt-4 rounded-md bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
        {{ serverError }}
      </p>

      <form class="mt-5 space-y-4" @submit.prevent="handleSubmit">
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label for="disc-code" class="block text-sm font-medium text-ink">折扣碼</label>
            <input
              id="disc-code"
              v-model="form.code"
              type="text"
              maxlength="32"
              :disabled="Boolean(discount)"
              placeholder="留空由系統自動產生"
              class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-white px-3 font-mono text-sm text-ink uppercase outline-none focus:border-primary disabled:bg-page disabled:text-muted"
            />
            <p v-if="errors.code" role="alert" class="mt-1 text-xs text-red-600">{{ errors.code }}</p>
          </div>

          <div>
            <label for="disc-type" class="block text-sm font-medium text-ink">
              活動類型 <span class="text-red-500">*</span>
            </label>
            <select
              id="disc-type"
              v-model="form.type"
              class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            >
              <option value="special">特價活動（指定商品）</option>
              <option value="seasonal">季節折扣（整筆訂單）</option>
              <option value="shipping">免運門檻（運費優惠）</option>
            </select>
          </div>
        </div>

        <div>
          <label for="disc-desc" class="block text-sm font-medium text-ink">
            活動說明 <span class="text-red-500">*</span>
          </label>
          <input
            id="disc-desc"
            v-model="form.description"
            type="text"
            maxlength="255"
            placeholder="例如：顯示卡限時特價 88 折"
            class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
          />
          <p v-if="errors.description" role="alert" class="mt-1 text-xs text-red-600">{{ errors.description }}</p>
        </div>

        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label for="disc-start" class="block text-sm font-medium text-ink">
              開始日期 <span class="text-red-500">*</span>
            </label>
            <input
              id="disc-start"
              v-model="form.start_date"
              type="date"
              class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            />
            <p v-if="errors.start_date" role="alert" class="mt-1 text-xs text-red-600">{{ errors.start_date }}</p>
          </div>

          <div>
            <label for="disc-end" class="block text-sm font-medium text-ink">
              結束日期 <span class="text-red-500">*</span>
            </label>
            <input
              id="disc-end"
              v-model="form.end_date"
              type="date"
              class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            />
            <p v-if="errors.end_date" role="alert" class="mt-1 text-xs text-red-600">{{ errors.end_date }}</p>
          </div>
        </div>

        <!-- 免運門檻欄位 -->
        <div v-if="form.type === 'shipping'">
          <label for="disc-threshold" class="block text-sm font-medium text-ink">
            免運門檻金額（NT$） <span class="text-red-500">*</span>
          </label>
          <input
            id="disc-threshold"
            v-model="form.threshold"
            type="number"
            min="0"
            step="1"
            placeholder="例如：3000"
            class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
          />
          <p v-if="errors.threshold" role="alert" class="mt-1 text-xs text-red-600">{{ errors.threshold }}</p>
        </div>

        <!-- 季節折扣欄位 -->
        <div v-else-if="form.type === 'seasonal'" class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label for="disc-rate" class="block text-sm font-medium text-ink">
              折扣率 <span class="text-red-500">*</span>
              <span v-if="ratePreview" class="ml-1.5 text-xs font-normal text-sale">{{ ratePreview }}</span>
            </label>
            <input
              id="disc-rate"
              v-model="form.rate"
              type="number"
              min="0.01"
              max="0.99"
              step="0.01"
              placeholder="例如：0.90 代表 9 折"
              class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            />
            <p v-if="errors.rate" role="alert" class="mt-1 text-xs text-red-600">{{ errors.rate }}</p>
          </div>

          <div>
            <label for="disc-seasonal-threshold" class="block text-sm font-medium text-ink">滿額門檻（NT$，選填）</label>
            <input
              id="disc-seasonal-threshold"
              v-model="form.threshold"
              type="number"
              min="0"
              step="1"
              placeholder="留空代表無門檻"
              class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            />
            <p v-if="errors.threshold" role="alert" class="mt-1 text-xs text-red-600">{{ errors.threshold }}</p>
          </div>
        </div>

        <!-- 特價活動欄位 -->
        <template v-else>
          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label for="disc-method" class="block text-sm font-medium text-ink">
                優惠方式 <span class="text-red-500">*</span>
              </label>
              <select
                id="disc-method"
                v-model="form.method"
                class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
              >
                <option value="rate">特價折數</option>
                <option value="bogo">買一送一</option>
              </select>
            </div>

            <div v-if="form.method === 'rate'">
              <label for="disc-special-rate" class="block text-sm font-medium text-ink">
                折扣率 <span class="text-red-500">*</span>
                <span v-if="ratePreview" class="ml-1.5 text-xs font-normal text-sale">{{ ratePreview }}</span>
              </label>
              <input
                id="disc-special-rate"
                v-model="form.rate"
                type="number"
                min="0.01"
                max="0.99"
                step="0.01"
                placeholder="例如：0.88 代表 88 折"
                class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
              />
              <p v-if="errors.rate" role="alert" class="mt-1 text-xs text-red-600">{{ errors.rate }}</p>
            </div>
          </div>

          <div>
            <div class="flex items-center justify-between">
              <label for="disc-prod-search" class="text-sm font-medium text-ink">
                適用商品 <span class="text-red-500">*</span>
              </label>
              <span class="text-xs text-muted">已選 {{ form.productids.length }} 項</span>
            </div>
            <input
              id="disc-prod-search"
              v-model="productKeyword"
              type="search"
              placeholder="篩選商品名稱、品牌或型號"
              class="mt-1.5 h-9 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            />
            <div class="mt-2 max-h-48 overflow-y-auto rounded-md border border-line bg-page/40 p-2">
              <label
                v-for="p in filteredProducts"
                :key="p.productid"
                class="flex cursor-pointer items-center justify-between gap-3 rounded px-2 py-1.5 text-sm hover:bg-white"
              >
                <span class="flex min-w-0 items-center gap-2.5">
                  <input
                    type="checkbox"
                    class="h-4 w-4 accent-ink"
                    :checked="form.productids.includes(p.productid)"
                    @change="toggleProduct(p.productid, $event.target.checked)"
                  />
                  <span class="truncate text-ink">{{ p.name }}</span>
                </span>
                <span class="shrink-0 text-xs text-muted">{{ money(p.price) }}</span>
              </label>
              <p v-if="!filteredProducts.length" class="py-4 text-center text-xs text-muted">
                找不到符合的商品
              </p>
            </div>
            <p v-if="errors.productids" role="alert" class="mt-1 text-xs text-red-600">{{ errors.productids }}</p>
          </div>
        </template>

        <div class="flex justify-end gap-3 border-t border-line pt-4">
          <button
            type="button"
            class="h-10 cursor-pointer rounded-md border border-line-strong bg-white px-4 text-sm font-medium text-body hover:bg-page"
            :disabled="saving"
            @click="emit('close')"
          >
            取消
          </button>
          <button
            type="submit"
            class="h-10 cursor-pointer rounded-md bg-ink px-5 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            :disabled="saving"
          >
            {{ saving ? '儲存中…' : discount ? '儲存變更' : '建立活動' }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>
