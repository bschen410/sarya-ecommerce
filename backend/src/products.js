// 商品查詢的共用片段，商品與購物車 API 回傳相同的商品欄位。
import { HttpError } from './errors.js'
import { MAX_QTY, SALE_PRICE, SPECIAL_JOIN } from './pricing.js'

// DATE 轉成字串，否則 pg 會轉成 Date，輸出 JSON 時可能差一天
export const PRODUCT_COLUMNS = `
  p.productid, p.model, p.name, p.image, p.brand, p.category, p.price, p.warranty_months, p.sn_required,
  ${SALE_PRICE} AS sale_price,
  sp.code AS promo_code, sp.method AS promo_method, sp.description AS promo_description,
  sp.end_date::text AS promo_end_date,
  s.available_qty, ${MAX_QTY} AS max_qty`

export const PRODUCT_FROM = `
  FROM product p
  JOIN v_product_stock s ON s.productid = p.productid
  ${SPECIAL_JOIN}`

// 組成回應格式；DECIMAL 由 pg 以字串回傳，在這裡轉成數字
export function toProduct({ promo_code, promo_method, promo_description, promo_end_date, ...row }) {
  return {
    ...row,
    price: Number(row.price),
    sale_price: row.sale_price === null ? null : Number(row.sale_price),
    promotion: promo_code
      ? { code: promo_code, method: promo_method, description: promo_description, end_date: promo_end_date }
      : null,
  }
}

export const MAX_INT = 2147483647 // 編號與數量都是 INT，超過會讓資料庫丟出錯誤

// 網址中的編號（字串）轉成數字，格式錯誤回 400
export function parseId(value, label) {
  if (!/^\d+$/.test(value) || Number(value) > MAX_INT) throw new HttpError(400, `${label}格式錯誤`)
  return Number(value)
}
