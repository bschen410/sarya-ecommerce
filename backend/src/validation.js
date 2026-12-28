// 聯絡資料的格式，註冊與收件地址共用；前端 utils/validators.js 有相同規則，修改時要一起改
import { HttpError } from './errors.js'

export const NAME = [/^\P{Cc}{1,100}$/u, '請填寫姓名（最多 100 字）']
export const PHONE = [/^09\d{2}-?\d{3}-?\d{3}$/, '手機格式不正確，例如 0912-345-678']
export const ZIP_CODE = [/^(\d{3}|\d{5}|\d{6})$/, '郵遞區號須為 3、5 或 6 碼數字']
export const ADDRESS = [/^\P{Cc}{1,255}$/u, '請填寫地址（最多 255 字）']

// rules：{ 欄位: [格式, 錯誤訊息] }；回傳去除前後空白的值，格式錯誤回 400
export function parseFields(body = {}, rules) {
  const data = {}
  for (const [field, [pattern, message]] of Object.entries(rules)) {
    const value = typeof body[field] === 'string' ? body[field].trim() : ''
    if (!pattern.test(value)) throw new HttpError(400, message)
    data[field] = value
  }
  return data
}

export const formatPhone = (phone) => phone.replace(/^(\d{4})-?(\d{3})-?(\d{3})$/, '$1-$2-$3')
