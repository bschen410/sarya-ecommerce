import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

// 骨架階段只提供導覽列購物車圖示所需的數量；SCS 實作時再接上購物車 API
export const useCartStore = defineStore('cart', () => {
  const items = ref([]) // { productid, qty }

  const count = computed(() => items.value.reduce((sum, item) => sum + item.qty, 0))

  function setItems(newItems) {
    items.value = newItems
  }

  return { items, count, setItems }
})
