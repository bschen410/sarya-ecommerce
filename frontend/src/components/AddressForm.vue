<script setup>
import { reactive, ref } from 'vue'
import { createAddress } from '@/api/checkout'
import { errorMessage } from '@/api/client'
import { validateAddress } from '@/utils/validators'
import FormField from '@/components/FormField.vue'

// 新增收件地址；儲存成功時送出 saved 事件並帶上新地址
const emit = defineEmits(['saved'])

const form = reactive({ recipient: '', recv_phone: '', zip_code: '', detail: '' })
const errors = ref({})
const serverError = ref('')
const saving = ref(false)

async function save() {
  if (saving.value) return
  serverError.value = ''
  errors.value = validateAddress(form)
  if (Object.values(errors.value).some(Boolean)) return
  saving.value = true
  try {
    emit('saved', await createAddress({ ...form }))
  } catch (e) {
    serverError.value = errorMessage(e)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <form class="mt-4 grid gap-3 rounded-md border border-line p-4 sm:grid-cols-2" novalidate @submit.prevent="save">
    <FormField v-model="form.recipient" label="收件人" placeholder="林小美" autocomplete="name" :error="errors.recipient" />
    <FormField v-model="form.recv_phone" label="收件電話" type="tel" placeholder="0912-345-678" autocomplete="tel" :error="errors.recv_phone" />
    <FormField v-model="form.zip_code" label="郵遞區號" inputmode="numeric" placeholder="106" autocomplete="postal-code" :error="errors.zip_code" />
    <FormField v-model="form.detail" label="地址" placeholder="台北市大安區忠孝東路三段 1 號" autocomplete="street-address" :error="errors.detail" />
    <p v-if="serverError" role="alert" class="text-[13px] text-sale sm:col-span-2">{{ serverError }}</p>
    <button type="submit" :disabled="saving" class="h-11 cursor-pointer rounded-md border border-line-strong text-sm font-medium hover:border-ink disabled:opacity-50 sm:col-span-2">
      {{ saving ? '儲存中…' : '儲存地址' }}
    </button>
  </form>
</template>
