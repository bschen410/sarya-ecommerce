import request from 'supertest'
import { afterAll, describe, expect, it } from 'vitest'
import { app } from '../src/app.js'
import { pool } from '../src/db.js'
import { signToken } from '../src/middleware/auth.js'

afterAll(() => pool.end())

const adminToken = () => signToken(1)
const salesToken = () => signToken(2)
const warehouseToken = () => signToken(3)
const customerToken = () => signToken(6)

const auth = (req, token = salesToken()) => req.set('Authorization', `Bearer ${token}`)

describe('後台分類/品牌/規格欄位權限控管（WMBS-N-503）', () => {
  it('未登入回 401', async () => {
    expect((await request(app).get('/api/admin/catalog/categories')).status).toBe(401)
    expect((await request(app).get('/api/admin/catalog/brands')).status).toBe(401)
    expect((await request(app).get('/api/admin/catalog/spec-fields')).status).toBe(401)
  })

  it.each([
    ['會員', customerToken],
    ['倉管人員', warehouseToken],
  ])('%s存取回 403', async (_, tokenFn) => {
    expect((await auth(request(app).get('/api/admin/catalog/categories'), tokenFn())).status).toBe(403)
    expect((await auth(request(app).get('/api/admin/catalog/brands'), tokenFn())).status).toBe(403)
    expect((await auth(request(app).get('/api/admin/catalog/spec-fields'), tokenFn())).status).toBe(403)
  })

  it.each([
    ['銷售人員', salesToken],
    ['系統管理員', adminToken],
  ])('%s可存取列表', async (_, tokenFn) => {
    const res = await auth(request(app).get('/api/admin/catalog/categories'), tokenFn())
    expect(res.status).toBe(200)
    expect(res.body.categories.length).toBeGreaterThanOrEqual(17)
  })
})

describe('分類 CRUD 與防循環/刪除保護（PCS-F-003）', () => {
  it('GET 回傳所有分類並含 product_count、child_count、spec_field_count', async () => {
    const res = await auth(request(app).get('/api/admin/catalog/categories'))
    expect(res.status).toBe(200)
    const components = res.body.categories.find((c) => c.code === 'components')
    expect(components).toMatchObject({
      code: 'components',
      name: '電腦零組件',
      parent_code: null,
      product_count: 0,
      spec_field_count: 0,
    })
    expect(components.child_count).toBeGreaterThanOrEqual(9)

    const cpu = res.body.categories.find((c) => c.code === 'cpu')
    expect(cpu).toMatchObject({
      code: 'cpu',
      parent_code: 'components',
      product_count: 4,
      child_count: 0,
      spec_field_count: 5,
    })
  })

  it('新增、修改、防循環與刪除保護完整流程', async () => {
    const rootCode = 'test_cat_root'
    const childCode = 'test_cat_child'
    const grandCode = 'test_cat_grand'

    try {
      // 建立頂層分類
      const r1 = await auth(
        request(app)
          .post('/api/admin/catalog/categories')
          .send({ code: rootCode, name: '測試分類根', parent_code: null, sort_order: 99 }),
      )
      expect(r1.status).toBe(201)
      expect(r1.body).toMatchObject({
        code: rootCode,
        name: '測試分類根',
        parent_code: null,
        sort_order: 99,
        product_count: 0,
        child_count: 0,
        spec_field_count: 0,
      })

      // 重複代碼回 409
      const dup = await auth(
        request(app).post('/api/admin/catalog/categories').send({ code: rootCode, name: '重複' }),
      )
      expect(dup.status).toBe(409)

      // 不合法 code 或不存在的 parent_code 回 400
      expect(
        (await auth(request(app).post('/api/admin/catalog/categories').send({ code: 'a'.repeat(51), name: '太長' })))
          .status,
      ).toBe(400)
      expect(
        (
          await auth(
            request(app)
              .post('/api/admin/catalog/categories')
              .send({ code: 'bad_parent', name: '無父', parent_code: 'not_exist' }),
          )
        ).status,
      ).toBe(400)

      // 建立子分類與孫分類
      expect(
        (
          await auth(
            request(app)
              .post('/api/admin/catalog/categories')
              .send({ code: childCode, name: '測試子分類', parent_code: rootCode, sort_order: 1 }),
          )
        ).status,
      ).toBe(201)
      expect(
        (
          await auth(
            request(app)
              .post('/api/admin/catalog/categories')
              .send({ code: grandCode, name: '測試孫分類', parent_code: childCode, sort_order: 1 }),
          )
        ).status,
      ).toBe(201)

      // 禁止將 parent_code 設為自己或子孫（防循環）
      const selfParent = await auth(
        request(app).patch(`/api/admin/catalog/categories/${rootCode}`).send({ parent_code: rootCode }),
      )
      expect(selfParent.status).toBe(400)

      const childParent = await auth(
        request(app).patch(`/api/admin/catalog/categories/${rootCode}`).send({ parent_code: childCode }),
      )
      expect(childParent.status).toBe(400)

      const grandParent = await auth(
        request(app).patch(`/api/admin/catalog/categories/${rootCode}`).send({ parent_code: grandCode }),
      )
      expect(grandParent.status).toBe(400)

      // 正常修改名稱與排序
      const patched = await auth(
        request(app).patch(`/api/admin/catalog/categories/${grandCode}`).send({ name: '改名孫分類', sort_order: 5 }),
      )
      expect(patched.status).toBe(200)
      expect(patched.body).toMatchObject({ code: grandCode, name: '改名孫分類', sort_order: 5 })

      // 有子分類不可刪除（409）
      expect((await auth(request(app).delete(`/api/admin/catalog/categories/${rootCode}`))).status).toBe(409)
      // 有商品使用不可刪除（409）
      expect((await auth(request(app).delete('/api/admin/catalog/categories/cpu'))).status).toBe(409)

      // 由底層往上刪除成功
      expect((await auth(request(app).delete(`/api/admin/catalog/categories/${grandCode}`))).status).toBe(200)
      expect((await auth(request(app).delete(`/api/admin/catalog/categories/${childCode}`))).status).toBe(200)
      expect((await auth(request(app).delete(`/api/admin/catalog/categories/${rootCode}`))).status).toBe(200)
    } finally {
      await pool.query('DELETE FROM category WHERE code = ANY ($1)', [[grandCode, childCode, rootCode]])
    }
  })
})

describe('品牌 CRUD 與更名連動/刪除保護（PCS-F-003）', () => {
  it('GET 回傳所有品牌含商品數', async () => {
    const res = await auth(request(app).get('/api/admin/catalog/brands'))
    expect(res.status).toBe(200)
    const asus = res.body.brands.find((b) => b.name === 'ASUS')
    expect(asus).toBeTruthy()
    expect(asus.product_count).toBeGreaterThan(0)
  })

  it('新增、更名（連動更新商品）、重複與刪除保護', async () => {
    const brandA = 'TestBrandAlpha'
    const brandB = 'TestBrandBeta'
    let productId = null

    try {
      // 新增
      const created = await auth(request(app).post('/api/admin/catalog/brands').send({ name: brandA }))
      expect(created.status).toBe(201)
      expect(created.body).toEqual({ name: brandA, product_count: 0 })

      // 重複回 409
      expect((await auth(request(app).post('/api/admin/catalog/brands').send({ name: brandA }))).status).toBe(409)

      // 掛載一個測試商品到此品牌
      const prodRes = await auth(
        request(app).post('/api/admin/products').send({
          name: '品牌連動測試商品',
          brand: brandA,
          category: 'cpu',
          price: 1000,
        }),
      )
      expect(prodRes.status).toBe(201)
      productId = prodRes.body.productid

      // 有商品使用時禁止刪除（409）
      expect((await auth(request(app).delete(`/api/admin/catalog/brands/${encodeURIComponent(brandA)}`))).status).toBe(
        409,
      )

      // 更名品牌 → ON UPDATE CASCADE 自動更新商品品牌
      const renamed = await auth(
        request(app)
          .patch(`/api/admin/catalog/brands/${encodeURIComponent(brandA)}`)
          .send({ new_name: brandB }),
      )
      expect(renamed.status).toBe(200)
      expect(renamed.body).toEqual({ name: brandB, product_count: 1 })

      const checkProd = await auth(request(app).get(`/api/admin/products/${productId}`))
      expect(checkProd.body.brand).toBe(brandB)

      // 更名為已存在品牌回 409
      const dupRename = await auth(
        request(app)
          .patch(`/api/admin/catalog/brands/${encodeURIComponent(brandB)}`)
          .send({ new_name: 'ASUS' }),
      )
      expect(dupRename.status).toBe(409)

      // 刪除測試商品後即可刪除品牌
      await auth(request(app).delete(`/api/admin/products/${productId}`))
      productId = null
      const delBrand = await auth(request(app).delete(`/api/admin/catalog/brands/${encodeURIComponent(brandB)}`))
      expect(delBrand.status).toBe(200)
    } finally {
      if (productId) await pool.query('DELETE FROM product WHERE productid = $1', [productId])
      await pool.query('DELETE FROM brand WHERE name = ANY ($1)', [[brandA, brandB]])
    }
  })
})

describe('規格欄位 CRUD 與刪除保護（PCS-F-006）', () => {
  it('GET 支援 ?category= 篩選並回傳 category_name 與 value_count', async () => {
    const res = await auth(request(app).get('/api/admin/catalog/spec-fields').query({ category: 'cpu' }))
    expect(res.status).toBe(200)
    expect(res.body.spec_fields).toHaveLength(5)
    expect(res.body.spec_fields[0]).toMatchObject({
      field_id: 1,
      category: 'cpu',
      category_name: 'CPU 處理器',
      name: '腳位',
      unit: null,
      value_count: 4,
    })
  })

  it('新增、重複檢查、修改與刪除保護（含 force=true）', async () => {
    let fieldId = null
    try {
      const created = await auth(
        request(app)
          .post('/api/admin/catalog/spec-fields')
          .send({ category: 'cpu', name: '快取容量', unit: 'MB' }),
      )
      expect(created.status).toBe(201)
      expect(created.body).toMatchObject({
        category: 'cpu',
        category_name: 'CPU 處理器',
        name: '快取容量',
        unit: 'MB',
        value_count: 0,
      })
      fieldId = created.body.field_id

      // 同分類同名重複回 409
      const dup = await auth(
        request(app)
          .post('/api/admin/catalog/spec-fields')
          .send({ category: 'cpu', name: '快取容量', unit: 'KB' }),
      )
      expect(dup.status).toBe(409)

      // 修改名稱與單位
      const patched = await auth(
        request(app)
          .patch(`/api/admin/catalog/spec-fields/${fieldId}`)
          .send({ name: 'L3 快取', unit: 'MB' }),
      )
      expect(patched.status).toBe(200)
      expect(patched.body).toMatchObject({ field_id: fieldId, name: 'L3 快取', unit: 'MB' })

      // 替商品 1 填入規格值後，未帶 force=true 刪除回 409
      await pool.query('INSERT INTO product_spec (productid, field_id, value) VALUES (1, $1, $2)', [fieldId, '96'])
      const blocked = await auth(request(app).delete(`/api/admin/catalog/spec-fields/${fieldId}`))
      expect(blocked.status).toBe(409)

      // 帶 ?force=true 強制刪除成功並一併清除 product_spec
      const forced = await auth(
        request(app).delete(`/api/admin/catalog/spec-fields/${fieldId}`).query({ force: 'true' }),
      )
      expect(forced.status).toBe(200)
      const leftover = await pool.query('SELECT 1 FROM product_spec WHERE field_id = $1', [fieldId])
      expect(leftover.rows).toHaveLength(0)
      fieldId = null
    } finally {
      if (fieldId) await pool.query('DELETE FROM spec_field WHERE field_id = $1', [fieldId])
    }
  })
})
