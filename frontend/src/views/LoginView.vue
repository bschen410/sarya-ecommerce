<script setup>
// WMBS-N-107 登入 / 註冊。/login 與 /register 共用此頁，切換時保留 redirect 參數。
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { afterLoginTarget } from '@/router'
import BrandLogo from '@/components/BrandLogo.vue'
import LoginForm from '@/components/LoginForm.vue'
import ProductIcon from '@/components/ProductIcon.vue'
import RegisterForm from '@/components/RegisterForm.vue'

const route = useRoute()
const router = useRouter()

const isRegister = computed(() => route.name === 'register')
const redirectQuery = computed(() => (route.query.redirect ? { redirect: route.query.redirect } : {}))
const tabs = [
  { name: 'login', label: '登入' },
  { name: 'register', label: '註冊' },
]

function onSuccess() {
  router.replace(afterLoginTarget(router, route.query.redirect))
}
</script>

<template>
  <div class="min-h-screen bg-page text-ink lg:grid lg:grid-cols-[520px_1fr]">
    <aside class="sticky top-0 hidden h-screen flex-col justify-between bg-ink p-12 text-[#e9edf1] lg:flex">
      <BrandLogo />
      <div>
        <div class="grid grid-cols-[repeat(3,96px)] gap-2.5 text-[#9fb0bd]">
          <div
            v-for="type in ['cpu', 'gpu', 'memory', 'storage', 'psu', 'case']"
            :key="type"
            class="grid h-24 place-items-center rounded-xl border border-[#3c4853] bg-[#2e3943]"
          >
            <ProductIcon :type="type" class="size-10" />
          </div>
        </div>
        <p class="mt-10 text-3xl font-bold">加入沙亞會員</p>
        <ul class="mt-5 flex flex-col gap-3.5 text-sm text-[#9aa7b3]">
          <li v-for="text in ['每筆訂單結案回饋 1% 沙幣', '訂單即時追蹤，出貨前可線上取消', '線上估價挑零件，一次加入購物車']" :key="text" class="flex items-center gap-3">
            <span class="h-px w-2 bg-current" />{{ text }}
          </li>
        </ul>
      </div>
      <p class="text-xs text-[#9aa7b3]">© 2026 沙亞 Sarya</p>
    </aside>

    <main class="relative grid min-h-screen justify-items-center px-5 pt-20 pb-10 lg:items-center lg:px-12">
      <RouterLink :to="{ name: 'home' }" class="absolute top-6 left-5 text-[13px] text-muted hover:text-ink lg:top-8 lg:left-12">← 回到商城</RouterLink>

      <div class="w-full max-w-[420px]">
        <BrandLogo class="mb-7 lg:hidden" />

        <nav aria-label="登入或註冊" class="grid grid-cols-2 rounded-lg bg-media p-1 text-center text-sm leading-[38px]">
          <RouterLink
            v-for="tab in tabs"
            :key="tab.name"
            :to="{ name: tab.name, query: redirectQuery }"
            replace
            class="rounded-md text-muted"
            exact-active-class="bg-white font-medium !text-ink shadow-xs"
          >
            {{ tab.label }}
          </RouterLink>
        </nav>

        <h1 class="mt-11 text-[28px] font-bold">{{ isRegister ? '建立帳號' : '歡迎回來' }}</h1>
        <p class="mt-2 mb-7 text-sm text-muted">
          {{ isRegister ? '填寫基本資料，註冊後即可開始購物。' : '登入後可查看訂單、使用沙幣。' }}
        </p>
        <p v-if="route.query.expired && !isRegister" role="status" class="mb-5 rounded-md bg-media px-3.5 py-2.5 text-[13px] text-body">
          登入已逾時或失效，請重新登入。
        </p>

        <RegisterForm v-if="isRegister" @success="onSuccess" />
        <LoginForm v-else @success="onSuccess" />

        <p class="mt-7 text-center text-sm text-muted">
          {{ isRegister ? '已經有帳號？' : '還不是會員？' }}
          <RouterLink :to="{ name: isRegister ? 'login' : 'register', query: redirectQuery }" replace class="text-[13px] text-primary hover:underline">
            {{ isRegister ? '登入' : '立即註冊' }}
          </RouterLink>
        </p>
      </div>
    </main>
  </div>
</template>
