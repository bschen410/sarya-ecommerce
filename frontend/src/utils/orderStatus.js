export const ORDER_STATUS_META = {
  received: { label: '已接收', badgeClass: 'bg-sky-50 text-sky-700' },
  processing: { label: '處理中', badgeClass: 'bg-amber-50 text-amber-700' },
  shipping: { label: '出貨中', badgeClass: 'bg-indigo-50 text-indigo-700' },
  closed: { label: '已結案', badgeClass: 'bg-emerald-50 text-stock' },
  cancelled: { label: '已取消', badgeClass: 'bg-gray-100 text-muted' },
}

export const ORDER_STATUS_OPTIONS = Object.entries(ORDER_STATUS_META).map(([value, meta]) => ({
  value,
  label: meta.label,
}))

// 對應 BR-010 合法狀態轉換
export const NEXT_ORDER_ACTIONS = {
  received: [
    { status: 'processing', label: '開始處理', variant: 'primary' },
    { status: 'cancelled', label: '取消訂單', variant: 'danger' },
  ],
  processing: [
    { status: 'shipping', label: '標記出貨中', variant: 'primary' },
    { status: 'cancelled', label: '取消訂單', variant: 'danger' },
  ],
  shipping: [{ status: 'closed', label: '標記已結案', variant: 'primary' }],
  closed: [],
  cancelled: [],
}

export const SHIP_METHOD_LABELS = {
  home_delivery: '宅配',
  store_pickup: '超商取貨',
}

export const PAYMENT_METHOD_LABELS = {
  credit_card: '信用卡',
  atm: 'ATM 轉帳',
}

export const PAYMENT_STATUS_LABELS = {
  paid: '已付款',
  pending: '待付款',
  failed: '付款失敗',
  refunded: '已退款',
}

export function orderStatusMeta(status) {
  return ORDER_STATUS_META[status] ?? { label: status, badgeClass: 'bg-gray-100 text-muted' }
}

export function formatDateTime(value) {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return String(value)
  return d.toLocaleString('zh-TW', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}
