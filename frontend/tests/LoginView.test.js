import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import App from '@/App.vue'
import { configureApiClient } from '@/api/client'
import { createAppRouter } from '@/router'
import { useAuthStore } from '@/stores/auth'

// 產生只有 exp 的假 JWT；前端只讀 exp，不驗證簽章
const fakeJwt = (expiresInSeconds) =>
  `h.${btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + expiresInSeconds }))}.s`

const MEMBER = { user_id: 6, loginid: 'member01', name: '林小美', roles: ['customer'] }
const SALES = { user_id: 2, loginid: 'sales01', name: '王小明', roles: ['sales'] }

let router
let fetchMock

function respond(status, body) {
  fetchMock.mockImplementation(async () => new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  }))
}

async function open(path) {
  const pinia = createPinia()
  setActivePinia(pinia)
  configureApiClient({ getToken: () => useAuthStore().token, onUnauthorized: () => useAuthStore().logout() })
  router = createAppRouter(createMemoryHistory())
  await router.push(path)
  const wrapper = mount(App, { global: { plugins: [pinia, router] }, attachTo: document.body })
  await flushPromises()
  return wrapper
}

const field = (wrapper, label) =>
  wrapper.get(`#${wrapper.findAll('label').find((l) => l.text() === label).attributes('for')}`)
const submit = async (wrapper) => {
  await wrapper.get('form').trigger('submit')
  await flushPromises()
}
async function login(wrapper) {
  await field(wrapper, '帳號或 Email').setValue(' member01 ')
  await field(wrapper, '密碼').setValue('Sarya1234')
  await submit(wrapper)
}
// 首頁的分類選單也會發 GET，只看表單送出的 POST
const lastPost = () => {
  const [url, init] = fetchMock.mock.calls.findLast(([, options]) => options.method === 'POST')
  return { url, body: JSON.parse(init.body) }
}
// 頁面以 lazy import 載入，等導向完成再檢查
const expectPath = (path) => vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe(path))

beforeEach(() => {
  window.scrollTo = () => {}
  localStorage.clear()
  sessionStorage.clear()
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('登入', () => {
  it('會員登入後到首頁，登入狀態存在 localStorage', async () => {
    const wrapper = await open('/login')
    respond(200, { token: fakeJwt(7200), user: MEMBER })
    await login(wrapper)
    expect(lastPost()).toEqual({ url: '/api/auth/login', body: { loginid: 'member01', password: 'Sarya1234' } })
    await expectPath('/')
    expect(localStorage.getItem('sarya.auth')).toContain('林小美')
  })

  it('後台人員登入後到後台首頁', async () => {
    const wrapper = await open('/login')
    respond(200, { token: fakeJwt(7200), user: SALES })
    await login(wrapper)
    await expectPath('/admin')
  })

  it.each([
    ['回到原本要去的頁面', '/account', MEMBER, '/account'],
    ['角色不能進入時改到預設頁', '/admin/orders', MEMBER, '/'],
    ['不接受站外網址', '//evil.example', MEMBER, '/'],
    ['不接受 /login 以免繞圈', '/login', SALES, '/admin'],
  ])('redirect：%s', async (_, redirect, user, expected) => {
    const wrapper = await open({ path: '/login', query: { redirect } })
    respond(200, { token: fakeJwt(7200), user })
    await login(wrapper)
    await expectPath(expected)
  })

  it('取消「保持登入」時只存在 sessionStorage', async () => {
    const wrapper = await open('/login')
    respond(200, { token: fakeJwt(7200), user: MEMBER })
    await wrapper.get('input[type="checkbox"]').setValue(false)
    await login(wrapper)
    expect(localStorage.getItem('sarya.auth')).toBeNull()
    expect(sessionStorage.getItem('sarya.auth')).toContain('林小美')
  })

  it.each([
    [401, '帳號或密碼錯誤'],
    [403, '帳號已被停權，請聯絡客服'],
  ])('%i 顯示後端的錯誤訊息並留在登入頁', async (status, message) => {
    const wrapper = await open('/login')
    respond(status, { message })
    await login(wrapper)
    expect(wrapper.get('[role="alert"]').text()).toBe(message)
    expect(useAuthStore().isLoggedIn).toBe(false)
    expect(router.currentRoute.value.name).toBe('login')
  })

  it('連不上伺服器時顯示中文訊息', async () => {
    const wrapper = await open('/login')
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    await login(wrapper)
    expect(wrapper.get('[role="alert"]').text()).toBe('無法連線到伺服器，請稍後再試')
  })

  it('忘記密碼提示聯絡客服，不送出表單', async () => {
    const wrapper = await open('/login')
    await wrapper.findAll('button').find((b) => b.text() === '忘記密碼？').trigger('click')
    expect(wrapper.text()).toContain('請聯絡客服 02-2299-0000')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('註冊', () => {
  const VALID = {
    姓名: '王新人', 手機: '0912345678', Email: 'new@example.com', 郵遞區號: '106', 地址: '台北市大安區 1 號',
    帳號: 'new_member', 密碼: 'Abcd1234', 確認密碼: 'Abcd1234',
  }
  async function fill(wrapper, values) {
    for (const [label, value] of Object.entries(values)) await field(wrapper, label).setValue(value)
    await wrapper.get('input[type="checkbox"]').setValue(true)
  }

  it('從登入頁切換到註冊，保留 redirect', async () => {
    const wrapper = await open('/login?redirect=/account')
    await wrapper.findAll('a').find((a) => a.text() === '立即註冊').trigger('click')
    await expectPath('/register?redirect=/account')
    expect(wrapper.get('h1').text()).toBe('建立帳號')
  })

  it('註冊成功後直接登入', async () => {
    const wrapper = await open('/register')
    await fill(wrapper, VALID)
    respond(201, { token: fakeJwt(7200), user: MEMBER })
    await submit(wrapper)
    expect(lastPost()).toEqual({
      url: '/api/auth/register',
      body: {
        name: '王新人', phone: '0912345678', email: 'new@example.com', zip_code: '106', address: '台北市大安區 1 號',
        loginid: 'new_member', password: 'Abcd1234',
      },
    })
    await expectPath('/')
    expect(useAuthStore().isLoggedIn).toBe(true)
  })

  it('空白送出時每個欄位都顯示錯誤，不呼叫 API', async () => {
    const wrapper = await open('/register')
    expect(wrapper.findAll('[aria-invalid="true"]')).toHaveLength(0)
    await submit(wrapper)
    expect(wrapper.findAll('[aria-invalid="true"]')).toHaveLength(9)
    expect(document.activeElement).toBe(field(wrapper, '姓名').element)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    ['密碼', 'abcd1234', '密碼至少 8 碼，且須包含大小寫英文與數字'],
    ['確認密碼', 'Other1234', '兩次輸入的密碼不一致'],
    ['手機', '1234', '手機格式不正確，例如 0912-345-678'],
    ['Email', 'abc', 'Email 格式不正確'],
    ['帳號', 'a@b.com', '帳號須為 4 至 50 個英文、數字或底線'],
  ])('%s 不符規則時，離開欄位就顯示錯誤', async (label, value, message) => {
    const wrapper = await open('/register')
    await fill(wrapper, { ...VALID, [label]: value })
    await field(wrapper, label).trigger('blur')
    expect(wrapper.text()).toContain(message)
  })

  it('帳號重複（409）顯示後端訊息，保留已填內容', async () => {
    const wrapper = await open('/register')
    await fill(wrapper, VALID)
    respond(409, { message: '此帳號已被使用' })
    await submit(wrapper)
    expect(wrapper.get('[role="alert"]').text()).toBe('此帳號已被使用')
    expect(field(wrapper, 'Email').element.value).toBe('new@example.com')
  })
})

describe('登入狀態', () => {
  it('頁面開著時 token 過期，換頁會登出並導回登入頁', async () => {
    await open('/')
    useAuthStore().setSession(fakeJwt(-1), MEMBER)
    await router.push('/account')
    expect(router.currentRoute.value.fullPath).toBe('/login?redirect=/account&expired=1')
    expect(useAuthStore().isLoggedIn).toBe(false)
    expect(localStorage.getItem('sarya.auth')).toBeNull()
  })

  it('重新整理後恢復未過期的登入，丟棄已過期的', async () => {
    localStorage.setItem('sarya.auth', JSON.stringify({ token: fakeJwt(60), user: MEMBER }))
    setActivePinia(createPinia())
    expect(useAuthStore().user).toEqual(MEMBER)

    localStorage.setItem('sarya.auth', JSON.stringify({ token: fakeJwt(-60), user: MEMBER }))
    setActivePinia(createPinia())
    expect(useAuthStore().isLoggedIn).toBe(false)
  })

  it('已登入時進登入頁會導到預設頁', async () => {
    await open('/')
    useAuthStore().setSession(fakeJwt(60), SALES)
    await router.push('/login')
    expect(router.currentRoute.value.name).toBe('admin-dashboard')
  })

  it('refresh 更新角色；後端回 401（例如停權）時登出', async () => {
    await open('/')
    const auth = useAuthStore()
    auth.setSession(fakeJwt(60), MEMBER)
    respond(200, { ...MEMBER, roles: ['customer', 'sales'] })
    await auth.refresh()
    expect(auth.isStaff).toBe(true)

    respond(401, { message: '登入狀態無效，請重新登入' })
    await expect(auth.refresh()).rejects.toMatchObject({ status: 401 })
    expect(auth.isLoggedIn).toBe(false)
  })

  it('管理員不是會員，不能進會員中心', async () => {
    await open('/')
    useAuthStore().setSession(fakeJwt(60), { ...SALES, roles: ['admin'] })
    await router.push('/account')
    expect(router.currentRoute.value.name).toBe('forbidden')
  })
})
