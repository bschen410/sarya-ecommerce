export const LOW_STOCK_QTY = 5 // SRS 沒有定義「少量」，暫定可售 5 件以下

// 可售狀態（PCS-F-004）；團隊決定只顯示狀態，不顯示數量
export function stockStatus(availableQty) {
  if (!(availableQty > 0)) return { label: '缺貨', textClass: 'text-red-400' }
  if (availableQty <= LOW_STOCK_QTY) return { label: '少量', textClass: 'text-amber-600' }
  return { label: '現貨', textClass: 'text-stock' }
}
