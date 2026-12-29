import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { addCartItem, fetchCart, removeCartItem, updateCartItem } from '@/api/cart'
import { addQuotationToCart } from '@/api/quotation'
import { useAuthStore } from '@/stores/auth'

// 購物車存在後端（SCS-F-001），這裡只保留最後一次 API 回傳的內容
export const useCartStore = defineStore('cart', () => {
  const auth = useAuthStore()

  const items = ref([]) // { productid, qty, issue, product }
  const discounts = ref([]) // 進行中的免運與季節折扣
  const status = ref('idle') // idle（未登入）/ loading / ready / error
  const busy = ref(false) // 修改中，畫面停用按鈕避免連點

  const count = computed(() => items.value.reduce((sum, item) => sum + item.qty, 0))
  const memberId = computed(() => (auth.isLoggedIn && auth.roles.includes('customer') ? auth.user.user_id : null))

  // 送出請求並採用回傳的購物車。回應可能不照送出順序到達，也可能在登出後才到，這兩種都要忽略
  let lastSent = 0
  let lastApplied = 0
  async function sync(send) {
    const owner = memberId.value
    const order = ++lastSent
    const cart = await send()
    if (memberId.value !== owner || order < lastApplied) return
    lastApplied = order
    items.value = cart.items
    discounts.value = cart.discounts
    status.value = 'ready'
  }

  async function load() {
    const owner = memberId.value
    if (!owner || status.value === 'loading') return
    if (status.value !== 'ready') status.value = 'loading' // 已有內容時在背景更新，畫面不閃爍
    try {
      await sync(fetchCart)
    } catch {
      if (memberId.value === owner && status.value === 'loading') status.value = 'error'
    }
  }

  async function change(send) {
    busy.value = true
    try {
      await sync(send)
    } finally {
      busy.value = false
    }
  }

  // 失敗時丟出 ApiError，由呼叫的頁面顯示訊息
  const addItem = (productid, qty) => change(() => addCartItem(productid, qty))
  const addBatch = (batchItems) => change(() => addQuotationToCart(batchItems))
  const setQty = (productid, qty) => change(() => updateCartItem(productid, qty))
  const removeItem = (productid) => change(() => removeCartItem(productid))
  const qtyOf = (productid) => items.value.find((item) => item.productid === productid)?.qty ?? 0

  // 登入後載入，登出或換帳號時先清空。flush: 'sync' 讓登出的當下就清空
  watch(
    memberId,
    () => {
      items.value = []
      discounts.value = []
      status.value = 'idle'
      load()
    },
    { immediate: true, flush: 'sync' },
  )

  return { items, discounts, status, busy, count, load, addItem, addBatch, setQty, removeItem, qtyOf }
})
