import request from 'supertest'
import { afterAll, describe, expect, it } from 'vitest'
import { app } from '../src/app.js'
import { pool } from '../src/db.js'
import { signToken } from '../src/middleware/auth.js'

const adminToken = () => signToken(1)
const salesToken = () => signToken(2)
const whTpeToken = () => signToken(3) // 台北物流中心 (storeid = 1)
const whTxgToken = () => signToken(4) // 台中物流中心 (storeid = 2)
const customerToken = () => signToken(6)

const auth = (req, token) => req.set('Authorization', `Bearer ${token}`)

const createdBinIds = []
let originalProduct1Store1BinId = null

afterAll(async () => {
  if (originalProduct1Store1BinId !== null) {
    await pool.query(
      'UPDATE inventory SET bin_id = $1 WHERE storeid = 1 AND productid = 1',
      [originalProduct1Store1BinId],
    )
  }
  if (createdBinIds.length) {
    await pool.query('UPDATE inventory SET bin_id = NULL WHERE bin_id = ANY($1::int[])', [
      createdBinIds,
    ])
    await pool.query('DELETE FROM storage_bin WHERE bin_id = ANY($1::int[])', [createdBinIds])
  }
  await pool.end()
})

describe('儲位維護權限控管（WMS-F-002、WMBS-N-503）', () => {
  it('未登入回 401', async () => {
    const res = await request(app).get('/api/admin/storage-bins')
    expect(res.status).toBe(401)
  })

  it.each([
    ['會員', customerToken],
    ['銷售人員', salesToken],
  ])('%s存取儲位維護 API 回 403', async (_, tokenFn) => {
    const res = await auth(request(app).get('/api/admin/storage-bins'), tokenFn())
    expect(res.status).toBe(403)
  })

  it('倉管人員僅能查詢所屬倉庫儲位，跨倉查詢回 403', async () => {
    const own = await auth(request(app).get('/api/admin/storage-bins'), whTpeToken())
    expect(own.status).toBe(200)
    expect(own.body.scope).toEqual({ is_admin: false, storeid: 1 })
    expect(own.body.warehouses.map((w) => w.storeid)).toEqual([1])
    expect(own.body.bins.length).toBeGreaterThan(0)
    expect(own.body.bins.every((b) => b.storeid === 1)).toBe(true)

    const cross = await auth(
      request(app).get('/api/admin/storage-bins').query({ storeid: 2 }),
      whTpeToken(),
    )
    expect(cross.status).toBe(403)
  })

  it('系統管理員可查詢全倉並以倉庫與關鍵字篩選', async () => {
    const allRes = await auth(request(app).get('/api/admin/storage-bins'), adminToken())
    expect(allRes.status).toBe(200)
    expect(allRes.body.scope).toEqual({ is_admin: true, storeid: null })
    expect(allRes.body.warehouses.length).toBeGreaterThanOrEqual(3)

    const filtered = await auth(
      request(app).get('/api/admin/storage-bins').query({ storeid: 2, keyword: 'A-1-1' }),
      adminToken(),
    )
    expect(filtered.status).toBe(200)
    expect(filtered.body.bins.length).toBe(1)
    expect(filtered.body.bins[0]).toMatchObject({
      storeid: 2,
      zone: 'A',
      row_no: '1',
      level: '1',
      code: 'A-1-1',
    })
  })
})

describe('儲位 CRUD、重複檢查與跨倉阻擋（WMS-F-002）', () => {
  it('倉管新增儲位預設所屬倉、驗證格式與重複 409、跨倉操作 403', async () => {
    // 格式驗證
    expect(
      (
        await auth(
          request(app).post('/api/admin/storage-bins').send({ zone: ' ', row_no: '1', level: '1' }),
          whTpeToken(),
        )
      ).status,
    ).toBe(400)
    expect(
      (
        await auth(
          request(app)
            .post('/api/admin/storage-bins')
            .send({ zone: '12345678901', row_no: '1', level: '1' }),
          whTpeToken(),
        )
      ).status,
    ).toBe(400)
    // 管理員未傳 storeid 回 400
    expect(
      (
        await auth(
          request(app).post('/api/admin/storage-bins').send({ zone: 'Z', row_no: '9', level: '1' }),
          adminToken(),
        )
      ).status,
    ).toBe(400)
    // 倉管跨倉新增回 403
    expect(
      (
        await auth(
          request(app)
            .post('/api/admin/storage-bins')
            .send({ storeid: 2, zone: 'Z', row_no: '9', level: '1' }),
          whTpeToken(),
        )
      ).status,
    ).toBe(403)

    // 倉管不傳 storeid，自動歸屬台北倉 (storeid=1)
    const created = await auth(
      request(app)
        .post('/api/admin/storage-bins')
        .send({ zone: ' Z1 ', row_no: ' 09 ', level: ' 01 ' }),
      whTpeToken(),
    )
    expect(created.status).toBe(201)
    expect(created.body).toMatchObject({
      storeid: 1,
      zone: 'Z1',
      row_no: '09',
      level: '01',
      code: 'Z1-09-01',
      assigned_count: 0,
    })
    const binId = created.body.bin_id
    createdBinIds.push(binId)

    // 同倉重複回 409
    const dup = await auth(
      request(app)
        .post('/api/admin/storage-bins')
        .send({ storeid: 1, zone: 'Z1', row_no: '09', level: '01' }),
      whTpeToken(),
    )
    expect(dup.status).toBe(409)

    // 台中倉管修改／刪除台北倉儲位回 403
    expect(
      (
        await auth(
          request(app).patch(`/api/admin/storage-bins/${binId}`).send({ level: '02' }),
          whTxgToken(),
        )
      ).status,
    ).toBe(403)
    expect(
      (await auth(request(app).delete(`/api/admin/storage-bins/${binId}`), whTxgToken())).status,
    ).toBe(403)

    // 台北倉管修改儲位
    const updated = await auth(
      request(app)
        .patch(`/api/admin/storage-bins/${binId}`)
        .send({ zone: 'Z2', row_no: '10', level: '02' }),
      whTpeToken(),
    )
    expect(updated.status).toBe(200)
    expect(updated.body).toMatchObject({
      bin_id: binId,
      zone: 'Z2',
      row_no: '10',
      level: '02',
      code: 'Z2-10-02',
    })

    // 修改為同倉既有編碼（A-1-1）回 409
    const dupUpdate = await auth(
      request(app)
        .patch(`/api/admin/storage-bins/${binId}`)
        .send({ zone: 'A', row_no: '1', level: '1' }),
      whTpeToken(),
    )
    expect(dupUpdate.status).toBe(409)

    // 刪除未綁定的儲位成功
    const delRes = await auth(
      request(app).delete(`/api/admin/storage-bins/${binId}`),
      whTpeToken(),
    )
    expect(delRes.status).toBe(200)
    expect(delRes.body).toMatchObject({ action: 'deleted', bin_id: binId })
  })
})

describe('商品庫存綁定儲位與已綁定儲位刪除保護（WMS-F-002）', () => {
  it('綁定、跨倉拒絕、刪除保護 409 與解除綁定後可刪除', async () => {
    const origRes = await pool.query(
      'SELECT bin_id FROM inventory WHERE storeid = 1 AND productid = 1',
    )
    originalProduct1Store1BinId = origRes.rows[0].bin_id

    // 建立兩個測試儲位：一個在台北倉 (1)，一個在台中倉 (2)
    const tpeBinRes = await auth(
      request(app)
        .post('/api/admin/storage-bins')
        .send({ storeid: 1, zone: 'T1', row_no: '1', level: '1' }),
      adminToken(),
    )
    expect(tpeBinRes.status).toBe(201)
    const tpeBinId = tpeBinRes.body.bin_id
    createdBinIds.push(tpeBinId)

    const txgBinRes = await auth(
      request(app)
        .post('/api/admin/storage-bins')
        .send({ storeid: 2, zone: 'T2', row_no: '1', level: '1' }),
      adminToken(),
    )
    expect(txgBinRes.status).toBe(201)
    const txgBinId = txgBinRes.body.bin_id
    createdBinIds.push(txgBinId)

    // 倉管跨倉綁定回 403
    expect(
      (
        await auth(
          request(app)
            .patch('/api/admin/storage-bins/inventory-bin')
            .send({ storeid: 2, productid: 1, bin_id: txgBinId }),
          whTpeToken(),
        )
      ).status,
    ).toBe(403)

    // 管理員嘗試將台北倉庫存綁到台中倉儲位回 409
    expect(
      (
        await auth(
          request(app)
            .patch('/api/admin/storage-bins/inventory-bin')
            .send({ storeid: 1, productid: 1, bin_id: txgBinId }),
          adminToken(),
        )
      ).status,
    ).toBe(409)

    // 不存在的庫存紀錄回 404
    expect(
      (
        await auth(
          request(app)
            .patch('/api/admin/storage-bins/inventory-bin')
            .send({ storeid: 1, productid: 999999, bin_id: tpeBinId }),
          adminToken(),
        )
      ).status,
    ).toBe(404)

    // 不存在的儲位回 404
    expect(
      (
        await auth(
          request(app)
            .patch('/api/admin/storage-bins/inventory-bin')
            .send({ storeid: 1, productid: 1, bin_id: 999999 }),
          adminToken(),
        )
      ).status,
    ).toBe(404)

    // 正常綁定台北倉商品 1 至 tpeBinId
    const bindRes = await auth(
      request(app)
        .patch('/api/admin/storage-bins/inventory-bin')
        .send({ storeid: 1, productid: 1, bin_id: tpeBinId }),
      whTpeToken(),
    )
    expect(bindRes.status).toBe(200)
    expect(bindRes.body).toEqual({
      productid: 1,
      storeid: 1,
      bin_id: tpeBinId,
      bin_code: 'T1-1-1',
    })

    // 庫存列表 API 正確回傳新的 bin_id 與 bin_code
    const invRes = await auth(
      request(app).get('/api/admin/inventory').query({ storeid: 1, keyword: '9800X3D' }),
      whTpeToken(),
    )
    expect(invRes.status).toBe(200)
    const row = invRes.body.items.find((i) => i.productid === 1 && i.storeid === 1)
    expect(row.bin_id).toBe(tpeBinId)
    expect(row.bin_code).toBe('T1-1-1')

    // 已綁定庫存的儲位不可刪除（回 409）
    const blockedDel = await auth(
      request(app).delete(`/api/admin/storage-bins/${tpeBinId}`),
      whTpeToken(),
    )
    expect(blockedDel.status).toBe(409)

    // 解除綁定（bin_id: null）
    const unbindRes = await auth(
      request(app)
        .patch('/api/admin/storage-bins/inventory-bin')
        .send({ storeid: 1, productid: 1, bin_id: null }),
      whTpeToken(),
    )
    expect(unbindRes.status).toBe(200)
    expect(unbindRes.body).toEqual({
      productid: 1,
      storeid: 1,
      bin_id: null,
      bin_code: null,
    })

    // 解除綁定後即可順利刪除
    const delAfterUnbind = await auth(
      request(app).delete(`/api/admin/storage-bins/${tpeBinId}`),
      whTpeToken(),
    )
    expect(delAfterUnbind.status).toBe(200)
  })
})
