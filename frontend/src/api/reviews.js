import { api } from './client'

export function createReview({ orderid, productid, rating, comment }) {
  return api.post('/reviews', { orderid, productid, rating, comment })
}

export function fetchMyReviews() {
  return api.get('/reviews/my')
}

export function fetchAdminReviews(query) {
  return api.get('/admin/reviews', { query })
}
