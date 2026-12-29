<script setup>
defineProps({
  type: { type: String, default: '' },
})
</script>

<template>
  <svg v-if="type" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <template v-if="type === 'cpu'">
      <rect x="12" y="12" width="24" height="24" rx="2" />
      <rect x="17" y="17" width="14" height="14" rx="1" />
      <path d="M17 7v5m7-5v5m7-5v5M17 36v5m7-5v5m7-5v5M7 17h5m-5 7h5m-5 7h5m24-14h5m-5 7h5m-5 7h5" />
    </template>
    <template v-else-if="type === 'storage'">
      <rect x="4" y="17" width="40" height="14" rx="1" />
      <rect x="9" y="20" width="7" height="8" /><rect x="19" y="20" width="7" height="8" />
      <path d="M31 21h7m-7 4h7M8 31v2h30v-2" />
    </template>
    <template v-else-if="type === 'memory'">
      <rect x="4" y="15" width="40" height="16" rx="1" />
      <path d="M7 31v3h34v-3M11 19h6v8h-6zm10 0h6v8h-6zm10 0h6v8h-6z" />
    </template>
    <template v-else-if="type === 'fan'">
      <rect x="7" y="7" width="34" height="34" rx="4" />
      <circle cx="24" cy="24" r="13" /><circle cx="24" cy="24" r="3" />
      <path d="M24 21c-6-10 5-12 5-6 0 2-2 4-3 6m1 3c11-3 10 8 4 7-2 0-3-3-5-4m-3 0c-3 11-12 5-8 1 1-2 4-2 6-2" />
    </template>
    <template v-else-if="type === 'cooler'">
      <path d="M11 7v26m4-26v26m4-26v26m4-26v26m4-26v26m4-26v26m4-26v26M9 33h30M16 36h16v5H16z" />
    </template>
    <template v-else-if="type === 'gpu'">
      <rect x="4" y="13" width="40" height="20" rx="2" />
      <circle cx="16" cy="23" r="6" /><circle cx="32" cy="23" r="6" />
      <circle cx="16" cy="23" r="1.5" /><circle cx="32" cy="23" r="1.5" />
      <path d="M9 33v5h14v-5" />
    </template>
    <template v-else-if="type === 'psu'">
      <rect x="6" y="10" width="36" height="28" rx="2" />
      <circle cx="19" cy="24" r="9" /><path d="M19 15v18M10 24h18m-15-6 12 12m0-12L13 30" />
      <rect x="33" y="15" width="5" height="6" rx="1" /><path d="M33 30h5" />
    </template>
    <template v-else-if="type === 'case'">
      <rect x="12" y="4" width="24" height="40" rx="2" />
      <path d="M30 4v40M32.5 10h1.5m-1.5 3h1.5" />
      <circle cx="21" cy="15" r="4" /><circle cx="21" cy="27" r="4" />
    </template>
  </svg>
</template>
