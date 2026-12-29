import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '@/api/client'
import { buildCategoryTree, useCatalogStore } from '@/stores/catalog'

describe('buildCategoryTree', () => {
  it('依 parent_code 組成樹並依 sort_order 排序', () => {
    const tree = buildCategoryTree([
      { code: 'ssd', name: 'SSD', parent_code: 'storage', sort_order: 1 },
      { code: 'peripherals', name: '週邊設備', parent_code: null, sort_order: 2 },
      { code: 'storage', name: '儲存裝置', parent_code: 'components', sort_order: 5 },
      { code: 'components', name: '電腦零組件', parent_code: null, sort_order: 1 },
      { code: 'cpu', name: 'CPU', parent_code: 'components', sort_order: 1 },
    ])
    expect(tree.map((c) => c.code)).toEqual(['components', 'peripherals'])
    expect(tree[0].children.map((c) => c.code)).toEqual(['cpu', 'storage'])
    expect(tree[0].children[1].children.map((c) => c.code)).toEqual(['ssd'])
  })
})

describe('fetchCategories', () => {
  beforeEach(() => setActivePinia(createPinia()))
  afterEach(() => vi.restoreAllMocks())

  it('使用 GET /api/categories 的資料，且只載入一次', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue([{ code: 'laptop', name: '筆記型電腦', parent_code: null, sort_order: 3 }])
    const catalog = useCatalogStore()
    await catalog.fetchCategories()
    await catalog.fetchCategories()
    expect(get).toHaveBeenCalledExactlyOnceWith('/categories', { auth: false })
    expect(catalog.categories.map((c) => c.name)).toEqual(['筆記型電腦'])
  })

  it('失敗時記錄錯誤而不是顯示假資料，之後可以重試', async () => {
    const get = vi.spyOn(api, 'get').mockRejectedValueOnce(new Error('連線失敗')).mockResolvedValueOnce([])
    const catalog = useCatalogStore()
    await catalog.fetchCategories()
    expect(catalog.categories).toEqual([])
    expect(catalog.error).toBeTruthy()
    await catalog.fetchCategories()
    expect(get).toHaveBeenCalledTimes(2)
    expect(catalog.error).toBeNull()
  })
})

describe('findPath', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('回傳從最上層到指定分類的路徑，找不到時為空陣列', () => {
    const catalog = useCatalogStore()
    catalog.categories = buildCategoryTree([
      { code: 'components', name: '電腦零組件', parent_code: null, sort_order: 1 },
      { code: 'storage', name: '儲存裝置', parent_code: 'components', sort_order: 1 },
      { code: 'ssd', name: 'SSD', parent_code: 'storage', sort_order: 1 },
    ])
    expect(catalog.findPath('ssd').map((c) => c.name)).toEqual(['電腦零組件', '儲存裝置', 'SSD'])
    expect(catalog.findPath('components')).toHaveLength(1)
    expect(catalog.findPath('nope')).toEqual([])
  })
})
