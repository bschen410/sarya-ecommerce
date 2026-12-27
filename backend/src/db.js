// PostgreSQL 連線池（WMBS-N-205）。SQL 一律參數化（WMBS-N-504）：
//   pool.query('SELECT ... WHERE productid = $1', [id])
// 交易必須用 pool.connect() 取得同一條連線，不可用 pool.query 執行 BEGIN / COMMIT。
import pg from 'pg'
import { config } from './config.js'

export const pool = new pg.Pool({ ...config.db, connectionTimeoutMillis: 5000 })

// 閒置連線中斷（例如資料庫重啟）時只記錄；沒有這個 listener 會讓整個程式結束
pool.on('error', (err) => console.error('資料庫閒置連線錯誤：', err.message))
