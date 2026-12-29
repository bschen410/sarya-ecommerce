import { defineConfig } from 'vitest/config'

// 測試使用獨立的資料庫，不會動到開發用的 sarya（worker 會繼承這個環境變數）
process.env.POSTGRES_DB = 'sarya_test'

export default defineConfig({
  test: {
    globalSetup: './tests/globalSetup.js',
    // 所有測試檔共用同一個資料庫，因此依序執行
    fileParallelism: false,
  },
})
