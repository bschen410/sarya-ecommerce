export const money = (amount) => `NT$${amount.toLocaleString('zh-TW')}`

export function discountLabel(price, salePrice) {
  const percent = Math.round((salePrice / price) * 100)
  return percent % 10 === 0 ? percent / 10 : percent
}
