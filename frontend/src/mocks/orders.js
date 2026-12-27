export const demoOrders = [
  {
    id: 'SY20261128-0042',
    date: '2026-11-28 21:14',
    status: '出貨中',
    total: 30481,
    delivery: '宅配到府',
    payment: '信用卡',
    items: [
      { name: 'ASUS TUF Gaming GeForce RTX 5070 Ti 16GB 顯示卡', quantity: 1, price: 26391 },
      { name: 'Seasonic FOCUS GX-850 ATX3.1 全模組電源供應器', quantity: 1, price: 4290 },
    ],
    stages: [
      { name: '已接單', date: '11/28 21:14', completed: true },
      { name: '處理中', date: '11/29 09:02', completed: true },
      { name: '出貨中', date: '11/29 16:40', completed: true },
      { name: '已結案', date: '—', completed: false },
    ],
  },
  {
    id: 'SY20261115-0017',
    date: '2026-11-15 13:05',
    status: '已結案',
    total: 6670,
    delivery: '宅配到府',
    payment: '信用卡',
    items: [{ name: '示範商品組合', quantity: 1, price: 6670 }],
    stages: [
      { name: '已接單', date: '11/15 13:05', completed: true },
      { name: '處理中', date: '11/16 09:00', completed: true },
      { name: '出貨中', date: '11/16 16:00', completed: true },
      { name: '已結案', date: '11/18 14:00', completed: true },
    ],
  },
  {
    id: 'SY20261102-0008',
    date: '2026-11-02 10:40',
    status: '已取消',
    total: 4290,
    delivery: '宅配到府',
    payment: '信用卡',
    items: [{ name: 'Seasonic FOCUS GX-850 ATX3.1 全模組電源供應器', quantity: 1, price: 4290 }],
    stages: [
      { name: '已接單', date: '11/02 10:40', completed: true },
      { name: '已取消', date: '11/02 11:00', completed: true },
    ],
  },
]
