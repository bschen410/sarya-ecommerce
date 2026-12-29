<script setup>
import { computed, useId } from 'vue'

// 表單欄位：標籤、輸入框、錯誤訊息。其他屬性（type、placeholder、autocomplete…）直接傳給 input。
// slot：label-end 放在標籤右側，input-end 疊在輸入框右側，預設 slot 放在輸入框下方。
defineOptions({ inheritAttrs: false })
defineProps({
  label: { type: String, required: true },
  error: { type: String, default: '' },
})
const model = defineModel({ type: String, default: '' })

const id = useId()
const errorId = computed(() => `${id}-error`)
</script>

<template>
  <div class="flex flex-col gap-1.5">
    <div class="flex items-center justify-between text-[13px]">
      <label :for="id" class="font-medium text-body">{{ label }}</label>
      <slot name="label-end" />
    </div>
    <div class="relative">
      <input
        :id="id"
        v-model="model"
        v-bind="$attrs"
        :aria-invalid="!!error"
        :aria-describedby="error ? errorId : undefined"
        class="h-11 w-full rounded-md border bg-white px-3.5 text-sm text-ink outline-none placeholder:text-gray-400 focus:border-primary focus:ring-3 focus:ring-primary/15"
        :class="error ? 'border-sale' : 'border-line-strong'"
      />
      <slot name="input-end" />
    </div>
    <slot />
    <p v-if="error" :id="errorId" class="text-xs text-sale">{{ error }}</p>
  </div>
</template>
