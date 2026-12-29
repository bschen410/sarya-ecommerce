// 路由中直接 throw new HttpError(404, '找不到商品')，由 middleware/errorHandler.js 轉成回應
export class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.name = 'HttpError'
    this.status = status
  }
}
