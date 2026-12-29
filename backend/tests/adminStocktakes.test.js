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

const createdStocktakeIds = []
const inventoryBackups = []
const insertedInventoryKeys = []

async function backupInventory(storeid, productid) {
  const res = await pool.query(
    'SELECT on_hand_qty, reserved_qty FROM inventory WHERE storeid = $1 AND productid = $2',
    [storeid, productid],
  )
  if (res.rows.length) {
    inventoryBackups.push({
      storeid,
      productid,
      on_hand_qty: Number(res.rows[0].on_hand_qty),
      reserved_qty: Number(res.rows[0].reserved_qty),
    })
  } else {
    insertedInventoryKeys.push({ storeid, productid })
  }
}

afterAll(async () => {
  if (createdStocktakeIds.length) {
    await pool.query(
      "DELETE FROM wh_log WHERE source_type = 'stocktake' AND source_id = ANY($1::int[])",
      [createdStocktakeIds],
    )
    await pool.query('DELETE FROM stocktake WHERE stocktake_id = ANY($1::int[])', [createdStocktakeIds])
  }
  for (const key of insertedInventoryKeys) {
    await pool.query('DELETE FROM inventory WHERE storeid = $1 AND productid = $2', [
      key.storeid,
      key.productid,
    ])
  }
  for (const b of inventoryBackups) {
    await pool.query(
      'UPDATE inventory SET on_hand_qty = $1, reserved_qty = $2 WHERE storeid = $3 AND productid = $4',
      [b.on_hand_qty, b.reserved_qty, b.storeid, b.productid],
    )
  }
  await pool.end()
})

describe('盤點作業權限控管（WMS-F-006、WMBS-F-017、WMBS-N-503）', () => {
  it('未登入回 401；會員與銷售人員回 403', async () => {
    expect((await request(app).get('/api/admin/stocktakes')).status).toBe(401)
    expect((await auth(request(app).get('/api/admin/stocktakes'), customerToken())).status).toBe(403)
    expect((await auth(request(app).get('/api/admin/stocktakes'), salesToken())).status).toBe(403)
    expect(
      (await auth(request(app).post('/api/admin/stocktakes').send({ items: [] }), salesToken())).status,
    ).toBe(403)
  })

  it('倉管人員僅能查詢所屬倉庫，跨倉查詢與檢視明細回 403', async () => {
    // seed 中 #1 在台北倉 (storeid=1)，#2 在台中倉 (storeid=2)
    const tpeList = await auth(request(app).get('/api/admin/stocktakes'), whTpeToken())
    expect(tpeList.status).toBe(200)
    expect(tpeList.body.scope).toEqual({ is_admin: false, storeid: 1 })
    expect(tpeList.body.stocktakes.every((s) => s.storeid === 1)).toBe(true)

    const crossList = await auth(
      request(app).get('/api/admin/stocktakes').query({ storeid: 2 }),
      whTpeToken(),
    )
    expect(crossList.status).toBe(403)

    // 台北倉管查看台中倉盤點單 #2 -> 403
    const crossDetail = await auth(request(app).get('/api/admin/stocktakes/2'), whTpeToken())
    expect(crossDetail.status).toBe(403)

    // 台中倉管查看台中倉盤點單 #2 -> 200
    const ownDetail = await auth(request(app).get('/api/admin/stocktakes/2'), whTxgToken())
    expect(ownDetail.status).toBe(200)
    expect(ownDetail.body.stocktake_id).toBe(2)
    expect(ownDetail.body.items).toHaveLength(2)
  })

  it('倉管人員嘗試核准或駁回盤點單回 403', async () => {
    expect((await auth(request(app).post('/api/admin/stocktakes/2/approve'), whTxgToken())).status).toBe(403)
    expect((await auth(request(app).post('/api/admin/stocktakes/2/reject'), whTxgToken())).status).toBe(403)
  })

  it('管理員可查詢全倉盤點單並依狀態與倉庫篩選', async () => {
    const all = await auth(request(app).get('/api/admin/stocktakes'), adminToken())
    expect(all.status).toBe(200)
    expect(all.body.scope).toEqual({ is_admin: true, storeid: null })
    expect(all.body.stocktakes.length).toBeGreaterThanOrEqual(2)

    const pendingOnly = await auth(
      request(app).get('/api/admin/stocktakes').query({ status: 'pending' }),
      adminToken(),
    )
    expect(pendingOnly.status).toBe(200)
    expect(pendingOnly.body.stocktakes.every((s) => s.status === 'pending')).toBe(true)

    expect(
      (await auth(request(app).get('/api/admin/stocktakes').query({ status: 'unknown' }), adminToken())).status,
    ).toBe(400)
  })
})

describe('盤點單建立、核准、駁回與 BR-012/BR-013 交易一致性', () => {
  it('建立盤點單參數驗證與倉管跨倉建立回 403', async () => {
    // 倉管跨倉建立
    const crossCreate = await auth(
      request(app)
        .post('/api/admin/stocktakes')
        .send({ storeid: 2, items: [{ productid: 1, actual_qty: 1 }] }),
      whTpeToken(),
    )
    expect(crossCreate.status).toBe(403)

    // 管理員未選倉庫
    expect(
      (
        await auth(
          request(app)
            .post('/api/admin/stocktakes')
            .send({ items: [{ productid: 1, actual_qty: 1 }] }),
          adminToken(),
        )
      ).status,
    ).toBe(400)

    // 空明細
    expect(
      (await auth(request(app).post('/api/admin/stocktakes').send({ storeid: 1, items: [] }), adminToken()))
        .status,
    ).toBe(400)

    // 負數實盤數量
    expect(
      (
        await auth(
          request(app)
            .post('/api/admin/stocktakes')
            .send({ storeid: 1, items: [{ productid: 1, actual_qty: -1 }] }),
          adminToken(),
        )
      ).status,
    ).toBe(400)

    // 重複商品
    expect(
      (
        await auth(
          request(app)
            .post('/api/admin/stocktakes')
            .send({
              storeid: 1,
              items: [
                { productid: 1, actual_qty: 1 },
                { productid: 1, actual_qty: 2 },
              ],
            }),
          adminToken(),
        )
      ).status,
    ).toBe(400)

    // 不存在的盤點單
    expect((await auth(request(app).get('/api/admin/stocktakes/99999'), adminToken())).status).toBe(404)
  })

  it('倉管建立盤點單（含無 inventory 列商品帳面為 0），管理員核准後調整庫存且無差異不寫 wh_log', async () => {
    const storeid = 1
    // 找一個在 storeid=1 有庫存的商品與一個沒有 inventory 列的商品
    const invRes = await pool.query(
      'SELECT productid, on_hand_qty FROM inventory WHERE storeid = $1 ORDER BY productid LIMIT 2',
      [storeid],
    )
    const prodA = { id: Number(invRes.rows[0].productid), onHand: Number(invRes.rows[0].on_hand_qty) }
    const prodB = { id: Number(invRes.rows[1].productid), onHand: Number(invRes.rows[1].on_hand_qty) }

    const missingRes = await pool.query(
      `SELECT p.productid FROM product p
        WHERE NOT EXISTS (SELECT 1 FROM inventory i WHERE i.storeid = $1 AND i.productid = p.productid)
        ORDER BY p.productid LIMIT 1`,
      [storeid],
    )
    const missingProdId = missingRes.rows.length ? Number(missingRes.rows[0].productid) : null

    await backupInventory(storeid, prodA.id)
    if (missingProdId !== null) {
      await backupInventory(storeid, missingProdId)
    }

    const reqItems = [
      { productid: prodA.id, actual_qty: prodA.onHand + 3 }, // 盤盈 +3
      { productid: prodB.id, actual_qty: prodB.onHand }, // 無差異 0
    ]
    if (missingProdId !== null) {
      reqItems.push({ productid: missingProdId, actual_qty: 2 }) // 無 inventory 列 -> 帳面 0, 差異 +2
    }

    // 倉管建立盤點單（不帶 storeid，自動用所屬倉庫 storeid=1）
    const created = await auth(
      request(app).post('/api/admin/stocktakes').send({ items: reqItems }),
      whTpeToken(),
    )
    expect(created.status).toBe(201)
    expect(created.body.status).toBe('pending')
    expect(created.body.storeid).toBe(storeid)

    const itemA = created.body.items.find((i) => i.productid === prodA.id)
    expect(itemA).toMatchObject({ book_qty: prodA.onHand, actual_qty: prodA.onHand + 3, diff: 3 })
    const itemB = created.body.items.find((i) => i.productid === prodB.id)
    expect(itemB).toMatchObject({ book_qty: prodB.onHand, actual_qty: prodB.onHand, diff: 0 })
    if (missingProdId !== null) {
      const itemM = created.body.items.find((i) => i.productid === missingProdId)
      expect(itemM).toMatchObject({ book_qty: 0, actual_qty: 2, diff: 2 })
    }

    const stocktakeId = created.body.stocktake_id
    createdStocktakeIds.push(stocktakeId)

    // 管理員核准盤點單
    const approved = await auth(
      request(app).post(`/api/admin/stocktakes/${stocktakeId}/approve`),
      adminToken(),
    )
    expect(approved.status).toBe(200)
    expect(approved.body.status).toBe('approved')
    expect(approved.body.reviewed_by).toBe(1)
    expect(approved.body.reviewed_at).toBeTruthy()

    // 驗證庫存調整
    const afterA = await pool.query(
      'SELECT on_hand_qty FROM inventory WHERE storeid = $1 AND productid = $2',
      [storeid, prodA.id],
    )
    expect(Number(afterA.rows[0].on_hand_qty)).toBe(prodA.onHand + 3)

    // 驗證 wh_log：有差異寫 adjustment/stocktake，無差異不寫
    const logsRes = await pool.query(
      `SELECT productid, type, quantity, qty_after, source_type, source_id, employee_id
         FROM wh_log
        WHERE source_type = 'stocktake' AND source_id = $1
        ORDER BY productid ASC`,
      [stocktakeId],
    )
    const expectedLogCount = missingProdId !== null ? 2 : 1
    expect(logsRes.rows).toHaveLength(expectedLogCount)

    const logA = logsRes.rows.find((r) => Number(r.productid) === prodA.id)
    expect(logA).toMatchObject({
      type: 'adjustment',
      quantity: 3,
      qty_after: prodA.onHand + 3,
      source_type: 'stocktake',
      source_id: stocktakeId,
      employee_id: 1,
    })
    expect(logsRes.rows.some((r) => Number(r.productid) === prodB.id)).toBe(false)

    // 重複核准或駁回已核准單 -> 409
    expect(
      (await auth(request(app).post(`/api/admin/stocktakes/${stocktakeId}/approve`), adminToken())).status,
    ).toBe(409)
    expect(
      (await auth(request(app).post(`/api/admin/stocktakes/${stocktakeId}/reject`), adminToken())).status,
    ).toBe(409)
  })

  it('BR-012：核准時若調整後 on_hand_qty < reserved_qty 回 409 並整個交易 rollback', async () => {
    // 找一筆 reserved_qty > 0 的庫存列（或暫時設定）
    const storeid = 1
    const targetRes = await pool.query(
      `SELECT productid, on_hand_qty, reserved_qty
         FROM inventory
        WHERE storeid = $1 AND reserved_qty > 0
        ORDER BY productid LIMIT 1`,
      [storeid],
    )

    let targetProd
    let otherProd
    if (targetRes.rows.length) {
      targetProd = {
        id: Number(targetRes.rows[0].productid),
        onHand: Number(targetRes.rows[0].on_hand_qty),
        reserved: Number(targetRes.rows[0].reserved_qty),
      }
      const otherRes = await pool.query(
        'SELECT productid, on_hand_qty FROM inventory WHERE storeid = $1 AND productid <> $2 LIMIT 1',
        [storeid, targetProd.id],
      )
      otherProd = {
        id: Number(otherRes.rows[0].productid),
        onHand: Number(otherRes.rows[0].on_hand_qty),
      }
    } else {
      const twoRes = await pool.query(
        'SELECT productid, on_hand_qty FROM inventory WHERE storeid = $1 AND on_hand_qty >= 2 ORDER BY productid LIMIT 2',
        [storeid],
      )
      targetProd = {
        id: Number(twoRes.rows[0].productid),
        onHand: Number(twoRes.rows[0].on_hand_qty),
        reserved: 2,
      }
      otherProd = {
        id: Number(twoRes.rows[1].productid),
        onHand: Number(twoRes.rows[1].on_hand_qty),
      }
      await backupInventory(storeid, targetProd.id)
      await pool.query(
        'UPDATE inventory SET reserved_qty = 2 WHERE storeid = $1 AND productid = $2',
        [storeid, targetProd.id],
      )
    }

    // 建立包含一筆合法調整（otherProd +5）與一筆低於預扣數量（targetProd = reserved - 1）的盤點單
    const created = await auth(
      request(app)
        .post('/api/admin/stocktakes')
        .send({
          storeid,
          items: [
            { productid: otherProd.id, actual_qty: otherProd.onHand + 5 },
            { productid: targetProd.id, actual_qty: targetProd.reserved - 1 },
          ],
        }),
      adminToken(),
    )
    expect(created.status).toBe(201)
    const stocktakeId = created.body.stocktake_id
    createdStocktakeIds.push(stocktakeId)

    // 核准應回 409
    const approveRes = await auth(
      request(app).post(`/api/admin/stocktakes/${stocktakeId}/approve`),
      adminToken(),
    )
    expect(approveRes.status).toBe(409)
    expect(approveRes.body.message).toContain('預扣')

    // 驗證整個交易已 rollback：otherProd 未變動、無 wh_log、狀態仍為 pending
    const checkOther = await pool.query(
      'SELECT on_hand_qty FROM inventory WHERE storeid = $1 AND productid = $2',
      [storeid, otherProd.id],
    )
    expect(Number(checkOther.rows[0].on_hand_qty)).toBe(otherProd.onHand)

    const checkLogs = await pool.query(
      "SELECT 1 FROM wh_log WHERE source_type = 'stocktake' AND source_id = $1",
      [stocktakeId],
    )
    expect(checkLogs.rows).toHaveLength(0)

    const checkStatus = await pool.query(
      'SELECT status FROM stocktake WHERE stocktake_id = $1',
      [stocktakeId],
    )
    expect(checkStatus.rows[0].status).toBe('pending')
  })

  it('管理員駁回盤點單：狀態改為 rejected、記錄審核資訊、不異動庫存', async () => {
    const storeid = 2
    const invRes = await pool.query(
      'SELECT productid, on_hand_qty FROM inventory WHERE storeid = $1 LIMIT 1',
      [storeid],
    )
    const prod = { id: Number(invRes.rows[0].productid), onHand: Number(invRes.rows[0].on_hand_qty) }

    const created = await auth(
      request(app)
        .post('/api/admin/stocktakes')
        .send({ storeid, items: [{ productid: prod.id, actual_qty: prod.onHand + 10 }] }),
      whTxgToken(),
    )
    expect(created.status).toBe(201)
    const stocktakeId = created.body.stocktake_id
    createdStocktakeIds.push(stocktakeId)

    const rejected = await auth(
      request(app).post(`/api/admin/stocktakes/${stocktakeId}/reject`),
      adminToken(),
    )
    expect(rejected.status).toBe(200)
    expect(rejected.body.status).toBe('rejected')
    expect(rejected.body.reviewed_by).toBe(1)
    expect(rejected.body.reviewed_at).toBeTruthy()

    const afterInv = await pool.query(
      'SELECT on_hand_qty FROM inventory WHERE storeid = $1 AND productid = $2',
      [storeid, prod.id],
    )
    expect(Number(afterInv.rows[0].on_hand_qty)).toBe(prod.onHand)

    const checkLogs = await pool.query(
      "SELECT 1 FROM wh_log WHERE source_type = 'stocktake' AND source_id = $1",
      [stocktakeId],
    )
    expect(checkLogs.rows).toHaveLength(0)

    // 重複駁回 / 核准已駁回單 -> 409
    expect(
      (await auth(request(app).post(`/api/admin/stocktakes/${stocktakeId}/reject`), adminToken())).status,
    ).toBe(409)
    expect(
      (await auth(request(app).post(`/api/admin/stocktakes/${stocktakeId}/approve`), adminToken())).status,
    ).toBe(409)
  })
})
