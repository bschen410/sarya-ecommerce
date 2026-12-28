import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { api } from '@/api/client'

const STORAGE_KEY = 'sarya.auth'

// 後台角色（v_user_roles 的 role 值）
export const STAFF_ROLES = ['admin', 'sales', 'warehouse']

function decodeJwtExp(token) {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null
  } catch {
    return null
  }
}

// JWT 有效 2 小時（WMBS-N-502）
function isTokenExpired(token) {
  const exp = decodeJwtExp(token)
  return !!exp && exp <= Date.now()
}

// 勾選「保持登入」存在 localStorage，否則存在 sessionStorage（關閉分頁即登出）
function loadSaved() {
  for (const storage of [sessionStorage, localStorage]) {
    try {
      const saved = JSON.parse(storage.getItem(STORAGE_KEY))
      if (saved?.token && !isTokenExpired(saved.token)) return { ...saved, storage }
    } catch {
      // 內容損毀，視為未登入
    }
  }
  return null
}

export const useAuthStore = defineStore('auth', () => {
  const saved = loadSaved()
  const token = ref(saved?.token ?? null)
  // user 預期格式：{ user_id, loginid, name, roles: ['customer' | 'sales' | 'warehouse' | 'admin'] }
  const user = ref(saved?.user ?? null)
  let storage = saved?.storage ?? localStorage

  const isLoggedIn = computed(() => !!token.value)
  const roles = computed(() => user.value?.roles ?? [])
  const isStaff = computed(() => roles.value.some((r) => STAFF_ROLES.includes(r)))

  function hasAnyRole(required) {
    if (!required?.length) return true
    // 管理員可使用全部後台功能，但不等於會員（與後端 requireRole 一致）
    const isAdmin = roles.value.includes('admin') && required.some((r) => STAFF_ROLES.includes(r))
    return isAdmin || required.some((r) => roles.value.includes(r))
  }

  function persist() {
    localStorage.removeItem(STORAGE_KEY)
    sessionStorage.removeItem(STORAGE_KEY)
    if (token.value) storage.setItem(STORAGE_KEY, JSON.stringify({ token: token.value, user: user.value }))
  }

  function setSession(newToken, newUser, remember = true) {
    storage = remember ? localStorage : sessionStorage
    token.value = newToken
    user.value = newUser
    persist()
  }

  async function login(loginid, password, remember = true) {
    const data = await api.post('/auth/login', { loginid, password }, { auth: false })
    setSession(data.token, data.user, remember)
  }

  // 註冊成功時後端直接回傳 token，不必再登入一次
  async function register(form) {
    const data = await api.post('/auth/register', form, { auth: false })
    setSession(data.token, data.user)
  }

  // 向後端確認登入狀態並更新角色；token 失效或帳號被停權時，api client 會處理 401
  async function refresh() {
    const current = token.value
    if (!current) return
    const latest = await api.get('/auth/me')
    if (token.value !== current) return // 等待期間已登出或換了帳號
    user.value = latest
    persist()
  }

  // 頁面開著超過 2 小時的情況，由路由守衛在換頁時檢查
  function logoutIfExpired() {
    const expired = !!token.value && isTokenExpired(token.value)
    if (expired) logout()
    return expired
  }

  function logout() {
    setSession(null, null)
  }

  return { token, user, isLoggedIn, roles, isStaff, hasAnyRole, login, register, refresh, logout, logoutIfExpired, setSession }
})
