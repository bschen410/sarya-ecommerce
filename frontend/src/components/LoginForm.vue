<script setup>
import { ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import FormField from '@/components/FormField.vue'
import PasswordField from '@/components/PasswordField.vue'

const emit = defineEmits(['success'])
const auth = useAuthStore()

const loginid = ref('')
const password = ref('')
const remember = ref(true)
const error = ref('')
const submitting = ref(false)
const showForgot = ref(false)

async function submit() {
  if (submitting.value) return
  if (!loginid.value.trim() || !password.value) {
    error.value = '請輸入帳號與密碼'
    return
  }
  error.value = ''
  submitting.value = true
  try {
    await auth.login(loginid.value.trim(), password.value, remember.value)
    emit('success')
  } catch (e) {
    error.value = e.data?.message ?? '無法連線到伺服器，請稍後再試'
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <form class="flex flex-col gap-4.5" novalidate @submit.prevent="submit">
    <FormField v-model="loginid" label="帳號或 Email" placeholder="member01" autocomplete="username" />
    <PasswordField v-model="password" label="密碼" placeholder="請輸入密碼" autocomplete="current-password">
      <template #label-end>
        <button type="button" class="cursor-pointer text-primary hover:underline" @click="showForgot = true">忘記密碼？</button>
      </template>
    </PasswordField>
    <!-- 寄信重設密碼（AMS-F-005）尚未實作 -->
    <p v-if="showForgot" role="status" class="rounded-md bg-media px-3.5 py-2.5 text-[13px] text-body">
      請聯絡客服 02-2299-0000（週一至週五 09:00–18:00）協助重設密碼。
    </p>
    <label class="flex cursor-pointer items-center gap-2.5 text-[13px] text-body">
      <input v-model="remember" type="checkbox" class="size-4 accent-primary" />
      保持登入（2 小時內免重新登入）
    </label>
    <p v-if="error" role="alert" class="text-[13px] text-sale">{{ error }}</p>
    <button
      type="submit"
      :disabled="submitting"
      class="h-12 cursor-pointer rounded-md bg-primary text-sm font-medium text-white hover:bg-ink disabled:cursor-not-allowed disabled:opacity-50"
    >
      {{ submitting ? '登入中…' : '登入' }}
    </button>
  </form>
</template>
