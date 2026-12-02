import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError, configureApiClient } from '@/api/client'

function mockFetch(status, body) {
  const fn = vi.fn().mockResolvedValue(
    new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  )
  vi.stubGlobal('fetch', fn)
  return fn
}

describe('api client', () => {
  let token
  let onUnauthorized

  beforeEach(() => {
    token = 'abc.def.ghi'
    onUnauthorized = vi.fn()
    configureApiClient({ getToken: () => token, onUnauthorized })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('在 /api 下發送請求並自動帶上 JWT', async () => {
    const fetch = mockFetch(200, { ok: true })
    await expect(api.get('/products', { query: { category: 'cpu', q: '' } })).resolves.toEqual({ ok: true })
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe('/api/products?category=cpu')
    expect(init.headers.Authorization).toBe('Bearer abc.def.ghi')
  })

  it('auth: false 時不帶 token', async () => {
    const fetch = mockFetch(200, [])
    await api.get('/categories', { auth: false })
    expect(fetch.mock.calls[0][1].headers.Authorization).toBeUndefined()
  })

  it('POST 送出 JSON body', async () => {
    const fetch = mockFetch(201, { id: 1 })
    await api.post('/orders', { qty: 2 })
    const init = fetch.mock.calls[0][1]
    expect(init.method).toBe('POST')
    expect(init.headers['Content-Type']).toBe('application/json')
    expect(init.body).toBe('{"qty":2}')
  })

  it('帶 token 的請求收到 401 時觸發 onUnauthorized 並丟出 ApiError', async () => {
    mockFetch(401, { message: 'Token 已過期' })
    const err = await api.get('/me').catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err.status).toBe(401)
    expect(err.message).toBe('Token 已過期')
    expect(onUnauthorized).toHaveBeenCalledOnce()
  })

  it('未登入（無 token）收到 401 不觸發 onUnauthorized（例如登入失敗）', async () => {
    token = null
    mockFetch(401, { message: '帳號或密碼錯誤' })
    await expect(api.post('/auth/login', {}, { auth: false })).rejects.toBeInstanceOf(ApiError)
    expect(onUnauthorized).not.toHaveBeenCalled()
  })

  it('其他錯誤狀態不觸發 onUnauthorized', async () => {
    mockFetch(409, { message: 'BR-012: 庫存不足' })
    await expect(api.post('/orders', {})).rejects.toMatchObject({ status: 409, message: 'BR-012: 庫存不足' })
    expect(onUnauthorized).not.toHaveBeenCalled()
  })
})
