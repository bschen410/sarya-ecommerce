<script setup>
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import AccountOrderList from '@/components/AccountOrderList.vue'

const router = useRouter()
const auth = useAuthStore()
const unavailableSections = ['沙幣紀錄', '收件地址', '個人資料', '我的估價單']

function logout() {
  auth.logout()
  router.push({ name: 'home' })
}
</script>

<template>
  <section class="mx-auto max-w-[1200px] px-4 py-8 text-ink">
    <nav aria-label="麵包屑" class="text-xs text-gray-400">
      <RouterLink :to="{ name: 'home' }" class="hover:text-ink">首頁</RouterLink>
      <span class="mx-2">/</span>
      <span aria-current="page">會員中心</span>
    </nav>

    <h1 class="sr-only">會員中心</h1>
    <div class="mt-7 flex flex-col gap-6 rounded-xl border border-line bg-white p-6 sm:p-8 lg:flex-row lg:items-center lg:justify-between">
      <div class="flex min-w-0 items-center gap-4">
        <div class="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-media text-xl font-bold text-primary" aria-hidden="true">
          {{ auth.user?.name?.slice(0, 1) || '會' }}
        </div>
        <div class="min-w-0">
          <p class="text-lg font-bold">{{ auth.user?.name || '會員' }}</p>
          <p class="mt-1 break-words text-xs leading-5 text-muted">
            {{ auth.user?.loginid || '帳號尚未提供' }}
            <span aria-hidden="true"> · </span>信箱尚未提供
            <span aria-hidden="true"> · </span>加入日期尚未提供
          </p>
        </div>
      </div>

      <div class="w-full lg:max-w-[520px]">
        <dl class="grid grid-cols-1 gap-3 min-[400px]:grid-cols-3">
          <div class="rounded-xl bg-ink px-4 py-4 text-white">
            <dt class="text-xs text-gray-300">沙幣餘額</dt>
            <dd>
              <span class="mt-1 block text-2xl font-bold">500</span>
              <span class="mt-1 block text-xs text-gray-300">可折抵 NT$500</span>
            </dd>
          </div>
          <div class="rounded-xl bg-page px-4 py-4">
            <dt class="text-xs text-muted">進行中訂單</dt>
            <dd>
              <span class="mt-1 block text-2xl font-bold">1</span>
              <span class="mt-1 block text-xs text-muted">出貨中 1 筆</span>
            </dd>
          </div>
          <div class="rounded-xl bg-page px-4 py-4">
            <dt class="text-xs text-muted">待評價</dt>
            <dd>
              <span class="mt-1 block text-2xl font-bold">2</span>
              <span class="mt-1 block text-xs text-muted">評價可得 30 沙幣</span>
            </dd>
          </div>
        </dl>
        <p class="mt-2 text-xs text-muted">以上為示範資料，尚未串接實際資料。</p>
      </div>
    </div>

    <div class="mt-7 grid items-start gap-6 md:grid-cols-[200px_minmax(0,1fr)]">
      <nav aria-label="會員中心選單">
        <ul class="space-y-1 text-sm">
          <li>
            <span class="block rounded-lg border-l-2 border-primary bg-white px-4 py-3 font-bold" aria-current="true">
              訂單查詢
            </span>
          </li>
          <li v-for="section in unavailableSections" :key="section">
            <button type="button" disabled class="w-full cursor-not-allowed rounded-lg px-4 py-3 text-left text-muted">
              {{ section }}
            </button>
          </li>
          <li>
            <button type="button" class="w-full rounded-lg px-4 py-3 text-left hover:bg-white" @click="logout">
              登出
            </button>
          </li>
        </ul>
        <p class="px-4 pt-2 text-xs text-muted">其他功能尚未開放</p>
      </nav>

      <section>
        <h2 class="text-xl font-bold">訂單查詢</h2>
        <AccountOrderList />
      </section>
    </div>
  </section>
</template>
