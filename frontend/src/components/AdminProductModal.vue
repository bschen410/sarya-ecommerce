<script setup>
import { reactive, ref, watch } from 'vue'

const props = defineProps({
  open: { type: Boolean, default: false },
  product: { type: Object, default: null },
  brands: { type: Array, default: () => [] },
  categories: { type: Array, default: () => [] }, // [{ code, label }]
  saving: { type: Boolean, default: false },
  serverError: { type: String, default: '' },
})

const emit = defineEmits(['close', 'submit'])

const form = reactive({
  name: '',
  model: '',
  brand: '',
  category: '',
  price: '',
  warranty_months: 0,
  image: '',
  description: '',
  sn_required: false,
  status: 'on_shelf',
})

const errors = reactive({})

function resetForm() {
  Object.keys(errors).forEach((k) => delete errors[k])
  if (props.product) {
    form.name = props.product.name ?? ''
    form.model = props.product.model ?? ''
    form.brand = props.product.brand ?? ''
    form.category = props.product.category ?? ''
    form.price = props.product.price ?? ''
    form.warranty_months = props.product.warranty_months ?? 0
    form.image = props.product.image ?? ''
    form.description = props.product.description ?? ''
    form.sn_required = Boolean(props.product.sn_required)
    form.status = props.product.status ?? 'on_shelf'
  } else {
    form.name = ''
    form.model = ''
    form.brand = props.brands[0] ?? ''
    form.category = props.categories[0]?.code ?? ''
    form.price = ''
    form.warranty_months = 0
    form.image = ''
    form.description = ''
    form.sn_required = false
    form.status = 'on_shelf'
  }
}

watch(
  () => [props.open, props.product],
  ([open]) => {
    if (open) resetForm()
  },
  { immediate: true },
)

const imageLoadError = ref(false)
watch(
  () => form.image,
  () => {
    imageLoadError.value = false
  },
)

function validate() {
  Object.keys(errors).forEach((k) => delete errors[k])
  if (!form.name.trim()) errors.name = '請輸入商品名稱'
  if (!form.brand) errors.brand = '請選擇品牌'
  if (!form.category) errors.category = '請選擇分類'
  const priceNum = Number(form.price)
  if (form.price === '' || !Number.isFinite(priceNum) || priceNum < 0) {
    errors.price = '售價必須是 0 以上的數字'
  }
  const warrantyNum = Number(form.warranty_months)
  if (!Number.isInteger(warrantyNum) || warrantyNum < 0) {
    errors.warranty_months = '保固月數必須是 0 以上的整數'
  }
  const img = form.image.trim()
  if (img && !/^(https?:\/\/|\/)/i.test(img)) {
    errors.image = '圖片網址必須以 http://、https:// 或 / 開頭'
  }
  return Object.keys(errors).length === 0
}

function handleSubmit() {
  if (!validate()) return
  emit('submit', {
    name: form.name.trim(),
    model: form.model.trim() || null,
    brand: form.brand,
    category: form.category,
    price: Number(form.price),
    warranty_months: Number(form.warranty_months),
    image: form.image.trim() || null,
    description: form.description.trim() || null,
    sn_required: Boolean(form.sn_required),
    status: form.status,
  })
}
</script>

<template>
  <div
    v-if="open"
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
    role="dialog"
    aria-modal="true"
    :aria-label="product ? '編輯商品' : '新增商品'"
    @click.self="emit('close')"
  >
    <div class="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-line bg-white p-6 shadow-xl">
      <div class="flex items-center justify-between border-b border-line pb-4">
        <h2 class="text-lg font-bold text-ink">{{ product ? '編輯商品' : '新增商品' }}</h2>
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
        <div>
          <label for="admin-prod-name" class="block text-sm font-medium text-ink">
            商品名稱 <span class="text-red-500">*</span>
          </label>
          <input
            id="admin-prod-name"
            v-model="form.name"
            type="text"
            maxlength="200"
            class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
          />
          <p v-if="errors.name" role="alert" class="mt-1 text-xs text-red-600">{{ errors.name }}</p>
        </div>

        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label for="admin-prod-model" class="block text-sm font-medium text-ink">商品型號</label>
            <input
              id="admin-prod-model"
              v-model="form.model"
              type="text"
              maxlength="100"
              placeholder="選填，需唯一"
              class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            />
          </div>

          <div>
            <label for="admin-prod-status" class="block text-sm font-medium text-ink">上架狀態</label>
            <select
              id="admin-prod-status"
              v-model="form.status"
              class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            >
              <option value="on_shelf">上架中</option>
              <option value="off_shelf">已下架</option>
            </select>
          </div>
        </div>

        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label for="admin-prod-brand" class="block text-sm font-medium text-ink">
              品牌 <span class="text-red-500">*</span>
            </label>
            <select
              id="admin-prod-brand"
              v-model="form.brand"
              class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            >
              <option value="" disabled>請選擇品牌</option>
              <option v-for="b in brands" :key="b" :value="b">{{ b }}</option>
            </select>
            <p v-if="errors.brand" role="alert" class="mt-1 text-xs text-red-600">{{ errors.brand }}</p>
          </div>

          <div>
            <label for="admin-prod-category" class="block text-sm font-medium text-ink">
              分類 <span class="text-red-500">*</span>
            </label>
            <select
              id="admin-prod-category"
              v-model="form.category"
              class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            >
              <option value="" disabled>請選擇分類</option>
              <option v-for="c in categories" :key="c.code" :value="c.code">{{ c.label }}</option>
            </select>
            <p v-if="errors.category" role="alert" class="mt-1 text-xs text-red-600">{{ errors.category }}</p>
          </div>
        </div>

        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label for="admin-prod-price" class="block text-sm font-medium text-ink">
              未稅售價（NT$） <span class="text-red-500">*</span>
            </label>
            <input
              id="admin-prod-price"
              v-model="form.price"
              type="number"
              min="0"
              step="1"
              class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            />
            <p v-if="errors.price" role="alert" class="mt-1 text-xs text-red-600">{{ errors.price }}</p>
          </div>

          <div>
            <label for="admin-prod-warranty" class="block text-sm font-medium text-ink">保固月數</label>
            <input
              id="admin-prod-warranty"
              v-model.number="form.warranty_months"
              type="number"
              min="0"
              step="1"
              class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
            />
            <p v-if="errors.warranty_months" role="alert" class="mt-1 text-xs text-red-600">{{ errors.warranty_months }}</p>
          </div>
        </div>

        <div>
          <label for="admin-prod-image" class="block text-sm font-medium text-ink">圖片網址（URL）</label>
          <input
            id="admin-prod-image"
            v-model="form.image"
            type="text"
            maxlength="500"
            placeholder="https://example.com/product.jpg"
            class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink outline-none focus:border-primary"
          />
          <p v-if="errors.image" role="alert" class="mt-1 text-xs text-red-600">{{ errors.image }}</p>
          <div v-if="form.image.trim() && !imageLoadError" class="mt-2">
            <img
              :src="form.image.trim()"
              alt="圖片預覽"
              class="h-20 w-20 rounded border border-line bg-media object-contain p-1"
              @error="imageLoadError = true"
            />
          </div>
        </div>

        <div>
          <label for="admin-prod-desc" class="block text-sm font-medium text-ink">商品描述</label>
          <textarea
            id="admin-prod-desc"
            v-model="form.description"
            rows="3"
            class="mt-1.5 w-full rounded-md border border-line-strong bg-white p-3 text-sm text-ink outline-none focus:border-primary"
          />
        </div>

        <label class="flex cursor-pointer items-center gap-2.5 text-sm text-ink">
          <input v-model="form.sn_required" type="checkbox" class="h-4 w-4 accent-ink" />
          出貨時須登錄序號（SN）
        </label>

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
            {{ saving ? '儲存中…' : product ? '儲存變更' : '新增商品' }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>
