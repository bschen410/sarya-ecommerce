// 模擬商品與分類 API，回應格式與 backend/src/routes/products.js 相同，資料取自 seed.sql
import { vi } from 'vitest'
import { api, ApiError } from '@/api/client'

export const categoryRows = [
  { code: 'components', name: '電腦零組件', parent_code: null, sort_order: 1 },
  { code: 'peripherals', name: '週邊設備', parent_code: null, sort_order: 2 },
  { code: 'gpu', name: '顯示卡', parent_code: 'components', sort_order: 4 },
]

const row = (fields) => ({
  image: null, sale_price: null, promotion: null, warranty_months: 36, sn_required: true, max_qty: fields.available_qty, ...fields,
})
const gpuSale = { code: 'SPCGPU88', method: 'rate', description: '顯示卡限時特價 88 折', end_date: '2027-01-16' }

export const productRows = [
  row({ productid: 1, brand: 'AMD', name: 'AMD Ryzen 7 9800X3D 8核16緒 處理器', model: '100-100001084WOF', category: 'cpu', price: 15990, sn_required: false, available_qty: 3 }),
  row({ productid: 12, brand: 'ASUS', name: 'ASUS TUF Gaming GeForce RTX 5070 Ti 16GB 顯示卡', model: 'TUF-RTX5070TI-O16G-GAMING', category: 'gpu', price: 29990, sale_price: 26391, promotion: gpuSale, available_qty: 15 }),
  row({ productid: 13, brand: 'MSI', name: 'MSI GeForce RTX 5060 Ti VENTUS 2X 16G OC 顯示卡', model: 'RTX 5060 Ti 16G VENTUS 2X OC', category: 'gpu', price: 15490, available_qty: 14 }),
  row({ productid: 14, brand: 'GIGABYTE', name: 'GIGABYTE Radeon RX 9070 XT GAMING OC 16G 顯示卡', model: 'GV-R9070XTGAMING OC-16GD', category: 'gpu', price: 22990, sale_price: 20231, promotion: gpuSale, available_qty: 13 }),
  row({ productid: 15, brand: 'ASUS', name: 'ASUS DUAL GeForce RTX 4060 O8G 顯示卡', model: 'DUAL-RTX4060-O8G', category: 'gpu', price: 9990, available_qty: 12 }),
  row({ productid: 29, brand: 'Lian Li', name: 'Lian Li UNI FAN SL120 V2 ARGB 風扇 3入組', model: 'UF-SLV2-3B', category: 'fan', price: 2590, promotion: { code: 'SPCFANBOGO', method: 'bogo', description: 'ARGB 風扇買一送一', end_date: '2027-01-26' }, sn_required: false, available_qty: 40, max_qty: 20 }),
  row({ productid: 31, brand: 'LG', name: 'LG UltraGear 27GR93U 27吋 4K 144Hz 電競螢幕', model: '27GR93U-B', category: 'monitor', price: 10990, available_qty: 0 }),
]

const details = {
  12: {
    description: '軍規用料，三風扇散熱。',
    specs: [
      { field_id: 13, name: '晶片', value: 'GeForce RTX 5070 Ti', unit: null },
      { field_id: 14, name: '顯存容量', value: '16', unit: 'GB' },
      { field_id: 15, name: '建議電源', value: '750', unit: 'W' },
    ],
  },
}

const gpuSpecs = [
  { field_id: 14, name: '顯存容量', unit: 'GB', category_name: '顯示卡', values: ['16', '8'] },
  { field_id: 15, name: '建議電源', unit: 'W', category_name: '顯示卡', values: ['550', '600', '750', '850'] },
]
const gpuProductSpecs = {
  12: ['14:16', '15:750'],
  13: ['14:16', '15:600'],
  14: ['14:16', '15:850'],
  15: ['14:8', '15:550'],
}

function getProduct(id, overrides) {
  if (!/^\d+$/.test(id)) throw new ApiError(400, '商品編號格式錯誤')
  const found = productRows.find((p) => p.productid === Number(id))
  if (!found) throw new ApiError(404, '找不到商品')
  return {
    ...found, description: null, specs: [], warehouses: [], avg_rating: null, review_count: 0, reviews: [],
    ...details[id], ...overrides,
  }
}

// 模擬分類、品牌及規格篩選，其餘條件由後端測試負責；detail 可覆寫商品詳細的欄位。
// 回傳 spy，可檢查送出的 query。
export function mockProductApi({ detail } = {}) {
  return vi.spyOn(api, 'get').mockImplementation(async (path, { query = {} } = {}) => {
    if (path === '/categories') return categoryRows
    if (path !== '/products') return getProduct(path.replace('/products/', ''), detail)
    const inCategory = productRows.filter((p) => !query.category || p.category === query.category)
    const selected = [query.brand ?? []].flat()
    const selectedSpecs = [query.spec ?? []].flat()
    const fields = [...new Set(selectedSpecs.map((spec) => spec.split(':')[0]))]
    const names = [...new Set(inCategory.map((p) => p.brand))].sort()
    return {
      products: inCategory.filter((p) =>
        (!selected.length || selected.includes(p.brand)) &&
        fields.every((field) => selectedSpecs.some((spec) => spec.startsWith(`${field}:`) && gpuProductSpecs[p.productid]?.includes(spec))),
      ),
      brands: names.map((name) => ({ name, count: inCategory.filter((p) => p.brand === name).length })),
      specs: query.category === 'gpu' ? gpuSpecs : [],
    }
  })
}
