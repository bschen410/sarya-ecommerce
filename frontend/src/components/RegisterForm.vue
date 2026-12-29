<script setup>
import { computed, nextTick, reactive, ref, useTemplateRef } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { passwordStrength, validateRegistration } from '@/utils/validators'
import FormField from '@/components/FormField.vue'
import PasswordField from '@/components/PasswordField.vue'

const emit = defineEmits(['success'])
const auth = useAuthStore()

const form = reactive({
  name: '', phone: '', email: '', zip_code: '', address: '', loginid: '', password: '', confirm: '', agreed: false,
})
const touched = reactive({}) // 離開過的欄位才顯示錯誤；送出時全部顯示
const serverError = ref('')
const submitting = ref(false)
const formEl = useTemplateRef('formEl')

const errors = computed(() => validateRegistration(form))
const shown = computed(() =>
  Object.fromEntries(Object.entries(errors.value).map(([field, message]) => [field, touched[field] ? message : ''])),
)
const strength = computed(() => passwordStrength(form.password))

async function submit() {
  if (submitting.value) return
  serverError.value = ''
  for (const field of Object.keys(errors.value)) touched[field] = true
  if (Object.values(errors.value).some(Boolean)) {
    await nextTick()
    formEl.value.querySelector('[aria-invalid="true"]')?.focus()
    return
  }

  submitting.value = true
  try {
    const { confirm, agreed, ...payload } = form
    await auth.register(payload)
    emit('success')
  } catch (e) {
    serverError.value = e.data?.message ?? '無法連線到伺服器，請稍後再試'
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <form ref="formEl" class="flex flex-col gap-4.5" novalidate @submit.prevent="submit">
    <div class="grid grid-cols-2 items-start gap-3">
      <FormField v-model="form.name" label="姓名" placeholder="林小美" autocomplete="name" :error="shown.name" @blur="touched.name = true" />
      <FormField v-model="form.phone" label="手機" type="tel" placeholder="0912-345-678" autocomplete="tel" :error="shown.phone" @blur="touched.phone = true" />
    </div>
    <FormField v-model="form.email" label="Email" type="email" placeholder="you@example.com" autocomplete="email" :error="shown.email" @blur="touched.email = true" />
    <!-- Figma 沒有地址欄位，依 AMS-F-001 補上；會成為第一筆收件地址 -->
    <div class="grid grid-cols-[120px_1fr] items-start gap-3">
      <FormField v-model="form.zip_code" label="郵遞區號" inputmode="numeric" placeholder="106" autocomplete="postal-code" :error="shown.zip_code" @blur="touched.zip_code = true" />
      <FormField v-model="form.address" label="地址" placeholder="台北市大安區忠孝東路三段 1 號" autocomplete="street-address" :error="shown.address" @blur="touched.address = true" />
    </div>
    <FormField v-model="form.loginid" label="帳號" placeholder="member01" autocomplete="username" :error="shown.loginid" @blur="touched.loginid = true" />
    <PasswordField v-model="form.password" label="密碼" placeholder="至少 8 碼，含大小寫英文與數字" autocomplete="new-password" :error="shown.password" @blur="touched.password = true">
      <div class="flex items-center gap-1.5 text-xs text-muted">
        <i v-for="n in 3" :key="n" class="h-1 w-12 rounded-full" :class="strength >= n ? 'bg-primary' : 'bg-line'" />
        <span class="ml-1.5">{{ ['密碼強度', '弱', '中', '強'][strength] }}</span>
      </div>
    </PasswordField>
    <PasswordField v-model="form.confirm" label="確認密碼" placeholder="再輸入一次密碼" autocomplete="new-password" :error="shown.confirm" @blur="touched.confirm = true" />
    <div>
      <label class="flex cursor-pointer items-center gap-2.5 text-[13px] text-body">
        <input v-model="form.agreed" type="checkbox" class="size-4 accent-primary" :aria-invalid="!!shown.agreed" />
        我同意沙亞的服務條款與隱私權政策
      </label>
      <p v-if="shown.agreed" class="mt-1.5 text-xs text-sale">{{ shown.agreed }}</p>
    </div>
    <p v-if="serverError" role="alert" class="text-[13px] text-sale">{{ serverError }}</p>
    <button
      type="submit"
      :disabled="submitting"
      class="h-12 cursor-pointer rounded-md bg-primary text-sm font-medium text-white hover:bg-ink disabled:cursor-not-allowed disabled:opacity-50"
    >
      {{ submitting ? '註冊中…' : '註冊' }}
    </button>
  </form>
</template>
