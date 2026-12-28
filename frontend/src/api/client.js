// API client：所有請求走 /api（開發時由 Vite proxy、正式環境由 Nginx 轉給後端）。
// - 自動帶 Authorization: Bearer <JWT>
// - 收到 401 時呼叫 onUnauthorized（由 main.js 設定為：清除登入狀態並導回登入頁）

const BASE_URL = '/api'

let getToken = () => null
let onUnauthorized = () => {}

export function configureApiClient(options = {}) {
  if (options.getToken) getToken = options.getToken
  if (options.onUnauthorized) onUnauthorized = options.onUnauthorized
}

export class ApiError extends Error {
  constructor(status, message, data) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.data = data
  }
}

// 顯示給使用者的錯誤訊息；連不上後端（fetch 失敗）時沒有 data
export const errorMessage = (e) => e.data?.message ?? '無法連線到伺服器，請稍後再試'

function buildUrl(path, query) {
  const url = BASE_URL + (path.startsWith('/') ? path : `/${path}`)
  if (!query) return url
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue
    if (Array.isArray(value)) value.forEach((v) => params.append(key, v))
    else params.append(key, value)
  }
  const qs = params.toString()
  return qs ? `${url}?${qs}` : url
}

export async function request(method, path, { body, query, headers, auth = true } = {}) {
  const init = { method, headers: { Accept: 'application/json', ...headers } }

  const token = auth ? getToken() : null
  if (token) init.headers.Authorization = `Bearer ${token}`

  if (body instanceof FormData) {
    init.body = body
  } else if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json'
    init.body = JSON.stringify(body)
  }

  const res = await fetch(buildUrl(path, query), init)

  const contentType = res.headers.get('content-type') || ''
  const data = res.status === 204 ? null : contentType.includes('application/json') ? await res.json() : await res.text()

  if (!res.ok) {
    // 只有帶了 token 的請求才視為「登入失效」；登入 API 本身回 401 交給呼叫端處理
    if (res.status === 401 && token) onUnauthorized()
    const message = (data && typeof data === 'object' && (data.message || data.error)) || res.statusText || '請求失敗'
    throw new ApiError(res.status, message, data)
  }
  return data
}

export const api = {
  get: (path, opts) => request('GET', path, opts),
  post: (path, body, opts) => request('POST', path, { ...opts, body }),
  put: (path, body, opts) => request('PUT', path, { ...opts, body }),
  patch: (path, body, opts) => request('PATCH', path, { ...opts, body }),
  delete: (path, opts) => request('DELETE', path, opts),
}
