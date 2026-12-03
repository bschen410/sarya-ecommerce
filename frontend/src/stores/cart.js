import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

// 骨架階段只提供導覽列購物車圖示所需的數量；SCS 實作時再接上購物車 API
export const useCartStore = defineStore('cart', () => {
  const items = ref([]) // { productid, qty }

  const count = computed(() => items.value.reduce((sum, item) => sum + item.qty, 0))

  function setItems(newItems) {
    items.value = newItems
  }

  function qtyOf(productid) {
    return items.value.find((item) => item.productid === productid)?.qty ?? 0
  }

  // 同一商品再加入時累加數量，不重複新增一列
  function addItem(productid, qty) {
    const existing = items.value.find((item) => item.productid === productid)
    if (existing) existing.qty += qty
    else items.value.push({ productid, qty })
  }

  return { items, count, setItems, qtyOf, addItem }
})
