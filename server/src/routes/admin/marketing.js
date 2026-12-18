import express from 'express';
import { asyncHandler, badRequest, notFound } from '../../util.js';
import { one, q } from '../../db.js';
import { assignCouponToAllSales, discountedPrice, migrateLegacyDiscounts, writeOperationLog } from '../../coupons.js';
import {
  bodyObject,
  has,
  readBooleanInt,
  readInt,
  readPagination,
  readQueryText,
  readString,
} from '../../validate.js';

const COUPON_SELECT = `
  SELECT c.*, st.name AS created_by_name
    FROM coupons c
    LEFT JOIN staff st ON st.id = c.created_by_staff_id`;

function couponIdParam(req) {
  if (!/^\d{1,15}$/.test(String(req.params.id))) throw notFound('卡券不存在');
  return Number(req.params.id);
}

function readIdArray(value, label) {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) throw badRequest(`${label}格式不正确`);
  const ids = [];
  for (const raw of value) {
    const id = readInt(raw, label, { min: 1 });
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

function parseDiscount(body, current = null) {
  const discountType = has(body, 'discountType')
    ? readString(body.discountType, '优惠类型', { max: 16 })
    : current
      ? current.discount_type
      : 'text';
  if (!['percent', 'amount', 'free', 'text'].includes(discountType)) {
    throw badRequest('优惠类型不正确');
  }
  let discountValue = 0;
  if (discountType === 'percent') {
    discountValue = readInt(has(body, 'discountValue') ? body.discountValue : current?.discount_value, '折扣', {
      min: 1,
      max: 100,
    });
  } else if (discountType === 'amount') {
    discountValue = readInt(
      has(body, 'discountValue') ? body.discountValue : current?.discount_value,
      '优惠金额',
      { min: 0, max: 10000000 },
    );
  }
  return { discountType, discountValue };
}

async function productScope(pool, couponId) {
  return q(
    pool,
    `SELECT p.id, p.name, p.price
       FROM coupon_products cp JOIN products p ON p.id = cp.product_id
      WHERE cp.coupon_id = ? ORDER BY p.sort ASC, p.id ASC`,
    [couponId],
  );
}

async function replaceCouponProducts(pool, couponId, productIds) {
  await pool.query('DELETE FROM coupon_products WHERE coupon_id = ?', [couponId]);
  if (!productIds.length) return;
  const rows = await q(pool, 'SELECT id FROM products WHERE id IN (?)', [productIds]);
  if (rows.length !== productIds.length) throw badRequest('存在无效的适用产品');
  for (const productId of productIds) {
    await pool.query('INSERT IGNORE INTO coupon_products (coupon_id, product_id) VALUES (?, ?)', [
      couponId,
      productId,
    ]);
  }
}

async function salesJson(pool, rows) {
  const result = [];
  for (const row of rows) {
    const count = await one(
      pool,
      `SELECT COUNT(*) AS n FROM sales_coupons sc
        JOIN coupons c ON c.id = sc.coupon_id
       WHERE sc.sales_id = ? AND sc.status = 'active' AND c.status = 'active'`,
      [row.id],
    );
    result.push({
      id: Number(row.id),
      nickname: row.nickname || '',
      inviteCode: row.invite_code,
      storeName: row.store_name || '',
      status: row.status,
      couponCount: Number(count.n),
      createdAt: row.created_at ? new Date(Number(row.created_at)).toISOString() : null,
      lastLoginAt: row.last_login_at ? new Date(Number(row.last_login_at)).toISOString() : null,
    });
  }
  return result;
}

export function createAdminMarketingRouter(deps) {
  const { pool } = deps;
  const router = express.Router();

  router.get(
    '/coupons',
    asyncHandler(async (req, res) => {
      const rows = await q(pool, `${COUPON_SELECT} ORDER BY c.status ASC, c.id DESC`);
      const items = [];
      for (const row of rows) {
        const products = await productScope(pool, row.id);
        const assigned = await one(
          pool,
          `SELECT COUNT(*) AS n FROM sales_coupons
            WHERE coupon_id = ? AND status = 'active'`,
          [row.id],
        );
        items.push({
          id: Number(row.id),
          name: row.name,
          productText: row.product_text,
          scopeType: row.scope_type,
          discountType: row.discount_type,
          discountValue: Number(row.discount_value),
          description: row.description || '',
          status: row.status,
          legacyKey: row.legacy_key || '',
          products: products.map((p) => ({ id: Number(p.id), name: p.name })),
          assignedCount: Number(assigned.n),
          createdAt: row.created_at ? new Date(Number(row.created_at)).toISOString() : null,
        });
      }
      res.json({ ok: true, data: { items } });
    }),
  );

  router.post(
    '/coupons',
    asyncHandler(async (req, res) => {
      const body = bodyObject(req);
      const name = readString(body.name, '卡券名称', { max: 64 });
      const productText = readString(body.productText, '产品优惠文案', { max: 64 });
      const scopeType = readString(body.scopeType || 'product', '适用范围', { max: 16 });
      if (!['product', 'general'].includes(scopeType)) throw badRequest('适用范围不正确');
      const { discountType, discountValue } = parseDiscount(body);
      const description = has(body, 'description')
        ? readString(body.description, '使用说明', { min: 0, max: 255 })
        : '';
      const productIds = readIdArray(body.productIds, '适用产品');
      if (scopeType === 'product' && productIds.length === 0) throw badRequest('请选择适用产品');
      if (scopeType === 'general' && productIds.length > 0) throw badRequest('通用卡券不能关联产品');
      const now = Date.now();
      const result = await pool.query(
        `INSERT INTO coupons
           (name, product_text, scope_type, discount_type, discount_value,
            description, status, created_by_staff_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
        [name, productText, scopeType, discountType, discountValue, description, req.staff.id, now, now],
      );
      const couponId = Number(result[0].insertId);
      await replaceCouponProducts(pool, couponId, productIds);
      await assignCouponToAllSales(pool, couponId, req.staff.id);
      await writeOperationLog(pool, {
        action: 'coupon_create',
        actorStaffId: req.staff.id,
        couponId,
        targetType: 'coupon',
        targetId: couponId,
        detail: { name, scopeType, discountType, discountValue, productIds },
      });
      const row = await one(pool, `${COUPON_SELECT} WHERE c.id = ?`, [couponId]);
      res.json({ ok: true, data: { id: couponId, name: row.name } });
    }),
  );

  router.patch(
    '/coupons/:id',
    asyncHandler(async (req, res) => {
      const id = couponIdParam(req);
      const current = await one(pool, 'SELECT * FROM coupons WHERE id = ?', [id]);
      if (!current) throw notFound('卡券不存在');
      const body = bodyObject(req);
      const updates = [];
      const params = [];
      if (has(body, 'name')) {
        updates.push('name = ?');
        params.push(readString(body.name, '卡券名称', { max: 64 }));
      }
      if (has(body, 'productText')) {
        updates.push('product_text = ?');
        params.push(readString(body.productText, '产品优惠文案', { max: 64 }));
      }
      if (has(body, 'description')) {
        updates.push('description = ?');
        params.push(readString(body.description, '使用说明', { min: 0, max: 255 }));
      }
      if (has(body, 'scopeType')) {
        const scopeType = readString(body.scopeType, '适用范围', { max: 16 });
        if (!['product', 'general'].includes(scopeType)) throw badRequest('适用范围不正确');
        updates.push('scope_type = ?');
        params.push(scopeType);
      }
      if (has(body, 'discountType') || has(body, 'discountValue')) {
        const discount = parseDiscount(body, current);
        updates.push('discount_type = ?', 'discount_value = ?');
        params.push(discount.discountType, discount.discountValue);
      }
      if (has(body, 'status')) {
        if (!['active', 'disabled'].includes(body.status)) throw badRequest('卡券状态不正确');
        updates.push('status = ?');
        params.push(body.status);
      }
      let productIds = null;
      if (has(body, 'productIds')) {
        productIds = readIdArray(body.productIds, '适用产品');
        const scopeType = has(body, 'scopeType') ? body.scopeType : current.scope_type;
        if (scopeType === 'product' && productIds.length === 0) throw badRequest('请选择适用产品');
        if (scopeType === 'general' && productIds.length > 0) throw badRequest('通用卡券不能关联产品');
      }
      if (updates.length === 0 && productIds === null) throw badRequest('没有需要保存的内容');
      if (updates.length > 0) {
        updates.push('updated_at = ?');
        params.push(Date.now(), id);
        await pool.query(`UPDATE coupons SET ${updates.join(', ')} WHERE id = ?`, params);
      }
      if (productIds !== null) await replaceCouponProducts(pool, id, productIds);
      await writeOperationLog(pool, {
        action: 'coupon_update',
        actorStaffId: req.staff.id,
        couponId: id,
        targetType: 'coupon',
        targetId: id,
        detail: body,
      });
      res.json({ ok: true, data: { id } });
    }),
  );

  router.post(
    '/coupons/migrate-legacy',
    asyncHandler(async (req, res) => {
      await migrateLegacyDiscounts(pool);
      await writeOperationLog(pool, {
        action: 'coupon_migrate_legacy',
        actorStaffId: req.staff.id,
        targetType: 'coupon',
      });
      res.json({ ok: true, data: {} });
    }),
  );

  router.post(
    '/coupons/merge',
    asyncHandler(async (req, res) => {
      const body = bodyObject(req);
      const targetId = readInt(body.targetId, '目标卡券', { min: 1 });
      const sourceIds = readIdArray(body.sourceIds, '待合并卡券').filter((id) => id !== targetId);
      if (!sourceIds.length) throw badRequest('请选择要合并的卡券');
      const target = await one(pool, 'SELECT * FROM coupons WHERE id = ?', [targetId]);
      if (!target) throw notFound('目标卡券不存在');
      const sources = await q(pool, 'SELECT * FROM coupons WHERE id IN (?)', [sourceIds]);
      if (sources.length !== sourceIds.length) throw badRequest('存在无效的待合并卡券');
      const productIds = new Set();
      const targetProducts = await q(pool, 'SELECT product_id FROM coupon_products WHERE coupon_id = ?', [
        targetId,
      ]);
      for (const row of targetProducts) productIds.add(Number(row.product_id));
      for (const sourceId of sourceIds) {
        const rows = await q(pool, 'SELECT product_id FROM coupon_products WHERE coupon_id = ?', [sourceId]);
        for (const row of rows) productIds.add(Number(row.product_id));
      }
      await replaceCouponProducts(pool, targetId, [...productIds]);
      await pool.query(
        `UPDATE coupons SET scope_type = ?, updated_at = ? WHERE id = ?`,
        [productIds.size ? 'product' : 'general', Date.now(), targetId],
      );
      await assignCouponToAllSales(pool, targetId, req.staff.id);
      await pool.query(
        `UPDATE coupons SET status = 'disabled', updated_at = ? WHERE id IN (?)`,
        [Date.now(), sourceIds],
      );
      await writeOperationLog(pool, {
        action: 'coupon_merge',
        actorStaffId: req.staff.id,
        couponId: targetId,
        targetType: 'coupon',
        targetId,
        detail: {
          sourceIds,
          sourceNames: sources.map((item) => item.name),
          productIds: [...productIds],
        },
      });
      res.json({ ok: true, data: { targetId, sourceIds } });
    }),
  );

  router.get(
    '/workbench',
    asyncHandler(async (req, res) => {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const startAt = today.getTime();
      const couponCount = await one(
        pool,
        `SELECT COUNT(*) AS n FROM coupons WHERE status = 'active'`,
      );
      const verifyToday = await one(
        pool,
        `SELECT COUNT(*) AS n FROM operation_logs WHERE action = 'invite_verify' AND created_at >= ?`,
        [startAt],
      );
      const recentRows = await q(
        pool,
        `SELECT ol.*, s.nickname AS sales_nickname, st.name AS staff_name
           FROM operation_logs ol
           LEFT JOIN sales_accounts s ON s.id = ol.sales_id
           LEFT JOIN staff st ON st.id = ol.actor_staff_id
          ORDER BY ol.id DESC LIMIT 5`,
      );
      res.json({
        ok: true,
        data: {
          couponCount: Number(couponCount.n),
          verifyToday: Number(verifyToday.n),
          recent: recentRows.map((row) => ({
            id: Number(row.id),
            action: row.action,
            actorName: row.staff_name || '',
            salesNickname: row.sales_nickname || '',
            inviteCode: row.invite_code || '',
            remark: row.remark || '',
            createdAt: row.created_at ? new Date(Number(row.created_at)).toISOString() : null,
          })),
        },
      });
    }),
  );

  router.get(
    '/sales',
    asyncHandler(async (req, res) => {
      const rows = await q(
        pool,
        `SELECT * FROM sales_accounts WHERE status = 'active' ORDER BY id DESC`,
      );
      res.json({ ok: true, data: { items: await salesJson(pool, rows) } });
    }),
  );

  router.get(
    '/sales/:id/coupons',
    asyncHandler(async (req, res) => {
      const salesId = readInt(req.params.id, '销售编号', { min: 1 });
      const sales = await one(pool, 'SELECT * FROM sales_accounts WHERE id = ?', [salesId]);
      if (!sales) throw notFound('销售不存在');
      const coupons = await q(pool, 'SELECT * FROM coupons ORDER BY status ASC, id DESC');
      const assignedRows = await q(
        pool,
        'SELECT coupon_id, status FROM sales_coupons WHERE sales_id = ?',
        [salesId],
      );
      const assigned = new Map(assignedRows.map((row) => [Number(row.coupon_id), row.status]));
      res.json({
        ok: true,
        data: {
          sales: {
            id: Number(sales.id),
            nickname: sales.nickname || '',
            inviteCode: sales.invite_code,
            storeName: sales.store_name || '',
          },
          coupons: coupons.map((row) => ({
            id: Number(row.id),
            name: row.name,
            status: row.status,
            assigned: assigned.get(Number(row.id)) === 'active',
          })),
        },
      });
    }),
  );

  router.put(
    '/sales/:id/coupons',
    asyncHandler(async (req, res) => {
      const salesId = readInt(req.params.id, '销售编号', { min: 1 });
      const sales = await one(pool, 'SELECT * FROM sales_accounts WHERE id = ?', [salesId]);
      if (!sales) throw notFound('销售不存在');
      const body = bodyObject(req);
      const couponIds = readIdArray(body.couponIds, '卡券');
      const now = Date.now();
      await pool.query('DELETE FROM sales_coupons WHERE sales_id = ?', [salesId]);
      for (const couponId of couponIds) {
        await pool.query(
          `INSERT INTO sales_coupons (sales_id, coupon_id, status, assigned_at, assigned_by_staff_id)
           SELECT ?, ?, 'active', ?, ? FROM coupons WHERE id = ?`,
          [salesId, couponId, now, req.staff.id, couponId],
        );
      }
      await writeOperationLog(pool, {
        action: 'sales_coupons_update',
        actorStaffId: req.staff.id,
        salesId,
        detail: { couponIds },
      });
      res.json({ ok: true, data: {} });
    }),
  );

  router.post(
    '/invite-codes/verify',
    asyncHandler(async (req, res) => {
      const body = bodyObject(req);
      const code = readString(body.inviteCode, '邀请码', { max: 8 });
      if (!/^\d{8}$/.test(code)) throw badRequest('邀请码必须是8位数字');
      const sales = await one(
        pool,
        `SELECT * FROM sales_accounts WHERE invite_code = ? AND status = 'active'`,
        [code],
      );
      if (!sales) throw notFound('邀请码不存在或已停用，无法享受专属优惠');
      const coupons = await q(
        pool,
        `SELECT c.*
           FROM sales_coupons sc JOIN coupons c ON c.id = sc.coupon_id
          WHERE sc.sales_id = ? AND sc.status = 'active' AND c.status = 'active'
          ORDER BY c.id ASC`,
        [sales.id],
      );
      const items = [];
      for (const coupon of coupons) {
        const products = await productScope(pool, coupon.id);
        items.push({
          id: Number(coupon.id),
          name: coupon.name,
          productText: coupon.product_text,
          discountType: coupon.discount_type,
          discountValue: Number(coupon.discount_value),
          products: products.map((p) => ({
            id: Number(p.id),
            name: p.name,
            originalPrice: Number(p.price),
            discountedPrice: discountedPrice(p.price, coupon),
          })),
        });
      }
      const remark = has(body, 'remark')
        ? readString(body.remark, '备注', { min: 0, max: 255 })
        : '';
      const logId = await writeOperationLog(pool, {
        action: 'invite_verify',
        actorStaffId: req.staff.id,
        salesId: sales.id,
        inviteCode: code,
        detail: { couponIds: items.map((item) => item.id), coupons: items.map((item) => item.name) },
        remark,
      });
      res.json({
        ok: true,
        data: {
          logId,
          verifiedAt: new Date().toISOString(),
          sales: {
            id: Number(sales.id),
            nickname: sales.nickname || '',
            inviteCode: sales.invite_code,
            storeName: sales.store_name || '',
          },
          coupons: items,
        },
      });
    }),
  );

  router.get(
    '/operation-logs',
    asyncHandler(async (req, res) => {
      const { page, pageSize, offset } = readPagination(req.query);
      const action = readQueryText(req.query.action, '操作类型', 64);
      const inviteCode = readQueryText(req.query.inviteCode, '邀请码', 8);
      const salesIdRaw = req.query.salesId;
      const where = ['1=1'];
      const params = [];
      if (action) {
        where.push('ol.action = ?');
        params.push(action);
      }
      if (inviteCode) {
        where.push('ol.invite_code = ?');
        params.push(inviteCode);
      }
      if (salesIdRaw !== undefined && salesIdRaw !== '') {
        where.push('ol.sales_id = ?');
        params.push(readInt(salesIdRaw, '销售编号', { min: 1 }));
      }
      const whereSql = `WHERE ${where.join(' AND ')}`;
      const total = await one(pool, `SELECT COUNT(*) AS n FROM operation_logs ol ${whereSql}`, params);
      const rows = await q(
        pool,
        `SELECT ol.*, s.nickname AS sales_nickname, st.name AS staff_name
           FROM operation_logs ol
           LEFT JOIN sales_accounts s ON s.id = ol.sales_id
           LEFT JOIN staff st ON st.id = ol.actor_staff_id
           ${whereSql}
          ORDER BY ol.id DESC LIMIT ? OFFSET ?`,
        [...params, pageSize, offset],
      );
      res.json({
        ok: true,
        data: {
          items: rows.map((row) => ({
            id: Number(row.id),
            action: row.action,
            actorName: row.staff_name || '',
            salesId: row.sales_id ? Number(row.sales_id) : null,
            salesNickname: row.sales_nickname || '',
            inviteCode: row.invite_code || '',
            couponId: row.coupon_id ? Number(row.coupon_id) : null,
            remark: row.remark || '',
            detail: row.detail_json ? JSON.parse(row.detail_json) : null,
            createdAt: row.created_at ? new Date(Number(row.created_at)).toISOString() : null,
          })),
          total: Number(total.n),
          page,
          pageSize,
        },
      });
    }),
  );

  return router;
}
