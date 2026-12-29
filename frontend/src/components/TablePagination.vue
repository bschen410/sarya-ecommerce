<script setup>
import { computed } from 'vue'
import { DEFAULT_PAGE_SIZES } from '@/composables/usePagination'

const props = defineProps({
  page: { type: Number, required: true },
  pageSize: { type: Number, required: true },
  total: { type: Number, required: true },
  pageSizes: { type: Array, default: () => DEFAULT_PAGE_SIZES },
})

const emit = defineEmits(['update:page', 'update:pageSize'])

const totalPages = computed(() => Math.max(1, Math.ceil(props.total / props.pageSize)))
const startItem = computed(() => (props.total === 0 ? 0 : (props.page - 1) * props.pageSize + 1))
const endItem = computed(() => Math.min(props.total, props.page * props.pageSize))

// 產生頁碼列表，頁數過多時以省略號收斂
const visiblePages = computed(() => {
  const max = totalPages.value
  const cur = props.page
  if (max <= 7) {
    return Array.from({ length: max }, (_, i) => i + 1)
  }
  const pages = [1]
  if (cur > 3) pages.push('…')
  const start = Math.max(2, cur - 1)
  const end = Math.min(max - 1, cur + 1)
  for (let p = start; p <= end; p++) pages.push(p)
  if (cur < max - 2) pages.push('…')
  pages.push(max)
  return pages
})

function goTo(target) {
  const next = Math.min(Math.max(1, target), totalPages.value)
  if (next !== props.page) emit('update:page', next)
}

function handlePageSizeChange(event) {
  const nextSize = Number(event.target.value)
  if (Number.isInteger(nextSize) && nextSize > 0) {
    emit('update:pageSize', nextSize)
  }
}
</script>

<template>
  <div
    v-if="total > 0"
    class="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-white px-4 py-3 text-sm"
  >
    <div class="flex flex-wrap items-center gap-3 text-xs text-muted">
      <span>
        顯示第 <strong class="font-semibold text-ink">{{ startItem }}–{{ endItem }}</strong> 筆，共
        <strong class="font-semibold text-ink">{{ total.toLocaleString('zh-TW') }}</strong> 筆
      </span>
      <label class="inline-flex items-center gap-1.5">
        <span>每頁</span>
        <select
          :value="pageSize"
          aria-label="每頁顯示筆數"
          class="h-8 rounded border border-line-strong bg-white px-2 text-xs text-ink outline-none focus:border-primary"
          @change="handlePageSizeChange"
        >
          <option v-for="size in pageSizes" :key="size" :value="size">{{ size }} 筆</option>
        </select>
      </label>
    </div>

    <nav aria-label="表格分頁" class="flex items-center gap-1">
      <button
        type="button"
        :disabled="page <= 1"
        class="h-8 cursor-pointer rounded border border-line-strong bg-white px-2.5 text-xs text-body hover:bg-page hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
        @click="goTo(page - 1)"
      >
        上一頁
      </button>

      <template v-for="(item, idx) in visiblePages" :key="`${item}-${idx}`">
        <span v-if="item === '…'" class="px-1.5 text-xs text-muted">…</span>
        <button
          v-else
          type="button"
          :aria-current="item === page ? 'page' : undefined"
          class="h-8 min-w-8 cursor-pointer rounded border px-2 text-xs font-medium transition-colors"
          :class="
            item === page
              ? 'border-ink bg-ink text-white'
              : 'border-line-strong bg-white text-body hover:bg-page hover:text-ink'
          "
          @click="goTo(item)"
        >
          {{ item }}
        </button>
      </template>

      <button
        type="button"
        :disabled="page >= totalPages"
        class="h-8 cursor-pointer rounded border border-line-strong bg-white px-2.5 text-xs text-body hover:bg-page hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
        @click="goTo(page + 1)"
      >
        下一頁
      </button>
    </nav>
  </div>
</template>
