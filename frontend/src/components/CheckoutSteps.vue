<script setup>
// 結帳進度，購物車、結帳、完成訂單三頁共用
defineProps({
  current: { type: Number, required: true }, // 1–3
})
const steps = ['購物車', '填寫資料與付款', '完成訂單']
</script>

<template>
  <ol aria-label="結帳進度" class="mt-9 grid grid-cols-3 border-b border-line text-xs sm:text-sm">
    <li
      v-for="(label, index) in steps"
      :key="label"
      :aria-current="index + 1 === current ? 'step' : undefined"
      class="flex items-center gap-2 pb-4"
      :class="index + 1 === current ? '-mb-px border-b-2 border-ink font-bold' : 'text-gray-400'"
    >
      <span
        class="flex h-5 w-5 items-center justify-center rounded-full text-xs"
        :class="index + 1 === current ? 'bg-ink text-white' : 'bg-media'"
      >{{ index + 1 }}</span>{{ label }}
    </li>
  </ol>
</template>
