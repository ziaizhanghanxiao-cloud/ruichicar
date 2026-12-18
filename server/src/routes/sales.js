import crypto from 'node:crypto';
import express from 'express';
import { asyncHandler, badRequest, forbidden, notFound } from '../util.js';
import { one, q } from '../db.js';
import { issueSalesToken, requireSales } from '../auth.js';
import { fetchMediaMap, serializeMedia } from '../media.js';
import { discountedPrice, writeOperationLog } from '../coupons.js';
import { NOTICE_PAGES, NOTICE_VERSION } from '../notice.js';
import { parseJsonArray } from '../serialize.js';
import { bodyObject, has, readInt, readNullableString, readString } from '../validate.js';

const OPENID_RE = /^[A-Za-z0-9_-]{10,128}$/;
const STORE_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;

const SALES_JOIN_SELECT = `
  SELECT s.*, vb.name AS vehicle_brand_name, vm.name AS vehicle_model_name,
         vm.description AS vehicle_model_description
    FROM sales_accounts s
    LEFT JOIN vehicle_brands vb ON vb.id = s.vehicle_brand_id
    LEFT JOIN vehicle_models vm ON vm.id = s.vehicle_model_id`;

function openidOf(req) {
  const openid = String(req.get('x-wx-openid') || '').trim();
  if (!OPENID_RE.test(openid)) throw badRequest('请通过微信云托管登录');
  return openid;
}

async function newInviteCode(pool) {
  for (let i = 0; i < 20; i += 1) {
    const code = String(crypto.randomInt(0, 100000000)).padStart(8, '0');
    const exists = await one(pool, 'SELECT id FROM sales_accounts WHERE invite_code = ?', [code]);
    if (!exists) return code;
  }
  throw new Error('邀请码生成失败，请重试');
}

async function loadSalesJson(ctx, row) {
  const mediaMap = await fetchMediaMap(ctx.pool, [row.avatar_media_id]);
  const avatar = serializeMedia(ctx.config, ctx.req, mediaMap.get(row.avatar_media_id) || null);
  const brandId = row.vehicle_brand_id === null || row.vehicle_brand_id === undefined ? null : Number(row.vehicle_brand_id);
  const modelId = row.vehicle_model_id === null || row.vehicle_model_id === undefined ? null : Number(row.vehicle_model_id);
  const vehicle =
    brandId !== null && modelId !== null && row.vehicle_brand_name
      ? {
          brandId,
          brandName: row.vehicle_brand_name,
          modelId,
          modelName: row.vehicle_model_name || '',
          description: row.vehicle_model_description || '',
        }
      : null;
  let couponCount = 0;
  try {
    const rowCount = await one(
      ctx.pool,
      `SELECT COUNT(*) AS n FROM sales_coupons sc
        JOIN coupons c ON c.id = sc.coupon_id
       WHERE sc.sales_id = ? AND sc.status = 'active' AND c.status = 'active'`,
      [row.id],
    );
    couponCount = Number(rowCount.n);
  } catch (e) {}
  const storeChangedAt = row.store_name_updated_at ? Number(row.store_name_updated_at) : null;
  return {
    id: Number(row.id),
    nickname: row.nickname || '',
    avatar,
    inviteCode: row.invite_code,
    storeName: row.store_name || '',
    storeNameChangedAt: storeChangedAt,
    storeNameNextChangeAt: storeChangedAt ? storeChangedAt + STORE_COOLDOWN_MS : null,
    vehicle,
    couponCount,
    createdAt: row.created_at ? new Date(Number(row.created_at)).toISOString() : null,
  };
}

async function salesByOpenid(pool, openid, req) {
  let row = await one(pool, `${SALES_JOIN_SELECT} WHERE s.openid = ?`, [openid]);
  if (row && row.status === 'deleted') {
    throw forbidden('账号已注销，无法再次登录');
  }
  if (row) return row;

  const inviteCode = await newInviteCode(pool);
  const now = Date.now();
  try {
    const result = await pool.query(
      `INSERT INTO sales_accounts
         (openid, nickname, invite_code, status, token_version, created_at, updated_at, last_login_at)
       VALUES (?, '', ?, 'active', 0, ?, ?, ?)`,
      [openid, inviteCode, now, now, now],
    );
    row = await one(pool, `${SALES_JOIN_SELECT} WHERE s.id = ?`, [result[0].insertId]);
  } catch (err) {
    if (err && (err.code === 'ER_DUP_ENTRY' || err.errno === 1062)) {
      row = await one(pool, `${SALES_JOIN_SELECT} WHERE s.openid = ?`, [openid]);
      if (row && row.status === 'deleted') throw forbidden('账号已注销，无法再次登录');
    } else {
      throw err;
    }
  }
  if (!row) throw badRequest('登录失败，请重试');
  await pool.query(
    `INSERT IGNORE INTO sales_coupons (sales_id, coupon_id, status, assigned_at)
     SELECT ?, id, 'active', ? FROM coupons WHERE status = 'active'`,
    [row.id, now],
  );
  return row;
}

function readVehicle(body, row) {
  const brandProvided = has(body, 'vehicleBrandId');
  const modelProvided = has(body, 'vehicleModelId');
  if (!brandProvided && !modelProvided) return null;
  const brandId = brandProvided ? readNullableInt(body.vehicleBrandId, '车型品牌') : row.vehicle_brand_id;
  const modelId = modelProvided ? readNullableInt(body.vehicleModelId, '车型') : row.vehicle_model_id;
  if ((brandId === null) !== (modelId === null)) throw badRequest('请同时选择车型品牌和车型');
  return { brandId, modelId };
}

function readNullableInt(value, label) {
  if (value === null || value === undefined || value === '') return null;
  return readInt(value, label, { min: 1 });
}

async function validateVehicle(pool, brandId, modelId) {
  if (brandId === null) return;
  const brand = await one(pool, 'SELECT id FROM vehicle_brands WHERE id = ?', [brandId]);
  if (!brand) throw badRequest('车型品牌不存在');
  const model = await one(pool, 'SELECT id, brand_id FROM vehicle_models WHERE id = ?', [modelId]);
  if (!model) throw badRequest('车型不存在');
  if (Number(model.brand_id) !== Number(brandId)) throw badRequest('车型与品牌不匹配');
}

function benefitDiscountLabel(coupon) {
  if (coupon.discount_type === 'percent') {
    const value = Number(coupon.discount_value) / 10;
    return (Number.isInteger(value) ? value : value.toFixed(1)) + '折';
  }
  if (coupon.discount_type === 'amount') {
    const value = Number(coupon.discount_value) / 100;
    return '立减 ¥' + (Number.isInteger(value) ? value : value.toFixed(2));
  }
  if (coupon.discount_type === 'free') return '免费';
  return coupon.product_text || '专属优惠';
}

function benefitScopeLabel(coupon) {
  return coupon.scope_type === 'general' ? '通用优惠' : '指定产品';
}

async function countBenefitProducts(pool, coupon) {
  const params = [];
  let from = 'FROM products p WHERE p.status = 1';
  if (coupon.scope_type === 'product') {
    from += ' AND EXISTS (SELECT 1 FROM coupon_products cp WHERE cp.coupon_id = ? AND cp.product_id = p.id)';
    params.push(coupon.id);
  }
  const row = await one(pool, `SELECT COUNT(*) AS n ${from}`, params);
  return Number(row && row.n) || 0;
}

async function loadBenefitProducts(pool, coupon, { limit = 0, offset = 0 } = {}) {
  const params = [];
  let from = `FROM products p
    LEFT JOIN product_brands b ON b.id = p.brand_id
    WHERE p.status = 1`;
  if (coupon.scope_type === 'product') {
    from += ' AND EXISTS (SELECT 1 FROM coupon_products cp WHERE cp.coupon_id = ? AND cp.product_id = p.id)';
    params.push(coupon.id);
  }
  let sql = `SELECT p.id, p.name, p.price, p.price_note, p.recommend, p.description,
                    p.cases_json, b.name AS brand_name
             ${from}
             ORDER BY p.sort ASC, p.id ASC`;
  if (limit > 0) {
    sql += ' LIMIT ? OFFSET ?';
    params.push(limit, offset);
  }
  return q(pool, sql, params);
}

function benefitProductsJson(ctx, coupon, rows, mediaMap) {
  return rows.map((row) => {
    const cases = parseJsonArray(row.cases_json);
    const coverId = cases.length && cases[0] && cases[0].mediaId ? cases[0].mediaId : null;
    return {
      id: Number(row.id),
      name: row.name || '',
      brandName: row.brand_name || '',
      price: Number(row.price) || 0,
      priceNote: row.price_note || '',
      recommend: row.recommend || '',
      discountedPrice: discountedPrice(row.price, coupon),
      cover: serializeMedia(ctx.config, ctx.req, coverId ? mediaMap.get(coverId) : null),
    };
  });
}

async function benefitProductsMediaMap(pool, rows) {
  const ids = [];
  for (const row of rows) {
    const cases = parseJsonArray(row.cases_json);
    if (cases.length && cases[0] && cases[0].mediaId) ids.push(cases[0].mediaId);
  }
  return fetchMediaMap(pool, ids);
}

async function loadAssignedCoupon(pool, salesId, couponId) {
  return one(
    pool,
    `SELECT c.*
       FROM sales_coupons sc
       JOIN coupons c ON c.id = sc.coupon_id
      WHERE sc.sales_id = ? AND sc.coupon_id = ?
        AND sc.status = 'active' AND c.status = 'active'`,
    [salesId, couponId],
  );
}

export function createSalesRouter(deps) {
  const { pool, config } = deps;
  const router = express.Router();
  const salesAuth = requireSales(pool, config);

  router.post(
    '/auth/sales-wx',
    asyncHandler(async (req, res) => {
      const openid = openidOf(req);
      const row = await salesByOpenid(pool, openid, req);
      const now = Date.now();
      await pool.query('UPDATE sales_accounts SET last_login_at = ?, updated_at = ? WHERE id = ?', [
        now,
        now,
        row.id,
      ]);
      const fresh = await one(pool, `${SALES_JOIN_SELECT} WHERE s.id = ?`, [row.id]);
      const token = issueSalesToken(config, fresh);
      const ctx = { pool, config, req };
      res.json({ ok: true, data: { token, user: await loadSalesJson(ctx, fresh) } });
    }),
  );

  router.get(
    '/sales/me',
    salesAuth,
    asyncHandler(async (req, res) => {
      const row = await one(pool, `${SALES_JOIN_SELECT} WHERE s.id = ?`, [req.sales.id]);
      if (!row) throw notFound('账号不存在');
      const ctx = { pool, config, req };
      res.json({ ok: true, data: { user: await loadSalesJson(ctx, row) } });
    }),
  );

  router.get(
    '/sales/notice',
    salesAuth,
    asyncHandler(async (req, res) => {
      const dismissed = await one(
        pool,
        'SELECT sales_id FROM sales_notice_dismissals WHERE sales_id = ? AND notice_version = ?',
        [req.sales.id, NOTICE_VERSION],
      );
      res.json({
        ok: true,
        data: {
          version: NOTICE_VERSION,
          dismissed: Boolean(dismissed),
          pages: NOTICE_PAGES,
        },
      });
    }),
  );

  router.post(
    '/sales/notice/dismiss',
    salesAuth,
    asyncHandler(async (req, res) => {
      await pool.query(
        `INSERT IGNORE INTO sales_notice_dismissals (sales_id, notice_version, dismissed_at)
         VALUES (?, ?, ?)`,
        [req.sales.id, NOTICE_VERSION, Date.now()],
      );
      res.json({ ok: true, data: { version: NOTICE_VERSION, dismissed: true } });
    }),
  );

  router.patch(
    '/sales/me',
    salesAuth,
    asyncHandler(async (req, res) => {
      const body = bodyObject(req);
      const updates = [];
      const params = [];
      if (has(body, 'nickname')) {
        updates.push('nickname = ?');
        params.push(readString(body.nickname, '昵称', { max: 32 }));
      }
      if (has(body, 'avatarMediaId')) {
        const id = body.avatarMediaId;
        if (id !== null && id !== '') {
          if (typeof id !== 'string' || !/^[0-9a-f]{32}$/.test(id)) throw badRequest('头像格式不正确');
          const media = await one(pool, 'SELECT id FROM media WHERE id = ?', [id]);
          if (!media) throw badRequest('头像不存在');
          updates.push('avatar_media_id = ?');
          params.push(id);
        } else {
          updates.push('avatar_media_id = NULL');
        }
      }
      const vehicle = readVehicle(body, req.sales);
      if (vehicle) {
        await validateVehicle(pool, vehicle.brandId, vehicle.modelId);
        updates.push('vehicle_brand_id = ?', 'vehicle_model_id = ?');
        params.push(vehicle.brandId, vehicle.modelId);
      }
      if (updates.length === 0) throw badRequest('没有需要保存的资料');
      params.push(Date.now(), req.sales.id);
      await pool.query(`UPDATE sales_accounts SET ${updates.join(', ')}, updated_at = ? WHERE id = ?`, params);
      const row = await one(pool, `${SALES_JOIN_SELECT} WHERE s.id = ?`, [req.sales.id]);
      const ctx = { pool, config, req };
      res.json({ ok: true, data: { user: await loadSalesJson(ctx, row) } });
    }),
  );

  router.patch(
    '/sales/store',
    salesAuth,
    asyncHandler(async (req, res) => {
      const body = bodyObject(req);
      const storeName = readString(body.storeName, '门店名称', { max: 64 });
      const current = req.sales;
      if (storeName === (current.store_name || '')) {
        const ctx = { pool, config, req };
        const row = await one(pool, `${SALES_JOIN_SELECT} WHERE s.id = ?`, [current.id]);
        res.json({ ok: true, data: { user: await loadSalesJson(ctx, row) } });
        return;
      }
      const now = Date.now();
      const changedAt = current.store_name_updated_at ? Number(current.store_name_updated_at) : 0;
      if (changedAt && now < changedAt + STORE_COOLDOWN_MS) {
        const nextAt = changedAt + STORE_COOLDOWN_MS;
        const nextText = new Date(nextAt).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' });
        throw badRequest(`门店名称30天内只能修改一次，下次可修改时间：${nextText}`);
      }
      await pool.query(
        'UPDATE sales_accounts SET store_name = ?, store_name_updated_at = ?, updated_at = ? WHERE id = ?',
        [storeName, now, now, current.id],
      );
      await writeOperationLog(pool, {
        action: 'sales_store_update',
        salesId: current.id,
        detail: { oldStoreName: current.store_name || '', newStoreName: storeName },
      });
      const row = await one(pool, `${SALES_JOIN_SELECT} WHERE s.id = ?`, [current.id]);
      const ctx = { pool, config, req };
      res.json({ ok: true, data: { user: await loadSalesJson(ctx, row) } });
    }),
  );

  router.post(
    '/sales/logout',
    salesAuth,
    asyncHandler(async (req, res) => {
      await pool.query('UPDATE sales_accounts SET token_version = token_version + 1 WHERE id = ?', [
        req.sales.id,
      ]);
      res.json({ ok: true, data: {} });
    }),
  );

  router.post(
    '/sales/delete',
    salesAuth,
    asyncHandler(async (req, res) => {
      const now = Date.now();
      await pool.query(
        `UPDATE sales_accounts
            SET status = 'deleted', nickname = '', avatar_media_id = NULL,
                vehicle_brand_id = NULL, vehicle_model_id = NULL, store_name = '',
                token_version = token_version + 1, updated_at = ?
          WHERE id = ?`,
        [now, req.sales.id],
      );
      await writeOperationLog(pool, {
        action: 'sales_delete',
        salesId: req.sales.id,
        inviteCode: req.sales.invite_code,
      });
      res.json({ ok: true, data: {} });
    }),
  );

  router.get(
    '/sales/benefits',
    salesAuth,
    asyncHandler(async (req, res) => {
      const coupons = await q(
        pool,
        `SELECT c.*
           FROM sales_coupons sc
           JOIN coupons c ON c.id = sc.coupon_id
          WHERE sc.sales_id = ? AND sc.status = 'active' AND c.status = 'active'
          ORDER BY c.id DESC`,
        [req.sales.id],
      );
      const ctx = { pool, config, req };
      const items = [];
      for (const coupon of coupons) {
        const productCount = await countBenefitProducts(pool, coupon);
        if (productCount <= 0) continue;
        const rows = await loadBenefitProducts(pool, coupon, { limit: 3 });
        const mediaMap = await benefitProductsMediaMap(pool, rows);
        items.push({
          id: Number(coupon.id),
          name: coupon.name,
          productText: coupon.product_text,
          description: coupon.description || '',
          scopeType: coupon.scope_type,
          scopeLabel: benefitScopeLabel(coupon),
          discountType: coupon.discount_type,
          discountValue: Number(coupon.discount_value),
          discountLabel: benefitDiscountLabel(coupon),
          productCount,
          products: benefitProductsJson(ctx, coupon, rows, mediaMap),
        });
      }
      res.json({ ok: true, data: { items, total: items.length } });
    }),
  );

  router.get(
    '/sales/benefits/:couponId/products',
    salesAuth,
    asyncHandler(async (req, res) => {
      const couponId = readInt(req.params.couponId, '优惠编号', { min: 1 });
      const coupon = await loadAssignedCoupon(pool, req.sales.id, couponId);
      if (!coupon) throw notFound('优惠不存在');
      const page = Math.max(1, Number(req.query.page) || 1);
      const pageSize = Math.min(50, Math.max(1, Number(req.query.pageSize) || 20));
      const total = await countBenefitProducts(pool, coupon);
      const rows = await loadBenefitProducts(pool, coupon, {
        limit: pageSize,
        offset: (page - 1) * pageSize,
      });
      const mediaMap = await benefitProductsMediaMap(pool, rows);
      res.json({
        ok: true,
        data: {
          coupon: {
            id: Number(coupon.id),
            name: coupon.name,
            productText: coupon.product_text,
            description: coupon.description || '',
            scopeType: coupon.scope_type,
            scopeLabel: benefitScopeLabel(coupon),
            discountType: coupon.discount_type,
            discountValue: Number(coupon.discount_value),
            discountLabel: benefitDiscountLabel(coupon),
          },
          items: benefitProductsJson({ pool, config, req }, coupon, rows, mediaMap),
          total,
          page,
          pageSize,
        },
      });
    }),
  );

  router.get(
    '/sales/coupons',
    salesAuth,
    asyncHandler(async (req, res) => {
      const rows = await q(
        pool,
        `SELECT c.*, sc.status AS assignment_status
           FROM sales_coupons sc
           JOIN coupons c ON c.id = sc.coupon_id
          WHERE sc.sales_id = ?
          ORDER BY c.status ASC, c.id DESC`,
        [req.sales.id],
      );
      const couponIds = rows.map((r) => r.id);
      let productMap = new Map();
      if (couponIds.length) {
        const productRows = await q(
          pool,
          `SELECT cp.coupon_id, p.id, p.name, p.price
             FROM coupon_products cp JOIN products p ON p.id = cp.product_id
            WHERE cp.coupon_id IN (?) ORDER BY p.sort ASC, p.id ASC`,
          [couponIds],
        );
        for (const p of productRows) {
          const key = Number(p.coupon_id);
          if (!productMap.has(key)) productMap.set(key, []);
          productMap.get(key).push({ id: Number(p.id), name: p.name, price: Number(p.price) });
        }
      }
      res.json({
        ok: true,
        data: {
          items: rows.map((row) => ({
            id: Number(row.id),
            name: row.name,
            productText: row.product_text,
            scopeType: row.scope_type,
            discountType: row.discount_type,
            discountValue: Number(row.discount_value),
            description: row.description || '',
            status: row.status,
            assignmentStatus: row.assignment_status,
            products: productMap.get(Number(row.id)) || [],
          })),
        },
      });
    }),
  );

  router.get(
    '/sales/coupons/applicable',
    salesAuth,
    asyncHandler(async (req, res) => {
      const productId = readInt(req.query.productId, '产品编号', { min: 1 });
      const product = await one(pool, 'SELECT id, name, price FROM products WHERE id = ? AND status = 1', [
        productId,
      ]);
      if (!product) throw notFound('产品不存在');
      const rows = await q(
        pool,
        `SELECT c.*
           FROM sales_coupons sc
           JOIN coupons c ON c.id = sc.coupon_id
           JOIN coupon_products cp ON cp.coupon_id = c.id AND cp.product_id = ?
          WHERE sc.sales_id = ? AND sc.status = 'active' AND c.status = 'active'
          ORDER BY c.id ASC`,
        [productId, req.sales.id],
      );
      res.json({
        ok: true,
        data: {
          items: rows.map((row) => ({
            id: Number(row.id),
            name: row.name,
            productText: row.product_text,
            discountType: row.discount_type,
            discountValue: Number(row.discount_value),
            description: row.description || '',
            originalPrice: Number(product.price),
            discountedPrice: discountedPrice(product.price, row),
          })),
        },
      });
    }),
  );

  return router;
}
