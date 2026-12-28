import { describe, expect, it } from 'vitest'
import { stockStatus } from '@/utils/stock'

describe('stockStatus（PCS-F-004）', () => {
  it.each([
    [0, '缺貨'],
    [1, '少量'],
    [5, '少量'],
    [6, '現貨'],
    [undefined, '缺貨'],
  ])('可售 %s 件顯示%s', (qty, label) => {
    expect(stockStatus(qty).label).toBe(label)
  })
})
