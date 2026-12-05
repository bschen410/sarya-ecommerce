import { describe, expect, it } from 'vitest'
import { discountLabel } from '@/utils/price'

describe('discountLabel', () => {
  it('兩位數折扣照原樣顯示', () => {
    expect(discountLabel(29990, 26391)).toBe(88)
  })

  it('整十的折扣省略個位數', () => {
    expect(discountLabel(1000, 900)).toBe(9)
  })

  it('四捨五入到整數百分比', () => {
    // 20800 / 22990 ≈ 90.47%
    expect(discountLabel(22990, 20800)).toBe(9)
  })
})
