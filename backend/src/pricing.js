// 特價計算（DPS-F-002），商品、購物車、結帳共用同一組 SQL 片段，避免各處算法不一致。
// 使用方式：查詢的 product 別名必須是 p，並在 FROM 接上 SPECIAL_JOIN：
//   SELECT ${SALE_PRICE} AS sale_price FROM product p ${SPECIAL_JOIN} WHERE ...
// 這些都是固定字串，不含使用者輸入。

// 商品今天適用的特價活動 sp（沒有活動時各欄為 NULL）。
// 同一商品同時只會有一個活動（BR-007）；LIMIT 1 確保 JOIN 後不會多出重複的商品列。
export const SPECIAL_JOIN = `
  LEFT JOIN LATERAL (
    SELECT d.code, d.method, d.rate, d.description, d.end_date
      FROM discount_product dp
      JOIN discount d ON d.code = dp.code
     WHERE dp.productid = p.productid
       AND d.type = 'special'
       AND CURRENT_DATE BETWEEN d.start_date AND d.end_date
     ORDER BY d.code
     LIMIT 1
  ) sp ON true`

// 特價，四捨五入到整數；沒有折扣率活動（包括買一送一）時為 NULL
export const SALE_PRICE = `CASE WHEN sp.method = 'rate' THEN ROUND(p.price * sp.rate) END`

// 實際售價：有特價用特價，否則用原價
export const FINAL_PRICE = `COALESCE(${SALE_PRICE}, p.price)`

// 最多可購買的數量（BR-004）；買一送一的贈品也要出貨，買 N 件需要 2N 件庫存，所以只能買一半。
// 另需 JOIN v_product_stock s
export const MAX_QTY = `CASE WHEN sp.method = 'bogo' THEN s.available_qty / 2 ELSE s.available_qty END`
