import { app } from './app.js'
import { config } from './config.js'
import { pool } from './db.js'

const server = app.listen(config.port, (err) => {
  if (err) throw err // 例如 port 已被占用
  console.log(`後端已啟動：http://localhost:${config.port}/api`)
  if (!process.env.JWT_SECRET) console.warn('未設定 JWT_SECRET，使用隨機密鑰；後端重啟後使用者需重新登入')
})

// docker compose stop 會送 SIGTERM：處理完進行中的請求再結束
function shutdown() {
  server.close(async () => {
    await pool.end()
    process.exit(0)
  })
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
