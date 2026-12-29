# AGENTS.md

## 專案概要

**沙亞 Sarya（WMBS, Web-based Mall Business System）**：銷售電腦零組件與 3C 產品的線上商城。核心是關聯式資料庫，重點在多角色作業流程與 **多人同時下單時庫存、訂單資料的正確性**。

- 需求規格書：`docs/srs/`
  - 2.3 功能性需求、2.4 資料需求、2.5 非功能性需求、2.8 商業規則（BR-xxx）、Section 4 資料庫綱要
  - 需求編號格式：`子系統-類型-流水號`，類型 `F` 功能 / `D` 資料 / `N` 非功能；優先序 1 必要、2 次要、3 選擇性
- 角色：會員（customer）、銷售人員（sales）、倉管人員（warehouse）、系統管理員（admin）

### 子系統代號

| 代號 | 子系統 | 代號 | 子系統 |
|---|---|---|---|
| AMS | 帳號與會員管理 | PLS | 付款與物流 |
| PCS | 商品型錄 | DPS | 優惠折扣與沙幣紅利 |
| SFCS | 搜尋與篩選 | WMS | 倉儲管理 |
| SCS | 購物車與線上估價 | RPS | 報表統計 |
| OMS | 訂單管理 | RVS | 評價管理 |

## 目前狀態與目錄結構

資料庫、Docker 部署、後端骨架、`GET /api/categories`、登入 / 註冊 / 角色權限、商品列表與詳細、購物車、結帳與建立訂單（API 與前端）已完成。
訂單列表、取消、狀態更新、出貨與沙幣回饋尚未實作。

```
docker-compose.yml        # db（PostgreSQL）、backend（Express）、web（Nginx + 前端靜態檔）
.env.example              # 所有可調整的設定；複製為 .env 使用，.env 不可 commit
backend/                  # Node.js 24 + Express 5（ES modules）
  src/app.js              # Express app，在此掛上各路由
  src/server.js           # 啟動與關閉
  src/config.js           # 讀取環境變數
  src/db.js               # PostgreSQL 連線池、withTransaction
  src/errors.js           # HttpError
  src/users.js            # 使用者與角色查詢（登入、JWT 驗證共用）
  src/pricing.js          # 特價與可購買數量的 SQL 片段（商品、購物車、結帳共用）
  src/products.js         # 商品欄位查詢與回應格式（商品、購物車、結帳共用）
  src/cart.js             # 購物車鎖定與可否購買的判斷（購物車、結帳共用）
  src/checkout.js         # 結帳金額計算 quote()（試算與下單共用）
  src/inventory.js        # 倉庫分配與預扣庫存 reserveStock()
  src/validation.js       # 姓名、電話、地址格式（註冊、收件地址共用）
  src/middleware/         # 統一錯誤處理、auth.js（requireAuth / requireRole）
  src/routes/             # 每個資源一個檔案，範本：categories.js
  tests/                  # Vitest + Supertest，範本：categories.test.js
  db/migrations/
    001_schema.sql        # 所有資料表（依 SRS Section 4）
    002_rules_views.sql   # 商業規則 trigger 與 view
  db/seed.sql             # 示範資料（WMBS-N-802）
frontend/                 # Vue 3 + Vite + Vue Router + Pinia + Tailwind CSS v4
  src/api/client.js       # API client：自動帶 JWT、401 時登出並導回登入頁
  src/api/products.js     # 商品 API；資料庫欄位名在此轉成元件用的名稱
  src/api/cart.js         # 購物車 API
  src/api/checkout.js     # 收件地址、試算、訂單 API
  src/stores/             # Pinia：auth（token/角色）、cart、catalog（分類樹）
  src/router/index.js     # 路由與角色守衛（meta.requiresAuth / meta.roles）
  src/config/adminMenu.js # 後台側邊選單與各頁可見角色（路由由此產生）
  src/layouts/            # StorefrontLayout（前台）、AdminLayout（後台）
  src/assets/main.css     # Tailwind 入口；主題變數以 @theme 定義
  src/utils/              # 共用純函式（不依賴 Vue），例如 price.js 的折數計算、stock.js 的可售狀態、validators.js 的表單驗證
  tests/                  # Vitest
  nginx.conf              # 靜態檔、Vue Router fallback、/api 反向代理
docs/srs/Team7_Phase2.pdf
```

### 技術棧（SRS 2.6 / 2.7，新增程式碼時須遵守）

- 後端：Node.js 24 LTS + Express 5，RESTful API，掛在 `/api` 下
- 資料庫：PostgreSQL 18（透過資料庫驅動程式直接存取，SQL 一律參數化）
- 前端：Vue 3 + Vite，前後端分離；部署時編譯成靜態檔由 Nginx 提供
- Nginx 反向代理 `/api` → 後端
- Docker Compose 一次建起 Nginx、前端、後端、PostgreSQL（WMBS-N-801）
- 驗證：JWT，有效期限 2 小時；密碼以 bcrypt 雜湊

後端程式放 `backend/`，前端放 `frontend/`。新增 script 或設定檔時同步更新本檔。

## 啟動

```bash
docker compose up --build       # 全部服務，http://localhost:8080
docker compose up -d db         # 只啟動資料庫（後端在本機開發、跑後端測試時）
docker compose down -v          # 刪除資料庫資料，下次啟動重新執行 migration + seed
```

所有設定都有預設值，沒有 `.env` 也能啟動。啟動順序為 db → backend → web，前一個健康檢查通過才啟動下一個。

## 後端

```bash
cd backend
npm install
npm run dev     # http://localhost:3000/api，存檔自動重啟（需先停掉 backend container）
npm test        # 需要 db container；自動重建 sarya_test，不影響開發資料
```

新增一支 API（參考 `src/routes/categories.js`）：

1. 在 `src/routes/` 建立路由檔，在 `src/app.js` 以 `/api/...` 掛上。
2. 查詢用 `pool.query('... WHERE x = $1', [x])`；交易用 `withTransaction(async (client) => { ... })`，
   裡面的查詢都用 `client`，丟出錯誤就會全部 rollback（參考 `src/routes/auth.js` 的註冊）。
3. 需要登入的 API 加上權限 middleware（見下方「登入與權限」）。
4. 在 `tests/` 加上測試；需要登入時用 `signToken(userId)` 產生 token。

- 錯誤直接 `throw new HttpError(404, '找不到商品')`，不需要 try/catch（Express 5 會處理 async 錯誤）。
  回應格式固定為 `{ message }`；資料庫 trigger 的 `P0001` 會自動轉成 409 `{ code: 'BR-xxx', message }`。
- `pg` 會把 `DECIMAL`（金額）與 `COUNT(*)`（bigint）以字串回傳，回應前要自行轉成數字。
- `GET /api/health`：資料庫正常回 200，無法連線回 503；Docker 以此判斷後端是否就緒。

### 登入與權限（WMBS-N-502、WMBS-N-503）

| API | 說明 |
|---|---|
| `POST /api/auth/login` `{ loginid, password }` | `loginid` 可填帳號或 Email。200 `{ token, user }`；帳號不存在或密碼錯誤 401；停權 / 停用 / 未驗證 403 |
| `POST /api/auth/register` `{ loginid, password, name, email, phone, zip_code, address }` | 201 `{ token, user }`，等同已登入；格式錯誤 400；帳號或 Email 重複 409 |
| `GET /api/auth/me` | 目前登入的 `user`；token 無效、過期或帳號已停權 401 |

`user` 格式為 `{ user_id, loginid, name, roles }`，`roles` 取自 `v_user_roles`（`customer` / `sales` / `warehouse` / `admin`）。

```js
import { requireAuth, requireRole } from '../middleware/auth.js'

router.get('/', requireAuth, handler)                        // 只要登入
router.get('/', requireRole('sales'), handler)               // 指定角色，可列多個；已包含登入檢查
```

- 通過後用 `req.user` 取得目前使用者。會員 API 一律以 `req.user.user_id` 當查詢條件，不要相信前端傳來的會員編號。
- 管理員可通過所有後台角色的檢查，但不能通過 `requireRole('customer')`，因為管理員沒有 `customer` 資料。
- 每個請求都會重新查詢帳號狀態與角色，停權或改角色後立即生效（BR-021），不需要處理 token 黑名單。
- `JWT_SECRET` 沒設定時每次啟動隨機產生，後端重啟（包括 `npm run dev` 存檔重啟）後要重新登入；
  不想重複登入就在 `.env` 填入固定值。
- 註冊的帳號不可含 `@`，登入時才能分辨帳號與 Email；Email 一律轉小寫儲存。之後新增員工帳號時也要遵守。
- Email 驗證信（AMS-F-008）與忘記密碼（AMS-F-005）尚未實作，註冊後直接為 `active`。

### 商品（PCS-F-004、SFCS-F-001～003）

公開 API，不需登入，只回傳上架商品。

| API | 說明 |
|---|---|
| `GET /api/products` | 200 `{ products, brands, specs }`；參數格式錯誤 400 |
| `GET /api/products/:id` | 200 單一商品；編號不是合法整數 400；不存在或已下架 404 |

列表的 query 參數都可省略，空字串視為沒填：

| 參數 | 說明 |
|---|---|
| `keyword` | 搜尋名稱、品牌、型號，不分大小寫；以空白分隔多個詞時全部都要符合 |
| `category` | 分類代碼，包含所有下層分類 |
| `brand` | 可重複，例如 `brand=ASUS&brand=MSI`，符合任一即可 |
| `spec` | 可重複，格式為 `欄位編號:規格值`；同欄位符合任一值，不同欄位都要符合 |
| `min_price`、`max_price` | 包含上下限，以特價後的價格比較 |
| `in_stock` | `true` 時只列出可售數量大於 0 的商品 |
| `sort` | `newest`（預設）、`price_asc`、`price_desc`；價格為特價後的價格 |

- 商品欄位：`product` 表的欄位，加上 `sale_price`（沒有特價為 `null`）、`available_qty`、
  `max_qty`（最多可購買的數量；買一送一要留庫存給贈品，為可售數量的一半，其他商品等於可售數量）、
  `promotion`（`{ code, method, description, end_date }`，沒有活動為 `null`；買一送一的 `method` 為 `bogo`，沒有 `sale_price`）。
- `brands` 為 `[{ name, count }]`，套用品牌以外的所有篩選條件，供品牌選項使用。
- `specs` 為 `[{ field_id, name, unit, category_name, values }]`，有指定分類時列出符合關鍵字、分類、價格及庫存條件的上架商品規格；不受品牌與規格選取影響。
- 詳細另有 `description`、`specs`（`[{ field_id, name, value, unit }]`）、`warehouses`（各啟用倉庫的 `available_qty`）、
  `avg_rating`（沒有評價為 `null`）、`review_count`、`reviews`（不含會員與訂單資料）。
- **特價一律用 `src/pricing.js`**，不要另外寫算法：product 的別名用 `p`，`FROM` 接上 `SPECIAL_JOIN`，
  再使用 `SALE_PRICE`（特價或 `NULL`）、`FINAL_PRICE`（實際售價）。特價 = `ROUND(price × rate)`，買一送一不影響單價。

### 購物車（SCS-F-001、SCS-F-002）

全部限會員，且只能存取自己的購物車。每支都回傳 200 與整台購物車 `{ items, discounts }`。

| API | 說明 |
|---|---|
| `GET /api/cart` | 購物車內容，價格、活動與庫存都是最新的 |
| `POST /api/cart/items` `{ productid, quantity }` | 加入商品；已在購物車內則累加後再檢查庫存 |
| `PATCH /api/cart/items/:productid` `{ quantity }` | 改成指定數量；不在購物車內 404 |
| `DELETE /api/cart/items/:productid` | 移除；已經不在購物車內也視為成功 |

- 數量不是正整數 400；商品不存在 404；已下架或超過 `max_qty` 409。
- `items` 為商品欄位加上 `quantity`、`issue`。`issue` 是不能結帳的原因：`off_shelf`、`out_of_stock`、
  `insufficient_stock`，可以購買時為 `null`。
- `discounts` 是進行中的免運與季節折扣（`{ code, type, description, threshold, rate }`），供門檻提示使用。
- 加入購物車不會保留庫存，下單時才預扣。修改購物車與下單都要先用 `lockCart()` 鎖定 `cart` 那一列（`FOR UPDATE`）。

### 結帳與訂單（OMS-F-001、PLS-F-001～004、DPS-F-004、SCS-F-004～005）

全部限會員，且只能使用自己的購物車、地址與訂單。

| API | 說明 |
|---|---|
| `GET /api/addresses` | 自己的收件地址，第一筆是註冊時填的 |
| `POST /api/addresses` `{ recipient, recv_phone, zip_code, detail }` | 201 新地址；修改與刪除尚未實作 |
| `POST /api/checkout/preview` `{ productids, ship_method, coin_used, discount_code }` | 試算金額，不寫入資料 |
| `POST /api/orders` 同上，另加 `{ address_id, payment_method, expected_total }` | 201 訂單內容；`expected_total` 填試算的 `total` |
| `GET /api/orders/:id` | 單一訂單；別人的訂單與不存在都回 404 |

- 前端只傳要結帳的商品編號，數量讀購物車、價格讀資料庫。格式錯誤 400；庫存不足、金額已變更、折扣碼或沙幣不符條件 409。
- **金額只在 `src/checkout.js` 計算**，試算與下單都呼叫 `quote()`，不要另外寫算法：
  1. `items_total` = 特價後小計；季節折扣的門檻以此判斷，符合的全部自動套用，多個時依序連乘。
  2. `goods_total` = 再扣季節折扣；免運門檻與稅額（5%）以此計算，**沙幣不先扣除**。
  3. `total` = `goods_total` − 沙幣 + 運費 + 稅額。季節折扣與稅額四捨五入到元。
- SRS 未定義、團隊決定的規則：基本運費宅配 100、超商取貨 60；沙幣上限為餘額與 `goods_total` 較小者；
  折扣碼只檢查是否有效，因為符合條件的折扣已自動套用，不會多折一次。
- 買一送一為買 N 送 N：贈品也預扣庫存，另寫一列 `unit_price`、`item_subtotal` 為 0 的 `order_item`。
- `order_item.unit_price` 存原價、`item_subtotal` 存特價後小計；`orders.subtotal` 為原價合計，`discount_amt` 為特價加季節折扣。
- 下單在同一個交易內完成，鎖定順序固定為 `cart` → `customer` → `inventory`（依 `productid, storeid`）。
  **之後取消訂單、出貨、沙幣回饋等會動到這些表的功能也要照同樣順序鎖定**，否則會 deadlock。
- 倉庫分配：整張訂單單一倉庫 → 單項商品單一倉庫 → 拆倉。拆倉時同一商品有多列 `order_item`，各自記錄 `reserved_storeid`；
  取消或出貨時要逐列處理。預扣只改 `reserved_qty`，不寫 `wh_log`。
- 付款為模擬：信用卡直接為 `paid`；ATM 產生虛擬帳號、狀態 `pending`。卡號、有效期限、安全碼只在前端檢查格式，
  不可傳到後端、寫入資料庫或 log。

## 前端

```bash
cd frontend
npm install
npm run dev     # http://localhost:5173，/api 代理到 VITE_API_PROXY_TARGET（預設 http://localhost:3000）
npm test        # Vitest
npm run build   # 輸出 dist/，正式環境由 Nginx 提供
```

- 樣式使用 Tailwind CSS v4（`@tailwindcss/vite`），直接寫 utility class；重複的 UI（按鈕、卡片等）
  抽成 Vue 元件，不要到處複製同一串 class。目前只有基本排版，視覺設計尚未進行。
- 呼叫後端一律透過 `src/api/client.js` 的 `api.get/post/...`，路徑不含 `/api` 前綴。
- 表單欄位用 `FormField.vue`（標籤、輸入框、錯誤訊息），密碼用 `PasswordField.vue`；範例見 `RegisterForm.vue`。
- 商品列表的篩選條件只存在網址 query（名稱與 API 參數相同），不要另外用 ref 保存一份。
- 可售狀態用 `utils/stock.js` 的 `stockStatus()`：可售 5 件以下為「少量」（SRS 未定義，暫定值）；畫面不顯示數量。
- 新增後台頁面：在 `src/config/adminMenu.js` 加一項並指定 `roles`；管理員自動可見全部。
- 購物車內容只透過 `stores/cart.js` 存取，登入後自動載入、登出後清空；修改失敗時會丟出錯誤，由頁面用
  `errorMessage(e)`（`api/client.js`）顯示。
- 目前前端假設的 API 介面（後端實作時須對齊或回頭修改前端）：
  - `/api/auth/*`——已實作，見「登入與權限」
  - `GET /api/categories` → `category` 表列陣列（`code, name, parent_code, sort_order`）——已實作
  - `/api/products`——已實作，見「商品」
  - `/api/cart`——已實作，見「購物車」
  - `/api/addresses`、`/api/checkout/preview`、`/api/orders`——已實作，見「結帳與訂單」
  - Token 失效時回 `401`；錯誤回應 body 帶 `message`

## 資料庫

### 建庫

使用 Docker 時會在首次啟動自動建庫（見「啟動」）。不使用 Docker 時手動執行：

```bash
createdb sarya
psql -d sarya -v ON_ERROR_STOP=1 -f backend/db/migrations/001_schema.sql
psql -d sarya -v ON_ERROR_STOP=1 -f backend/db/migrations/002_rules_views.sql
psql -d sarya -v ON_ERROR_STOP=1 -f backend/db/seed.sql
```

示範帳號密碼皆為 `Sarya1234`：`admin`、`sales01`、`wh_tpe` / `wh_txg` / `wh_khh`（三個倉庫的倉管）、
`member01`–`member03`。

### Migration 規則

- 檔名 `NNN_描述.sql`，三位數流水號遞增，依序執行（WMBS-N-803）。
- **不要修改已提交的 migration**；結構變更請新增下一號檔案（例如 `003_xxx.sql`）。
  例外：在第一版正式交付前，若團隊明確要求整理 schema，可直接改 001/002，並一併更新 `seed.sql`。
- 新增 migration 時，在 `docker-compose.yml` 的 `db.volumes` 加一行掛載；資料庫 container 只在資料為空時執行 SQL，
  組員更新後需 `docker compose down -v` 重新建庫。
- schema 變更後須確認 `seed.sql` 仍能在全新資料庫上完整執行。
- seed 用明確 ID 插入後，要用 `setval(...)` 校正 sequence（參考現有寫法）。

### 命名與寫法慣例

- 表名、欄位名用 `snake_case`；主鍵沿用 SRS 命名（`productid`、`storeid`、`orderid` 不加底線，
  其餘如 `user_id`、`customer_id` 有底線）——照現有欄位名稱寫，不要自行「統一」。
- 列舉值用 `VARCHAR` + `CHECK (... IN (...))`，值為小寫英文（如 `received`、`on_shelf`）。
- 金額 `DECIMAL(10, 2)`；沙幣、數量用 `INT`；時間用 `TIMESTAMPTZ`。
- SRS Section 4 沒有、但 2.3/2.4 需要而補上的表或欄位，以註解 `-- [EXT]` 標註並註明來源需求編號。
- 實作某條商業規則的 constraint / trigger，旁邊用註解標上 `BR-xxx`。
- Trigger 違反規則時 `RAISE EXCEPTION 'BR-xxx: 中文說明' USING ERRCODE = 'P0001'`；
  後端會依 `P0001` 與 `BR-xxx` 前綴轉成 409 錯誤回應。
- 資料表須維持 3NF（WMBS-N-406）。訂單明細的 `product_name`、`unit_price` 是刻意保存的下單快照（BR-011），不是冗餘。

### 重要的既有設計

- `users` 為 superclass，`admin` / `employee` / `customer` 為子類；角色查詢用 `v_user_roles`。
  管理員同時存在於 `employee`，以便作為 `wh_log`、`order_log` 的經辦人。
- 可售數量 = `on_hand_qty - reserved_qty`，只計算 `active` 倉庫；用 `v_product_stock`。
- 訂單狀態轉換由 trigger `orders_status_transition` 強制（BR-010）。
- 特價活動期間重疊由 trigger 檢查（BR-007）；評價限已結案訂單由 trigger 檢查（BR-019）。
- `orders` 有 CHECK 保證 `total = subtotal - discount_amt - coin_used + shipping_fee + tax`（BR-005）。

## 商業規則重點（實作後端時最容易出錯的地方）

完整內容見 SRS 2.8，以下是必須特別注意的：

- **不可超賣（WMBS-N-403/604）**：下單預扣庫存必須在同一個交易內完成，用
  `SELECT ... FOR UPDATE` 或條件式 `UPDATE inventory SET reserved_qty = reserved_qty + $1
  WHERE ... AND on_hand_qty - reserved_qty >= $1` 並檢查影響列數。不要「先查再寫」。
- **金額計算（BR-005/006/009）**：售價為未稅價；稅額 = 折扣後金額 × 5%；運費、季節折扣作用於整筆訂單，
  特價折扣作用於指定商品；折扣後商品金額 ≥ 門檻時免運。三種折扣可同時套用。
- **訂單取消（OMS-F-005）**：只有 `received`、`processing` 可取消，取消時須釋放 `reserved_qty`、退還沙幣。
- **庫存異動（BR-013）**：每次 `on_hand_qty` 變動都必須寫一筆 `wh_log`，並記錄來源單據。
- **序號（BR-017）**：`sn_required` 商品出貨時每件對應一個 `in_stock` 序號，出貨後改為 `sold`。
- **沙幣（BR-018）**：訂單結案後才入帳（預設實付 1%），折抵不得超過餘額；每次異動寫 `coin_log`。
- **不可刪除（BR-020, PCS-F-005）**：有交易或庫存紀錄的商品、倉庫只能下架 / 停用。
- **帳號狀態（BR-021）**：`suspended` 會員不可登入、下單；`disabled` 員工不可登入後台。
- **權限（WMBS-N-503）**：每支 API 依角色控管，會員只能存取自己的資料；倉管只能操作所屬倉庫。
- **安全（WMBS-N-504）**：所有 SQL 參數化，禁止字串拼接；輸出須跳脫以防 XSS。

## 測試

SRS 2.7.3 要求的測試（建立後端時一併撰寫）：

- 每個子系統的 API 單元與整合測試，涵蓋註冊、下單、出貨、進貨、盤點
- 商業規則測試：庫存不可為負、特價期間不可重疊、折扣與總額計算、訂單狀態轉換
- 併發測試：多位使用者同時購買最後一件商品，只能有一筆成功

修改 SQL 後至少要在全新資料庫上跑完 migration + seed 無錯誤；後端的 `npm test` 每次都會這樣做。

## 協作慣例

- Commit 訊息採 Conventional Commits，scope 可用子系統或目錄，例如
  `feat(oms): ...`、`fix(db): ...`、`docs(srs): ...`。
- 程式碼識別字用英文；註解、錯誤訊息、文件可用繁體中文。
- 實作功能時在 PR / commit 說明中引用對應的需求編號（如 `OMS-F-001`、`BR-010`）。
- 需求不明確或 SRS 與 schema 衝突時，以 SRS 為準並回報差異，不要自行決定。

## 分支與 Pull Request

- 不直接 push 到 `main`；從最新的 `main` 開分支，命名 `類型/子系統-簡述`，例如
  `feat/oms-create-order`、`fix/db-stock-check`、`docs/readme`。
- 一個 PR 只做一件事；schema 變更與使用它的 API 可以放同一個 PR。
- **PR 標題即 squash 後的 commit 訊息**，必須符合 Conventional Commits（`feat(oms): 建立訂單與預扣庫存`）。
- PR 內容依 `.github/pull_request_template.md` 填寫：摘要、需求編號、測試方式、schema 變更檢查。
- 合併前至少 1 位組員 review 通過；CI 建立後須全部通過。
- 一律使用 **Squash and merge**；合併後刪除分支，後續修改從 `main` 開新分支。
