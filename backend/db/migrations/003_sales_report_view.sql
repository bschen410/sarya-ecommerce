-- =====================================================================
-- 003 sales report view (RPS-F-001, WMBS-F-018, WMBS-N-405)
-- 依台灣日期（Asia/Taipei）與出貨倉庫彙總每日有效訂單數與銷售總額，
-- 排除已取消（cancelled）訂單。未出貨訂單以預扣倉庫（reserved_storeid）
-- 歸屬，已出貨訂單以實際出貨倉庫（ship_storeid）歸屬；若單筆訂單拆倉出貨，
-- 依各倉商品小計比例分攤訂單實付總額，避免重複計算。
-- =====================================================================

CREATE VIEW v_sales_report_daily AS
WITH order_store_items AS (
    SELECT oi.orderid,
           COALESCE(oi.ship_storeid, oi.reserved_storeid) AS storeid,
           SUM(oi.quantity)::INT AS item_qty,
           SUM(oi.item_subtotal) AS store_subtotal
      FROM order_item oi
     GROUP BY oi.orderid, COALESCE(oi.ship_storeid, oi.reserved_storeid)
),
order_store_alloc AS (
    SELECT o.orderid,
           date_trunc('day', o.order_time AT TIME ZONE 'Asia/Taipei')::date AS sale_date,
           osi.storeid,
           osi.item_qty,
           CASE
               WHEN COUNT(*) OVER (PARTITION BY osi.orderid) = 1 THEN o.total
               WHEN SUM(osi.store_subtotal) OVER (PARTITION BY osi.orderid) > 0
                   THEN ROUND(o.total * osi.store_subtotal / SUM(osi.store_subtotal) OVER (PARTITION BY osi.orderid), 2)
               ELSE ROUND(o.total / COUNT(*) OVER (PARTITION BY osi.orderid), 2)
           END AS allocated_total
      FROM orders o
      JOIN order_store_items osi ON osi.orderid = o.orderid
     WHERE o.status <> 'cancelled'
)
SELECT osa.sale_date,
       osa.storeid,
       w.name AS warehouse_name,
       COUNT(DISTINCT osa.orderid)::INT AS order_count,
       COALESCE(SUM(osa.item_qty), 0)::INT AS item_qty,
       ROUND(COALESCE(SUM(osa.allocated_total), 0), 2)::DECIMAL(12, 2) AS total_sales
  FROM order_store_alloc osa
  JOIN warehouse w ON w.storeid = osa.storeid
 GROUP BY osa.sale_date, osa.storeid, w.name;
