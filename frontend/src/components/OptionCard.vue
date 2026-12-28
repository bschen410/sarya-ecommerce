<script setup>
// 單選卡片：地址、配送方式、付款方式。預設 slot 放說明文字，end 放在右側
defineProps({
  name: { type: String, required: true },
  value: { type: [String, Number], required: true },
  title: { type: String, required: true },
})
const model = defineModel({ type: [String, Number, null], required: true })
</script>

<template>
  <label
    class="flex cursor-pointer items-start gap-3.5 rounded-md border px-4 py-4 text-sm has-focus-visible:ring-3 has-focus-visible:ring-primary/15"
    :class="model === value ? 'border-primary bg-[#e4eaef]' : 'border-line-strong hover:border-primary'"
  >
    <input v-model="model" type="radio" :name="name" :value="value" class="mt-1 size-3.5 shrink-0 accent-primary" />
    <span class="min-w-0 flex-1">
      <span class="font-medium">{{ title }}</span>
      <slot />
    </span>
    <slot name="end" />
  </label>
</template>
