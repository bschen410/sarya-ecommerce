import { computed, ref, watch } from 'vue'

export const DEFAULT_PAGE_SIZES = [10, 20, 50, 100]

/**
 * 前端表格分頁 composable：
 * - 自動在資料長度縮小或切換每頁筆數時修正頁碼，避免停在空白頁。
 * - 傳入 ref 或 getter 回傳陣列。
 */
export function usePagination(itemsSource, { defaultPageSize = 20 } = {}) {
  const page = ref(1)
  const pageSize = ref(defaultPageSize)

  const list = computed(() => {
    const raw = typeof itemsSource === 'function' ? itemsSource() : itemsSource.value
    return Array.isArray(raw) ? raw : []
  })

  const total = computed(() => list.value.length)
  const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)))

  watch(pageSize, () => {
    page.value = 1
  })

  watch(totalPages, (maxPage) => {
    if (page.value > maxPage) {
      page.value = maxPage
    }
  })

  const paginatedItems = computed(() => {
    const start = (page.value - 1) * pageSize.value
    return list.value.slice(start, start + pageSize.value)
  })

  function resetPage() {
    page.value = 1
  }

  return {
    page,
    pageSize,
    total,
    totalPages,
    paginatedItems,
    resetPage,
  }
}
