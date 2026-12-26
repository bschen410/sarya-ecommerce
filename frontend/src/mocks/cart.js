import { products } from './products'

export const demoCartItems = [
  { productid: 2, qty: 1 },
  { productid: 16, qty: 1 },
  { productid: 9001, qty: 1 },
]

export const cartProducts = [
  ...products.map((product) => {
    if (product.productid === 2) return { ...product, model: '100-100001405WOF', icon: 'cpu' }
    if (product.productid === 16) {
      return { ...product, model: 'MZ-V9P2T0BW', salePrice: 4667, promotion: 'SSD 週年慶 85 折', icon: 'storage' }
    }
    if (product.productid === 9) return { ...product, specs: 'DDR5 ・ 32GB ・ 6000MHz', icon: 'memory' }
    if (product.productid === 10) return { ...product, specs: 'DDR5 ・ 32GB ・ 6400MHz', icon: 'memory' }
    return product
  }),
  {
    productid: 9001,
    brand: 'Lian Li',
    name: 'Lian Li UNI FAN SL120 V2 ARGB 風扇 3入組',
    model: 'UF-SLV2-3B',
    price: 2590,
    promotion: 'ARGB 風扇買一送一',
    icon: 'fan',
    note: '另贈 1 組',
  },
  {
    productid: 9002,
    brand: 'Kingston',
    name: 'Kingston FURY Beast DDR4-3200 16GB(8GBx2) 記憶體',
    price: 1290,
    specs: 'DDR4 ・ 16GB ・ 3200MHz',
    icon: 'memory',
  },
  {
    productid: 9003,
    brand: 'Noctua',
    name: 'Noctua NH-D15 G2 雙塔空冷散熱器',
    price: 5290,
    specs: '空冷',
    icon: 'cooler',
  },
]

export const recommendedProductIds = [9, 10, 9002, 9003]
