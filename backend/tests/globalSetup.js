// 測試前重建 sarya_test，依序執行所有 migration 與 seed。
// 因此跑一次測試，也等於驗證了 SQL 能在全新資料庫上完整執行。
import { readdir, readFile } from 'node:fs/promises'
import pg from 'pg'
import { config } from '../src/config.js'

const dbDir = new URL('../db/', import.meta.url)

async function withClient(database, fn) {
  const client = new pg.Client({ ...config.db, database })
  try {
    await client.connect()
  } catch (err) {
    throw new Error(`無法連線到 PostgreSQL（${err.message || err.code}），請先執行 docker compose up -d db`, { cause: err })
  }
  try {
    await fn(client)
  } finally {
    await client.end()
  }
}

export default async function setup() {
  const { database } = config.db
  if (!database.endsWith('_test')) throw new Error(`拒絕重建非測試資料庫：${database}`)

  await withClient('postgres', async (client) => {
    const name = client.escapeIdentifier(database)
    await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`)
    await client.query(`CREATE DATABASE ${name}`)
  })

  const migrations = (await readdir(new URL('migrations/', dbDir))).filter((f) => f.endsWith('.sql')).sort()
  await withClient(database, async (client) => {
    for (const file of [...migrations.map((f) => `migrations/${f}`), 'seed.sql']) {
      try {
        await client.query(await readFile(new URL(file, dbDir), 'utf8'))
      } catch (err) {
        throw new Error(`${file} 執行失敗：${err.message}`, { cause: err })
      }
    }
  })
}
