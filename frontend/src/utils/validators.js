// 表單的欄位驗證：註冊（AMS-F-001）、收件地址、信用卡。
// 後端 backend/src/validation.js 與 routes/auth.js 有相同規則，修改時要一起改；信用卡只在前端檢查。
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

export const validateAddress = (form) => ({
  recipient: rules.name(form.recipient),
  recv_phone: rules.phone(form.recv_phone),
  zip_code: rules.zip_code(form.zip_code),
  detail: rules.address(form.detail),
})

// 模擬付款，只檢查格式；有效期限到當月最後一天為止
export function validateCard({ number, expiry, cvc }, now = new Date()) {
  const [, month, year] = /^(0[1-9]|1[0-2])\s*\/\s*(\d{2})$/.exec(expiry.trim()) ?? []
  const expired = month && new Date(2000 + Number(year), Number(month), 1) <= now
  return {
    number: /^\d{16}$/.test(number.replace(/[\s-]/g, '')) ? '' : '卡號須為 16 碼數字',
    expiry: !month ? '格式為 MM / YY' : expired ? '卡片已過期' : '',
    cvc: /^\d{3}$/.test(cvc) ? '' : '安全碼為 3 碼數字',
  }
}

export function validateRegistration(form) {
  const errors = {}
  for (const [field, check] of Object.entries(rules)) errors[field] = check(form[field])
  errors.confirm = form.confirm && form.confirm === form.password ? '' : '兩次輸入的密碼不一致'
  errors.agreed = form.agreed ? '' : '請先同意服務條款與隱私權政策'
  return errors
}

export const validateProfile = (form) => ({
  name: rules.name(form.name),
  email: rules.email(form.email),
  phone: rules.phone(form.phone),
})

export function validatePasswordChange(form) {
  const currentError = form.current_password ? '' : '請輸入目前密碼'
  const newError = rules.password(form.new_password)
  const sameError =
    !newError && form.current_password && form.new_password === form.current_password
      ? '新密碼不可與目前密碼相同'
      : ''
  return {
    current_password: currentError,
    new_password: newError || sameError,
    confirm: form.confirm && form.confirm === form.new_password ? '' : '兩次輸入的新密碼不一致',
  }
}

export function validateEmployee(form, { isEdit = false, isAdmin = false } = {}) {
  const errors = {
    name: rules.name(form.name),
    email: rules.email(form.email),
    roles: !isAdmin && !form.roles?.length ? '請至少指派一個角色' : '',
    storeid: form.roles?.includes('warehouse') && !form.storeid ? '倉管人員必須指派所屬倉庫' : '',
  }
  if (!isEdit) {
    errors.loginid = rules.loginid(form.loginid)
    errors.password = rules.password(form.password)
  }
  return errors
}
