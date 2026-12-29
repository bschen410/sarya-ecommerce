import { Router } from 'express'
import { pool } from '../db.js'
import { HttpError } from '../errors.js'
import { requireRole } from '../middleware/auth.js'

export const adminReportsRouter = Router()

const VALID_PERIODS = ['day', 'week', 'month']
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function optionalQuery(query, name) {
  const value = query[name]
  if (value === undefined) return null
  if (typeof value !== 'string' || value.includes('\0')) throw new HttpError(400, `${name} 格式錯誤`)
  return value.trim() || null
}

function parseDateParam(query, name) {
  const value = optionalQuery(query, name)
  if (value === null) return null
  if (!DATE_RE.test(value)) throw new HttpError(400, `${name} 日期格式必須為 YYYY-MM-DD`)
  const [y, m, d] = value.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() + 1 !== m || dt.getUTCDate() !== d) {
    throw new HttpError(400, `${name} 不是合法日期`)
  }
  return value
}

// GET /api/admin/reports/sales：日、週、月銷售報表（RPS-F-001、WMBS-F-018、WMBS-N-405）
adminReportsRouter.get('/sales', requireRole('sales'), async (req, res) => {
  const period = optionalQuery(req.query, 'period') ?? 'day'
  if (!VALID_PERIODS.includes(period)) {
    throw new HttpError(400, 'period 必須為 day、week 或 month')
  }

  const from = parseDateParam(req.query, 'from')
  const to = parseDateParam(req.query, 'to')
  if (from && to && from > to) {
    throw new HttpError(400, '開始日期不可晚於結束日期')
  }

  const [detailResult, summaryResult] = await Promise.all([
    pool.query(
      `SELECT to_char(date_trunc($1::text, sale_date::timestamp), 'YYYY-MM-DD') AS period_start,
              storeid,
              warehouse_name,
              SUM(order_count)::INT AS order_count,
              ROUND(SUM(total_sales), 2) AS total_sales
         FROM v_sales_report_daily
        WHERE ($2::date IS NULL OR sale_date >= $2::date)
          AND ($3::date IS NULL OR sale_date <= $3::date)
        GROUP BY date_trunc($1::text, sale_date::timestamp), storeid, warehouse_name
        ORDER BY period_start DESC, storeid ASC`,
      [period, from, to],
    ),
    pool.query(
      `SELECT COUNT(*)::INT AS total_orders,
              COALESCE(SUM(total), 0) AS total_sales,
              COALESCE(ROUND(AVG(total), 2), 0) AS avg_order_value
         FROM orders
        WHERE status <> 'cancelled'
          AND ($1::date IS NULL OR (order_time AT TIME ZONE 'Asia/Taipei')::date >= $1::date)
          AND ($2::date IS NULL OR (order_time AT TIME ZONE 'Asia/Taipei')::date <= $2::date)`,
      [from, to],
    ),
  ])

  const summaryRow = summaryResult.rows[0]
  res.json({
    period,
    from,
    to,
    summary: {
      total_orders: Number(summaryRow.total_orders),
      total_sales: Number(summaryRow.total_sales),
      avg_order_value: Number(summaryRow.avg_order_value),
    },
    rows: detailResult.rows.map((row) => ({
      period_start: row.period_start,
      storeid: Number(row.storeid),
      warehouse_name: row.warehouse_name,
      order_count: Number(row.order_count),
      total_sales: Number(row.total_sales),
    })),
  })
})
