// 購物車的共用規則，購物車、線上估價與結帳都用這裡的函式。
import { pool } from './db.js'
import { PRODUCT_COLUMNS, PRODUCT_FROM, toProduct } from './products.js'

// 不能購買的原因；null 表示可以購買
export function findIssue({ status, quantity, max_qty }) {
  if (status !== 'on_shelf') return 'off_shelf'
  if (max_qty === 0) return 'out_of_stock'
  return quantity > max_qty ? 'insufficient_stock' : null
}

// 鎖定會員的購物車：同一會員同時送出的修改、下單會依序執行，累加數量不會互相覆蓋，連點兩次也不會重複下單
export async function lockCart(client, customerId) {
  const { rows } = await client.query('SELECT cart_id FROM cart WHERE customer_id = $1 FOR UPDATE', [customerId])
  return rows[0].cart_id
}

// 查詢會員的完整購物車內容與進行中的全站折扣（購物車與估價批次加入共用）
export async function getCart(customerId) {
  const [items, discounts] = await Promise.all([
    pool.query(
      `SELECT ${PRODUCT_COLUMNS}, p.status, ci.quantity
       ${PRODUCT_FROM}
         JOIN cart_item ci ON ci.productid = p.productid
         JOIN cart c ON c.cart_id = ci.cart_id
        WHERE c.customer_id = $1
        ORDER BY ci.added_at, ci.productid`,
      [customerId],
    ),
    // 進行中的免運與季節折扣，供購物車提示「再買多少可享優惠」；特價已算在商品的 sale_price
    pool.query(
      `SELECT code, type, description, COALESCE(threshold, 0) AS threshold, rate
         FROM discount
        WHERE type IN ('shipping', 'seasonal')
          AND CURRENT_DATE BETWEEN start_date AND end_date
        ORDER BY type DESC, code`,
    ),
  ])

  return {
    items: items.rows.map(({ status, ...row }) => ({ ...toProduct(row), issue: findIssue({ status, ...row }) })),
    discounts: discounts.rows.map((row) => ({
      ...row,
      threshold: Number(row.threshold),
      rate: row.rate === null ? null : Number(row.rate),
    })),
  }
}
