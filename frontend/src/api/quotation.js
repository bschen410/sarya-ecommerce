// 線上估價（組裝電腦）API（SCS-F-006～008）
import { toCart } from './cart'
import { api } from './client'
import { toProduct } from './products'

export async function fetchQuotationParts() {
  const { categories } = await api.get('/quotation/parts', { auth: false })
  return categories.map((cat) => ({
    code: cat.code,
    name: cat.name,
    products: cat.products.map((row) => ({
      ...toProduct(row),
      specs: (row.specs ?? []).map(({ name, value, unit }) => [name, unit ? `${value} ${unit}` : value]),
    })),
  }))
}

export async function addQuotationToCart(items) {
  return toCart(await api.post('/quotation/to-cart', { items }))
}
