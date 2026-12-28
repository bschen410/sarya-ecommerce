import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { createAppRouter } from './router'
import { configureApiClient } from './api/client'
import { useAuthStore } from './stores/auth'
import './assets/main.css'

const app = createApp(App)
const pinia = createPinia()
app.use(pinia)

const router = createAppRouter()
const auth = useAuthStore(pinia)

configureApiClient({
  getToken: () => auth.token,
  // Token 過期或無效：清除登入狀態並導回登入頁，登入後回到原頁面
  onUnauthorized: () => {
    auth.logout()
    const current = router.currentRoute.value
    if (!current.meta.guestOnly) {
      router.replace({ name: 'login', query: { redirect: current.fullPath, expired: '1' } })
    }
  },
})

app.use(router)
app.mount('#app')

// 開啟網站時確認 token 仍有效、帳號未被停權；連不上後端時維持原狀
router.isReady().then(() => auth.refresh()).catch(() => {})
