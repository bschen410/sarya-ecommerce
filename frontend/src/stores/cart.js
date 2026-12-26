import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { demoCartItems } from '@/mocks/cart'

export const useCartStore = defineStore('cart', () => {
  const items = ref([]) // { productid, qty }
  const initialized = ref(false)

  const count = computed(() => items.value.reduce((sum, item) => sum + item.qty, 0))

  function setItems(newItems) {
    items.value = newItems
    initialized.value = true
  }

  function initializeDemo() {
    if (!initialized.value) {
      setItems(demoCartItems.map((item) => ({ ...item })))
    }
  }

  return { items, count, setItems, initializeDemo, qtyOf, addItem }
  function qtyOf(productid) {
    return items.value.find((item) => item.productid === productid)?.qty ?? 0
  }

  function addItem(productid, qty) {
    const existing = items.value.find((item) => item.productid === productid)
    if (existing) existing.qty += qty
    else items.value.push({ productid, qty })
    initialized.value = true
  }

  return { items, count, setItems, qtyOf, addItem }
})
