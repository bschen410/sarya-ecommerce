import { defineStore } from 'pinia'
import { ref } from 'vue'
import { api } from '@/api/client'
import { categories as mockCategories } from '@/mocks/categories'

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

  // 預期 GET /api/categories 回傳 category 列陣列
  async function fetchCategories() {
    if (loaded.value) return
    try {
      categories.value = buildCategoryTree(await api.get('/categories', { auth: false }))
      loaded.value = true
      error.value = null
    } catch (e) {
      // TODO: 後端完成後移除假資料
      categories.value = buildCategoryTree(mockCategories)
    }
  }

  return { categories, loaded, error, fetchCategories }
})
