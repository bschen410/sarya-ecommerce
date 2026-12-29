import express from 'express'
import { errorHandler, notFound } from './middleware/errorHandler.js'
import { accountRouter } from './routes/account.js'
import { addressesRouter } from './routes/addresses.js'
import { adminCatalogRouter } from './routes/adminCatalog.js'
import { adminDiscountsRouter } from './routes/adminDiscounts.js'
import { adminInboundRouter } from './routes/adminInbound.js'
import { adminInventoryRouter } from './routes/adminInventory.js'
import { adminOrdersRouter } from './routes/adminOrders.js'
import { adminProductsRouter } from './routes/adminProducts.js'
import { adminReportsRouter } from './routes/adminReports.js'
import { adminReviewsRouter } from './routes/adminReviews.js'
import { adminShipmentsRouter } from './routes/adminShipments.js'
import { adminStocktakesRouter } from './routes/adminStocktakes.js'
import { adminStorageBinsRouter } from './routes/adminStorageBins.js'
import { adminUsersRouter } from './routes/adminUsers.js'
import { adminWarehousesRouter } from './routes/adminWarehouses.js'
import { authRouter } from './routes/auth.js'
import { cartRouter } from './routes/cart.js'
import { categoriesRouter } from './routes/categories.js'
import { checkoutRouter } from './routes/checkout.js'
import { healthRouter } from './routes/health.js'
import { memberOrdersRouter } from './routes/memberOrders.js'
import { ordersRouter } from './routes/orders.js'
import { productsRouter } from './routes/products.js'
import { quotationRouter } from './routes/quotation.js'
import { reviewsRouter } from './routes/reviews.js'

export const app = express()

app.disable('x-powered-by')
app.use(express.json())

// 新增 API：在 routes/ 建一個檔案，並在這裡掛上路徑
app.use('/api/health', healthRouter)
app.use('/api/auth', authRouter)
app.use('/api/categories', categoriesRouter)
app.use('/api/products', productsRouter)
app.use('/api/quotation', quotationRouter)
app.use('/api/admin/products', adminProductsRouter)
app.use('/api/admin/catalog', adminCatalogRouter)
app.use('/api/admin/discounts', adminDiscountsRouter)
app.use('/api/cart', cartRouter)
app.use('/api/account', accountRouter)
app.use('/api/addresses', addressesRouter)
app.use('/api/checkout', checkoutRouter)
app.use('/api/orders', ordersRouter)
app.use('/api/me/orders', memberOrdersRouter)
app.use('/api/reviews', reviewsRouter)
app.use('/api/admin/orders', adminOrdersRouter)
app.use('/api/admin/reports', adminReportsRouter)
app.use('/api/admin/reviews', adminReviewsRouter)
app.use('/api/admin/warehouses', adminWarehousesRouter)
app.use('/api/admin/inventory', adminInventoryRouter)
app.use('/api/admin/inbound', adminInboundRouter)
app.use('/api/admin/shipments', adminShipmentsRouter)
app.use('/api/admin/stocktakes', adminStocktakesRouter)
app.use('/api/admin/storage-bins', adminStorageBinsRouter)
app.use('/api/admin', adminUsersRouter)

// 必須放在所有路由之後
app.use(notFound)
app.use(errorHandler)
