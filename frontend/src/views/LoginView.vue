<script setup>
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

const loginid = ref('')
const password = ref('')
const error = ref('')
const submitting = ref(false)

// 只接受站內路徑，避免 open redirect
function safeRedirect(value) {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') ? value : null
}

async function submit() {
  error.value = ''
  submitting.value = true
  try {
    await auth.login(loginid.value.trim(), password.value)
    const target = safeRedirect(route.query.redirect) ?? (auth.isStaff ? { name: 'admin-dashboard' } : { name: 'home' })
    router.replace(target)
  } catch (e) {
    error.value = e.status === 401 ? '帳號或密碼錯誤' : e.message || '登入失敗，請稍後再試'
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <section>
    <h1>登入</h1>
    <p v-if="route.query.expired">登入已逾時，請重新登入。</p>
    <form class="flex flex-col gap-4" @submit.prevent="submit">
      <label class="flex flex-col">
        帳號
        <input v-model="loginid" autocomplete="username" required />
      </label>
      <label class="flex flex-col">
        密碼
        <input v-model="password" type="password" autocomplete="current-password" required />
      </label>
      <p v-if="error" role="alert">{{ error }}</p>
      <button type="submit" :disabled="submitting">{{ submitting ? '登入中…' : '登入' }}</button>
    </form>
  </section>
</template>
