<script setup>
// 數量選擇器（− 數字 +），用 v-model 綁定數量；購物車頁也會用到
const qty = defineModel({ type: Number, required: true })

const props = defineProps({
  min: { type: Number, default: 1 },
  max: { type: Number, required: true },
  disabled: { type: Boolean, default: false },
})

// 數量必須是 min～max 之間的整數（SCS-F-002）
function clamp(value) {
  const n = Math.floor(Number(value))
  if (Number.isNaN(n)) return props.min
  return Math.min(Math.max(n, props.min), props.max)
}

const buttonClass = 'h-full w-10 cursor-pointer text-lg text-gray-500 hover:text-ink disabled:cursor-not-allowed disabled:opacity-30'

function onInput(event) {
  qty.value = clamp(event.target.value)
  event.target.value = qty.value // 輸入值被修正時（例如打 999），讓輸入框也顯示修正後的數字
}
</script>

<template>
  <div class="inline-flex h-12 items-center rounded-lg border border-line bg-white">
    <button
      type="button"
      :class="buttonClass"
      :disabled="disabled || qty <= min"
      aria-label="減少數量"
      @click="qty = clamp(qty - 1)"
    >
      −
    </button>
    <input
      type="number"
      :value="qty"
      :min="min"
      :max="max"
      :disabled="disabled"
      aria-label="數量"
      class="h-full w-10 [appearance:textfield] text-center text-sm disabled:text-gray-300 [&::-webkit-inner-spin-button]:appearance-none"
      @change="onInput"
    />
    <button
      type="button"
      :class="buttonClass"
      :disabled="disabled || qty >= max"
      aria-label="增加數量"
      @click="qty = clamp(qty + 1)"
    >
      +
    </button>
  </div>
</template>
