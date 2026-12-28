// 下單預扣庫存（OMS-F-001、BR-004、WMBS-N-403）。
import { HttpError } from './errors.js'

// 決定每項商品由哪些倉庫出貨；純計算，不碰資料庫。
//   needs：[{ productid, quantity }]；stock：[{ productid, storeid, available }]
// 回傳 Map：productid → [{ storeid, quantity }]，庫存不足時為 null。
// 盡量減少出貨倉庫：整張訂單一個倉庫 → 單項商品一個倉庫（優先用已選到的倉庫）→ 拆倉。
export function allocate(needs, stock) {
  const stores = new Map(needs.map(({ productid }) => [productid, []]))
  for (const row of stock) if (row.available > 0) stores.get(row.productid)?.push(row)
  const canShip = ({ productid, quantity }, storeid) =>
    stores.get(productid).some((s) => s.storeid === storeid && s.available >= quantity)

  const storeids = [...new Set(stock.map((s) => s.storeid))].sort((a, b) => a - b)
  const single = storeids.find((storeid) => needs.every((need) => canShip(need, storeid)))

  const used = new Set(single === undefined ? [] : [single])
  const result = new Map()
  for (const need of needs) {
    const candidates = stores.get(need.productid).sort((a, b) =>
      used.has(b.storeid) - used.has(a.storeid) || b.available - a.available || a.storeid - b.storeid)
    const whole = candidates.find((s) => s.available >= need.quantity)

    const parts = []
    let remaining = need.quantity
    for (const { storeid, available } of whole ? [whole] : candidates) {
      if (!remaining) break
      const quantity = Math.min(available, remaining)
      parts.push({ storeid, quantity })
      used.add(storeid)
      remaining -= quantity
    }
    if (remaining) return null
    result.set(need.productid, parts)
  }
  return result
}

// 鎖定庫存、分配倉庫並增加 reserved_qty，必須在交易內呼叫。
// 一律依 (productid, storeid) 順序鎖定，多張訂單同時下單時才不會互相等待而 deadlock。
// 只動 reserved_qty，on_hand_qty 不變，因此不寫 wh_log（BR-013 記錄的是現有數量異動）。
export async function reserveStock(client, needs) {
  const { rows: stock } = await client.query(
    `SELECT i.productid, i.storeid, i.on_hand_qty - i.reserved_qty AS available
       FROM inventory i
       JOIN warehouse w ON w.storeid = i.storeid
      WHERE i.productid = ANY ($1::int[]) AND w.status = 'active'
      ORDER BY i.productid, i.storeid
        FOR UPDATE OF i`,
    [needs.map((n) => n.productid)],
  )
  const allocation = allocate(needs, stock)
  if (!allocation) throw new HttpError(409, '部分商品庫存不足，請回購物車調整')

  for (const [productid, parts] of allocation) {
    for (const { storeid, quantity } of parts) {
      await client.query(
        'UPDATE inventory SET reserved_qty = reserved_qty + $3 WHERE productid = $1 AND storeid = $2',
        [productid, storeid, quantity],
      )
    }
  }
  return allocation
}
