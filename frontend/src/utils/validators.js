// 註冊表單的欄位驗證（AMS-F-001）。後端 backend/src/routes/auth.js 有相同規則，修改時要一起改。
// 每個函式回傳錯誤訊息，通過時回傳空字串。
const match = (pattern, message) => (value) => (pattern.test(value.trim()) ? '' : message)

const rules = {
  name: match(/^.{1,100}$/u, '請填寫姓名（最多 100 字）'),
  phone: match(/^09\d{2}-?\d{3}-?\d{3}$/, '手機格式不正確，例如 0912-345-678'),
  email: match(/^(?=.{1,255}$)[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Email 格式不正確'),
  zip_code: match(/^(\d{3}|\d{5}|\d{6})$/, '郵遞區號須為 3、5 或 6 碼數字'),
  address: match(/^.{1,255}$/u, '請填寫地址（最多 255 字）'),
  loginid: match(/^[A-Za-z0-9_]{4,50}$/, '帳號須為 4 至 50 個英文、數字或底線'),
  password: (value) =>
    passwordStrength(value) === 3 && !/[\r\n]/.test(value) ? '' : '密碼至少 8 碼，且須包含大小寫英文與數字',
}

// 0–3：長度、大小寫、數字各算一項；3 才符合規定
export function passwordStrength(password) {
  return [password.length >= 8, /[a-z]/.test(password) && /[A-Z]/.test(password), /\d/.test(password)].filter(Boolean)
    .length
}

export function validateRegistration(form) {
  const errors = {}
  for (const [field, check] of Object.entries(rules)) errors[field] = check(form[field])
  errors.confirm = form.confirm && form.confirm === form.password ? '' : '兩次輸入的密碼不一致'
  errors.agreed = form.agreed ? '' : '請先同意服務條款與隱私權政策'
  return errors
}
