<script setup>
import { ref } from 'vue'
import FormField from '@/components/FormField.vue'

// 密碼欄位：FormField 加上顯示 / 隱藏切換
const model = defineModel({ type: String, default: '' })
const visible = ref(false)
</script>

<template>
  <FormField v-model="model" :type="visible ? 'text' : 'password'">
    <template #label-end><slot name="label-end" /></template>
    <template #input-end>
      <button
        type="button"
        class="absolute top-2 right-2 h-7 cursor-pointer px-2.5 text-xs text-muted hover:text-ink"
        :aria-label="visible ? '隱藏密碼' : '顯示密碼'"
        @click="visible = !visible"
      >
        {{ visible ? '隱藏' : '顯示' }}
      </button>
    </template>
    <slot />
  </FormField>
</template>
