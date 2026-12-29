<script setup>
import { useRouter } from 'vue-router'

defineProps({
  code: { type: String, required: true },
  label: { type: String, required: true },
  badge: { type: String, required: true },
  tone: { type: String, default: 'neutral' }, // 'neutral' | 'sale'
  title: { type: String, required: true },
  description: { type: String, required: true },
})

const router = useRouter()

function goBack() {
  if (window.history.length > 1) {
    router.back()
  } else {
    router.push({ name: 'home' })
  }
}
</script>

<template>
  <section class="mx-auto max-w-[1200px] px-4 py-12 text-ink sm:py-16">
    <div
      class="mx-auto grid max-w-[820px] overflow-hidden rounded-2xl border border-line bg-white shadow-xs md:grid-cols-[280px_1fr]"
    >
      <!-- 左側深色品牌視覺區 -->
      <div class="flex flex-col justify-between bg-ink px-8 py-9 text-[#e9edf1]">
        <div class="flex items-center justify-between gap-2">
          <span class="text-[11px] font-medium tracking-[0.18em] text-[#9aa7b3] uppercase">
            HTTP {{ code }}
          </span>
          <span
            class="h-2 w-2 rounded-full"
            :class="tone === 'sale' ? 'bg-sale' : 'bg-[#9fb0bd]'"
            aria-hidden="true"
          />
        </div>

        <div class="my-8 flex flex-col items-center text-center md:my-10">
          <div
            class="grid size-24 place-items-center rounded-2xl border border-[#3c4853] bg-[#2e3943] text-[#c8d0d8]"
          >
            <slot name="icon" />
          </div>
          <p class="mt-6 text-5xl font-bold tracking-[0.06em] text-white tabular-nums">
            {{ code }}
          </p>
          <p class="mt-1.5 text-[11px] font-medium tracking-[0.22em] text-[#9aa7b3] uppercase">
            {{ label }}
          </p>
        </div>

        <p class="text-center text-[11px] tracking-[0.16em] text-[#9aa7b3]/80 md:text-left">
          SARYA · 沙亞商城
        </p>
      </div>

      <!-- 右側說明與導引操作區 -->
      <div class="flex flex-col justify-center p-8 sm:p-10">
        <div>
          <span
            class="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium"
            :class="tone === 'sale' ? 'bg-[#f3e9e6] text-sale' : 'bg-media text-primary'"
          >
            {{ badge }}
          </span>

          <h1 class="mt-4 text-2xl font-bold tracking-tight text-ink sm:text-[26px]">
            {{ title }}
          </h1>
          <p class="mt-2.5 text-sm leading-6 text-body">
            {{ description }}
          </p>

          <div class="mt-8 flex flex-wrap items-center gap-3">
            <RouterLink
              :to="{ name: 'home' }"
              class="inline-flex h-10 items-center justify-center rounded-[6px] bg-ink px-5 text-sm font-medium text-white transition-opacity hover:opacity-90"
            >
              回首頁
            </RouterLink>
            <button
              type="button"
              class="inline-flex h-10 cursor-pointer items-center justify-center rounded-[6px] border border-line-strong bg-white px-5 text-sm font-medium text-body transition-colors hover:border-ink hover:text-ink"
              @click="goBack"
            >
              回上一頁
            </button>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
