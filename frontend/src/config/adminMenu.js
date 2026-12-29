// 後台側邊選單。roles 為可看到該項目的角色；管理員（admin）可看到全部（見 auth.hasAnyRole）。
// 路由由這份設定產生（router/index.js），選單與權限只需維護這一處。
export const adminMenu = [
  {
    group: '總覽',
    items: [{ name: 'admin-dashboard', path: '', title: '儀表板', roles: ['sales', 'warehouse'] }],
  },
  {
    group: '銷售',
    items: [
      { name: 'admin-products', path: 'products', title: '商品管理', subsystem: 'PCS', roles: ['sales'] },
      { name: 'admin-catalog-meta', path: 'catalog-meta', title: '分類與規格', subsystem: 'PCS', roles: ['sales'] },
      { name: 'admin-orders', path: 'orders', title: '訂單管理', subsystem: 'OMS', roles: ['sales'] },
      { name: 'admin-promotions', path: 'promotions', title: '優惠活動', subsystem: 'DPS', roles: ['sales'] },
      { name: 'admin-reviews', path: 'reviews', title: '評價管理', subsystem: 'RVS', roles: ['sales'] },
      { name: 'admin-sales-reports', path: 'reports/sales', title: '銷售報表', subsystem: 'RPS', roles: ['sales'] },
    ],
  },
  {
    group: '倉儲',
    items: [
      { name: 'admin-inventory', path: 'inventory', title: '庫存查詢', subsystem: 'WMS', roles: ['warehouse'] },
      { name: 'admin-storage-bins', path: 'storage-bins', title: '儲位維護', subsystem: 'WMS', roles: ['warehouse'] },
      { name: 'admin-inbound', path: 'inbound', title: '進貨入庫', subsystem: 'WMS', roles: ['warehouse'] },
      { name: 'admin-shipments', path: 'shipments', title: '揀貨出貨', subsystem: 'WMS', roles: ['warehouse'] },
      { name: 'admin-stocktakes', path: 'stocktakes', title: '盤點', subsystem: 'WMS', roles: ['warehouse'] },
      { name: 'admin-stock-reports', path: 'reports/stock', title: '庫存報表', subsystem: 'RPS', roles: ['warehouse'] },
    ],
  },
  {
    group: '系統管理',
    items: [
      { name: 'admin-employees', path: 'employees', title: '員工帳號', subsystem: 'AMS', roles: ['admin'] },
      { name: 'admin-members', path: 'members', title: '會員管理', subsystem: 'AMS', roles: ['admin'] },
      { name: 'admin-warehouses', path: 'warehouses', title: '倉庫資料', subsystem: 'WMS', roles: ['admin'] },
    ],
  },
]
