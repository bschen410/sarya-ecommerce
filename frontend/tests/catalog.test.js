import { describe, expect, it } from 'vitest'
import { buildCategoryTree } from '@/stores/catalog'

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
