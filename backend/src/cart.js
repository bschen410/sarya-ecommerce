// 購物車的共用規則，購物車與結帳都用這裡的函式。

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
