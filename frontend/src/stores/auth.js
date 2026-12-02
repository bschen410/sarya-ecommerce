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

function loadSaved() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY))
    if (!saved?.token) return null
    const exp = decodeJwtExp(saved.token)
    if (exp && exp <= Date.now()) return null // JWT 有效 2 小時（WMBS-N-502），過期就丟掉
    return saved
  } catch {
    return null
  }
}

export const useAuthStore = defineStore('auth', () => {
  const saved = loadSaved()
  const token = ref(saved?.token ?? null)
  // user 預期格式：{ user_id, loginid, name, roles: ['customer' | 'sales' | 'warehouse' | 'admin'] }
  const user = ref(saved?.user ?? null)

  const isLoggedIn = computed(() => !!token.value)
  const roles = computed(() => user.value?.roles ?? [])
  const isStaff = computed(() => roles.value.some((r) => STAFF_ROLES.includes(r)))

  function hasAnyRole(required) {
    if (!required?.length) return true
    // 管理員可使用全部後台功能
    return roles.value.includes('admin') || required.some((r) => roles.value.includes(r))
  }

  function persist() {
    if (token.value) localStorage.setItem(STORAGE_KEY, JSON.stringify({ token: token.value, user: user.value }))
    else localStorage.removeItem(STORAGE_KEY)
  }

  function setSession(newToken, newUser) {
    token.value = newToken
    user.value = newUser
    persist()
  }

  // 後端 API 尚未建立；預期 POST /api/auth/login 回傳 { token, user }
  async function login(loginid, password) {
    const data = await api.post('/auth/login', { loginid, password }, { auth: false })
    setSession(data.token, data.user)
    return data.user
  }

  function logout() {
    setSession(null, null)
  }

  return { token, user, isLoggedIn, roles, isStaff, hasAnyRole, login, logout, setSession }
})
