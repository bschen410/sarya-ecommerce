<template>
  <RouterLink :to="{ name: 'home' }" class="inline-flex items-center gap-2.5">
    <svg width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">
      <rect x="0.75" y="0.75" width="26.5" height="26.5" rx="7" />
      <path d="M5 17c3-3 6-3 9 0s6 3 9 0" />
      <path d="M5 11.5c3-3 6-3 9 0s6 3 9 0" opacity=".45" />
    </svg>
    <span class="font-bold tracking-[.18em]">SARYA</span>
    <span class="border-l border-current/30 pl-2.5 text-xs opacity-70">沙亞</span>
  </RouterLink>
</template>
