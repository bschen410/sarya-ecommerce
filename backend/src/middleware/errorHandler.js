import { HttpError } from '../errors.js'

export function notFound(req, res, next) {
  next(new HttpError(404, '找不到此 API'))
}

// 統一錯誤回應：{ message }，違反商業規則時另帶 { code: 'BR-xxx' }。
// Express 5 會自動把 async 路由丟出的錯誤送到這裡，路由不需要 try/catch。
// Express 以參數個數（4 個）辨識錯誤處理器，next 不可省略。
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err)

  if (err instanceof HttpError) {
    return res.status(err.status).json({ message: err.message })
  }

  // 資料庫 trigger：RAISE EXCEPTION 'BR-xxx: 說明' USING ERRCODE = 'P0001'
  const rule = err.code === 'P0001' && /^(BR-\d+):\s*(.+)$/s.exec(err.message)
  if (rule) {
    return res.status(409).json({ code: rule[1], message: rule[2] })
  }

  // Express 本身的 4xx（JSON 格式錯誤、內容過大、網址編碼錯誤）
  if (err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ message: '請求格式錯誤' })
  }

  // 其餘視為程式或資料庫錯誤：細節只寫到 log，不回傳給使用者
  console.error(err)
  res.status(500).json({ message: '伺服器發生錯誤，請稍後再試' })
}
