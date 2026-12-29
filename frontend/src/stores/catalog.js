import { defineStore } from 'pinia'
import { ref } from 'vue'
import { api } from '@/api/client'

// 將 category 表的扁平資料（code, name, parent_code, sort_order）組成樹狀結構
export function buildCategoryTree(rows) {
  const nodes = new Map(rows.map((row) => [row.code, { ...row, children: [] }]))
  const roots = []
  for (const node of nodes.values()) {
    const parent = node.parent_code && nodes.get(node.parent_code)
    if (parent) parent.children.push(node)
    else roots.push(node)
  }
  const sort = (list) => {
    list.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
    list.forEach((n) => sort(n.children))
    return list
  }
  return sort(roots)
}

export const useCatalogStore = defineStore('catalog', () => {
  const categories = ref([])
  const loaded = ref(false)
  const error = ref(null)

  // GET /api/categories 回傳 category 列陣列；失敗時選單顯示錯誤，下次呼叫會重試
  async function fetchCategories(force = false) {
    if (loaded.value && !force) return
    try {
      categories.value = buildCategoryTree(await api.get('/categories', { auth: false }))
      loaded.value = true
      error.value = null
    } catch (e) {
      error.value = e
    }
  }

  // 從最上層到指定分類的路徑，例如 ssd → [電腦零組件, 儲存裝置, SSD]；找不到時為空陣列
  function findPath(code, nodes = categories.value) {
    for (const node of nodes) {
      if (node.code === code) return [node]
      const path = findPath(code, node.children)
      if (path.length) return [node, ...path]
    }
    return []
  }

  return { categories, loaded, error, fetchCategories, findPath }
})
