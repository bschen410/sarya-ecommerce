// 環境設定。直接在本機執行時讀取專案根目錄的 .env；
// 在 container 內沒有這個檔案，設定由 docker-compose.yml 傳入。已存在的環境變數優先。
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const envFile = fileURLToPath(new URL('../../.env', import.meta.url))
if (existsSync(envFile)) process.loadEnvFile(envFile)

const { env } = process

export const config = {
  port: Number(env.BACKEND_PORT || 3000),
  db: {
    host: env.POSTGRES_HOST || 'localhost',
    port: Number(env.POSTGRES_PORT || 5432),
    database: env.POSTGRES_DB || 'sarya',
    user: env.POSTGRES_USER || 'sarya',
    password: env.POSTGRES_PASSWORD || 'sarya_dev',
  },
  jwt: {
    // repo 是公開的，不提供固定的預設密鑰：沒設定時每次啟動隨機產生，重啟後需重新登入
    secret: env.JWT_SECRET || randomBytes(32).toString('hex'),
    expiresIn: '2h', // WMBS-N-502
  },
}
