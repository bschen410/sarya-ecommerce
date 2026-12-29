// 商品 API。後端使用資料庫欄位名（snake_case），只在這裡轉成元件使用的名稱。
import { api } from './client'

export function toProduct(row) {
  return {
    productid: row.productid,
    model: row.model,
    name: row.name,
    image: row.image,
    brand: row.brand,
    category: row.category,
    price: row.price,
    salePrice: row.sale_price, // 沒有特價時為 null
    promotion: row.promotion?.description ?? null, // 活動說明，買一送一也有
    promotionEndDate: row.promotion?.end_date ?? null,
    isBogo: row.promotion?.method === 'bogo',
    availableQty: row.available_qty,
    maxQty: row.max_qty, // 最多可購買的數量；買一送一要留庫存給贈品，會小於可售數量
    warrantyMonths: row.warranty_months,
    snRequired: row.sn_required,
  }
}

// query：keyword、category、brand（可為陣列）、spec（可為陣列，格式 field_id:value）、min_price、max_price、in_stock、sort
export async function fetchProducts(query) {
  const { products, brands, spec_fields } = await api.get('/products', { query, auth: false })
  return { products: products.map(toProduct), brands, specFields: spec_fields ?? [] }
}

export async function fetchProduct(id) {
  const row = await api.get(`/products/${encodeURIComponent(id)}`, { auth: false })
  return {
    ...toProduct(row),
    description: row.description,
    specs: row.specs.map(({ name, value, unit }) => [name, unit ? `${value} ${unit}` : value]),
    avgRating: row.avg_rating, // 沒有評價時為 null
    reviewCount: row.review_count,
    reviews: row.reviews,
  }
}
