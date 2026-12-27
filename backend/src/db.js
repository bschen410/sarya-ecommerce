// PostgreSQL 連線池（WMBS-N-205）。SQL 一律參數化（WMBS-N-504）：
//   pool.query('SELECT ... WHERE productid = $1', [id])
// 交易用下面的 withTransaction()，不可用 pool.query 執行 BEGIN / COMMIT（每次可能是不同連線）。
import pg from 'pg'
import { config } from './config.js'

export const pool = new pg.Pool({ ...config.db, connectionTimeoutMillis: 5000 })

// 閒置連線中斷（例如資料庫重啟）時只記錄；沒有這個 listener 會讓整個程式結束
pool.on('error', (err) => console.error('資料庫閒置連線錯誤：', err.message))

// 在同一個交易內執行 fn(client)：正常結束就 COMMIT，丟出錯誤就全部 ROLLBACK 並把錯誤往外丟。
// fn 內的查詢都要用傳入的 client，不要用 pool。
export async function withTransaction(fn) {
  const client = await pool.connect()
  let brokenConnection
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (err) {
    await client.query('ROLLBACK').catch((rollbackErr) => { brokenConnection = rollbackErr })
    throw err
  } finally {
    client.release(brokenConnection) // 連 ROLLBACK 都失敗的連線不放回連線池
  }
}
