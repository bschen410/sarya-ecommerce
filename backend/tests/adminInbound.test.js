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

const createdWarehouseIds = []
const createdLogIds = []
const createdSerials = []

afterAll(async () => {
  if (createdSerials.length) {
    await pool.query('DELETE FROM serial_number WHERE sn = ANY($1::text[])', [createdSerials])
  }
  if (createdLogIds.length) {
    await pool.query('DELETE FROM wh_log WHERE log_id = ANY($1::int[])', [createdLogIds])
  }
  if (createdWarehouseIds.length) {
    await pool.query('DELETE FROM wh_log WHERE storeid = ANY($1::int[])', [createdWarehouseIds])
    await pool.query('DELETE FROM inventory WHERE storeid = ANY($1::int[])', [createdWarehouseIds])
    await pool.query('DELETE FROM warehouse WHERE storeid = ANY($1::int[])', [createdWarehouseIds])
  }
  await pool.end()
})

describe('進貨入庫與序號查詢權限控管（WMS-F-004、WMS-F-007、WMS-F-009、WMBS-N-503）', () => {
  it('未登入回 401；會員與銷售人員回 403', async () => {
    expect((await request(app).get('/api/admin/inbound')).status).toBe(401)
    expect((await request(app).get('/api/admin/inbound/meta')).status).toBe(401)
    expect((await request(app).post('/api/admin/inbound').send({})).status).toBe(401)
    expect((await request(app).get('/api/admin/inbound/serials/SN005-1-0001')).status).toBe(401)

    expect((await auth(request(app).get('/api/admin/inbound'), customerToken())).status).toBe(403)
    expect((await auth(request(app).get('/api/admin/inbound'), salesToken())).status).toBe(403)
    expect((await auth(request(app).post('/api/admin/inbound').send({}), salesToken())).status).toBe(403)
    expect(
      (await auth(request(app).get('/api/admin/inbound/serials/SN005-1-0001'), salesToken())).status,
    ).toBe(403)
  })

  it('倉管人員僅能查詢與操作所屬倉庫，跨倉回 403', async () => {
    const metaRes = await auth(request(app).get('/api/admin/inbound/meta'), whTpeToken())
    expect(metaRes.status).toBe(200)
    expect(metaRes.body.scope).toEqual({ is_admin: false, storeid: 1 })
    expect(metaRes.body.warehouses).toHaveLength(1)
    expect(metaRes.body.warehouses[0].storeid).toBe(1)
    expect(metaRes.body.products.length).toBeGreaterThan(0)

    const crossGet = await auth(
      request(app).get('/api/admin/inbound').query({ storeid: 2 }),
      whTpeToken(),
    )
    expect(crossGet.status).toBe(403)

    const crossPost = await auth(
      request(app).post('/api/admin/inbound').send({
        storeid: 2,
        productid: 1,
        quantity: 2,
      }),
      whTpeToken(),
    )
    expect(crossPost.status).toBe(403)
  })
})

describe('進貨入庫與自動建立 inventory、wh_log（WMS-F-009、BR-013）', () => {
  it('管理員可跨倉進貨，倉庫尚無該商品 inventory 列時會自動建立並寫入 wh_log', async () => {
    // 建立一個全新的啟用倉庫（無任何 inventory 列）
    const whRes = await pool.query(
      `INSERT INTO warehouse (name, status) VALUES ('進貨測試新倉', 'active') RETURNING storeid`,
    )
    const newStoreid = Number(whRes.rows[0].storeid)
    createdWarehouseIds.push(newStoreid)

    const beforeInv = await pool.query(
      'SELECT * FROM inventory WHERE productid = 1 AND storeid = $1',
      [newStoreid],
    )
    expect(beforeInv.rows).toHaveLength(0)

    const res = await auth(
      request(app).post('/api/admin/inbound').send({
        storeid: newStoreid,
        productid: 1,
        quantity: 5,
        source_id: 9001,
      }),
      adminToken(),
    )
    expect(res.status).toBe(201)
    expect(res.body.inventory).toEqual({
      productid: 1,
      storeid: newStoreid,
      on_hand_qty: 5,
      reserved_qty: 0,
      available_qty: 5,
    })
    expect(res.body.log).toMatchObject({
      storeid: newStoreid,
      productid: 1,
      type: 'inbound',
      source_type: 'purchase',
      quantity: 5,
      qty_after: 5,
      source_id: 9001,
    })
    expect(res.body.serial_numbers).toEqual([])
    createdLogIds.push(res.body.log.log_id)

    // 確認資料庫中的 inventory 與 wh_log
    const invRow = await pool.query(
      'SELECT on_hand_qty, reserved_qty FROM inventory WHERE productid = 1 AND storeid = $1',
      [newStoreid],
    )
    expect(invRow.rows[0]).toEqual({ on_hand_qty: 5, reserved_qty: 0 })

    // 再次進貨累加數量
    const res2 = await auth(
      request(app).post('/api/admin/inbound').send({
        storeid: newStoreid,
        productid: 1,
        quantity: 3,
      }),
      adminToken(),
    )
    expect(res2.status).toBe(201)
    expect(res2.body.inventory.on_hand_qty).toBe(8)
    expect(res2.body.log.qty_after).toBe(8)
    createdLogIds.push(res2.body.log.log_id)
  })

  it('已停用倉庫進貨回 409；不需序號商品帶入序號回 400；格式錯誤回 400', async () => {
    const whRes = await pool.query(
      `INSERT INTO warehouse (name, status) VALUES ('已停用進貨倉', 'disabled') RETURNING storeid`,
    )
    const disabledStoreid = Number(whRes.rows[0].storeid)
    createdWarehouseIds.push(disabledStoreid)

    const disabledRes = await auth(
      request(app).post('/api/admin/inbound').send({
        storeid: disabledStoreid,
        productid: 1,
        quantity: 1,
      }),
      adminToken(),
    )
    expect(disabledRes.status).toBe(409)

    const extraSnRes = await auth(
      request(app).post('/api/admin/inbound').send({
        storeid: 1,
        productid: 1,
        quantity: 1,
        serial_numbers: ['UNNEEDED-SN-1'],
      }),
      adminToken(),
    )
    expect(extraSnRes.status).toBe(400)

    const badQty = await auth(
      request(app).post('/api/admin/inbound').send({
        storeid: 1,
        productid: 1,
        quantity: 0,
      }),
      adminToken(),
    )
    expect(badQty.status).toBe(400)
  })
})

describe('需序號商品入庫驗證與序號進銷紀錄查詢（WMS-F-004、WMS-F-007、BR-001）', () => {
  it('sn_required 商品缺序號、筆數不符、清單重複回 400；全域重複序號回 409 且不異動庫存', async () => {
    const beforeRes = await pool.query(
      'SELECT on_hand_qty FROM inventory WHERE productid = 5 AND storeid = 1',
    )
    const beforeQty = Number(beforeRes.rows[0].on_hand_qty)

    // 缺少 serial_numbers
    expect(
      (
        await auth(
          request(app).post('/api/admin/inbound').send({
            storeid: 1,
            productid: 5,
            quantity: 2,
          }),
          whTpeToken(),
        )
      ).status,
    ).toBe(400)

    // 筆數不符
    expect(
      (
        await auth(
          request(app).post('/api/admin/inbound').send({
            storeid: 1,
            productid: 5,
            quantity: 2,
            serial_numbers: ['NEW-SN-ONLY-1'],
          }),
          whTpeToken(),
        )
      ).status,
    ).toBe(400)

    // 清單內重複
    expect(
      (
        await auth(
          request(app).post('/api/admin/inbound').send({
            storeid: 1,
            productid: 5,
            quantity: 2,
            serial_numbers: ['DUP-REQ-SN', 'DUP-REQ-SN'],
          }),
          whTpeToken(),
        )
      ).status,
    ).toBe(400)

    // BR-001：與資料庫既有序號（SN005-1-0001）重複 -> 409
    const dupGlobal = await auth(
      request(app).post('/api/admin/inbound').send({
        storeid: 1,
        productid: 5,
        quantity: 2,
        serial_numbers: ['UNIQUE-TEST-ROLLBACK', 'SN005-1-0001'],
      }),
      whTpeToken(),
    )
    expect(dupGlobal.status).toBe(409)
    expect(dupGlobal.body.message).toContain('SN005-1-0001')

    // 確認整個交易已 rollback，庫存未變動，UNIQUE-TEST-ROLLBACK 未寫入
    const afterRes = await pool.query(
      'SELECT on_hand_qty FROM inventory WHERE productid = 5 AND storeid = 1',
    )
    expect(Number(afterRes.rows[0].on_hand_qty)).toBe(beforeQty)
    const rollbackSn = await pool.query(
      'SELECT sn FROM serial_number WHERE sn = $1',
      ['UNIQUE-TEST-ROLLBACK'],
    )
    expect(rollbackSn.rows).toHaveLength(0)
  })

  it('正確登錄序號入庫，並可查詢在庫與已售出序號進銷紀錄；倉管跨倉查序號回 403', async () => {
    const sn1 = 'TEST-INB-005-A1'
    const sn2 = 'TEST-INB-005-A2'
    createdSerials.push(sn1, sn2)

    const beforeRes = await pool.query(
      'SELECT on_hand_qty FROM inventory WHERE productid = 5 AND storeid = 1',
    )
    const beforeQty = Number(beforeRes.rows[0].on_hand_qty)

    const inbRes = await auth(
      request(app).post('/api/admin/inbound').send({
        storeid: 1,
        productid: 5,
        quantity: 2,
        source_id: 777,
        serial_numbers: [sn1, sn2],
      }),
      whTpeToken(),
    )
    expect(inbRes.status).toBe(201)
    expect(inbRes.body.inventory.on_hand_qty).toBe(beforeQty + 2)
    expect(inbRes.body.serial_numbers).toEqual([sn1, sn2])
    createdLogIds.push(inbRes.body.log.log_id)

    // 確認 serial_number 欄位符合 BR-017
    const snRows = await pool.query(
      'SELECT sn, productid, storeid, orderid, line_no, status FROM serial_number WHERE sn = ANY($1::text[]) ORDER BY sn',
      [[sn1, sn2]],
    )
    expect(snRows.rows).toEqual([
      { sn: sn1, productid: 5, storeid: 1, orderid: null, line_no: null, status: 'in_stock' },
      { sn: sn2, productid: 5, storeid: 1, orderid: null, line_no: null, status: 'in_stock' },
    ])

    // 查詢剛入庫的在庫序號
    const lookupInStock = await auth(
      request(app).get(`/api/admin/inbound/serials/${sn1}`),
      whTpeToken(),
    )
    expect(lookupInStock.status).toBe(200)
    expect(lookupInStock.body.serial).toMatchObject({
      sn: sn1,
      productid: 5,
      status: 'in_stock',
      storeid: 1,
      warehouse_name: '台北物流中心',
      orderid: null,
      line_no: null,
    })
    expect(lookupInStock.body.order).toBeNull()
    expect(
      lookupInStock.body.logs.some((l) => l.log_id === inbRes.body.log.log_id && l.quantity === 2),
    ).toBe(true)

    // 台中倉管查台北倉的在庫序號 -> 403
    const crossSn = await auth(
      request(app).get(`/api/admin/inbound/serials/${sn1}`),
      whTxgToken(),
    )
    expect(crossSn.status).toBe(403)

    // 管理員可查任何倉庫的序號，也能查已售出序號（seed: SN005-1-0001 -> orderid 1）
    const soldSn = await auth(
      request(app).get('/api/admin/inbound/serials/SN005-1-0001'),
      adminToken(),
    )
    expect(soldSn.status).toBe(200)
    expect(soldSn.body.serial).toMatchObject({
      sn: 'SN005-1-0001',
      productid: 5,
      status: 'sold',
      storeid: null,
      orderid: 1,
      line_no: 2,
    })
    expect(soldSn.body.order).toMatchObject({
      orderid: 1,
      line_no: 2,
    })
    expect(Array.isArray(soldSn.body.logs)).toBe(true)

    // 不存在的序號 -> 404
    expect(
      (await auth(request(app).get('/api/admin/inbound/serials/NOT-EXISTS-999'), adminToken())).status,
    ).toBe(404)

    // 還原商品 5 台北倉的 on_hand_qty，避免影響其他測試
    await pool.query(
      'UPDATE inventory SET on_hand_qty = $1 WHERE productid = 5 AND storeid = 1',
      [beforeQty],
    )
  })
})
