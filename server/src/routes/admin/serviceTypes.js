import express from 'express';
import { asyncHandler, badRequest, conflict, isPlainObject, notFound } from '../../util.js';
import { exec, one, q, withTransaction } from '../../db.js';
import { fetchMediaMap, serializeMedia } from '../../media.js';
import { loadServiceTypes } from '../public.js';
import {
  bodyObject,
  ensureMediaExists,
  has,
  readInt,
  readMediaIdOrNull,
  readSlogan,
  readString,
} from '../../validate.js';

export function readIdParam(req, message = '服务类型不存在') {
  if (!/^\d{1,15}$/.test(String(req.params.id))) throw notFound(message);
  return Number(req.params.id);
}

async function serviceTypeJson(pool, ctx, id) {
  const types = await loadServiceTypes(pool, ctx, { withSort: true, withProductCount: true });
  const found = types.find((t) => t.id === id);
  if (!found) throw notFound('服务类型不存在');
  return found;
}

async function productBrandJson(pool, ctx, row) {
  const mediaMap = await fetchMediaMap(pool, [row.logo_media_id]);
  const countRow = await one(pool, 'SELECT COUNT(*) AS n FROM products WHERE brand_id = ?', [row.id]);
  return {
    id: Number(row.id),
    name: row.name,
    logo: serializeMedia(ctx.config, ctx.req, mediaMap.get(row.logo_media_id) || null),
    sort: Number(row.sort),
    productCount: Number(countRow.n),
  };
}

export function createAdminServiceTypesRouter(deps) {
  const { pool, config } = deps;
  const router = express.Router();
  const ctxOf = (req) => ({ pool, config, req });

  /* ---------------- 服务类型 ---------------- */

  router.get(
    '/service-types',
    asyncHandler(async (req, res) => {
      const types = await loadServiceTypes(pool, ctxOf(req), {
        withSort: true,
        withProductCount: true,
      });
      res.json({ ok: true, data: types });
    }),
  );

  router.post(
    '/service-types',
    asyncHandler(async (req, res) => {
      const body = bodyObject(req);
      const name = readString(body.name, '服务类型名称', { max: 16 });
      if (!has(body, 'slogan')) throw badRequest('标语需为 8 个字');
      const slogan = readSlogan(body.slogan);
      const intro = readString(body.intro, '服务类型介绍', { max: 80 });
      if (!has(body, 'imageMediaId') || body.imageMediaId === null || body.imageMediaId === '') {
        throw badRequest('请上传服务类型图片');
      }
      const imageMediaId = readMediaIdOrNull(body.imageMediaId, '服务类型图片');
      await ensureMediaExists(pool, imageMediaId, '服务类型图片');
      const sort = has(body, 'sort') ? readInt(body.sort, '排序', { min: -100000, max: 100000 }) : 0;
      const now = Date.now();
      const result = await exec(
        pool,
        `INSERT INTO service_types (name, slogan, intro, image_media_id, sort, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [name, slogan, intro, imageMediaId, sort, now, now],
      );
      res.json({ ok: true, data: await serviceTypeJson(pool, ctxOf(req), Number(result.insertId)) });
    }),
  );

  router.patch(
    '/service-types/:id',
    asyncHandler(async (req, res) => {
      const id = readIdParam(req);
      const exists = await one(pool, 'SELECT id FROM service_types WHERE id = ?', [id]);
      if (!exists) throw notFound('服务类型不存在');
      const body = bodyObject(req);
      const updates = {};
      if (has(body, 'name')) updates.name = readString(body.name, '服务类型名称', { max: 16 });
      if (has(body, 'slogan')) updates.slogan = readSlogan(body.slogan);
      if (has(body, 'intro')) updates.intro = readString(body.intro, '服务类型介绍', { max: 80 });
      if (has(body, 'imageMediaId')) {
        const mediaId = readMediaIdOrNull(body.imageMediaId, '服务类型图片');
        if (!mediaId) throw badRequest('请上传服务类型图片');
        await ensureMediaExists(pool, mediaId, '服务类型图片');
        updates.image_media_id = mediaId;
      }
      if (has(body, 'sort')) updates.sort = readInt(body.sort, '排序', { min: -100000, max: 100000 });
      if (Object.keys(updates).length > 0) {
        updates.updated_at = Date.now();
        await exec(
          pool,
          `UPDATE service_types SET ${Object.keys(updates).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`,
          [...Object.values(updates), id],
        );
      }
      res.json({ ok: true, data: await serviceTypeJson(pool, ctxOf(req), id) });
    }),
  );

  router.delete(
    '/service-types/:id',
    asyncHandler(async (req, res) => {
      const id = readIdParam(req);
      const exists = await one(pool, 'SELECT id FROM service_types WHERE id = ?', [id]);
      if (!exists) throw notFound('服务类型不存在');
      const productCount = await one(
        pool,
        'SELECT COUNT(*) AS n FROM products WHERE service_type_id = ?',
        [id],
      );
      if (Number(productCount.n) > 0) throw conflict('请先删除该服务类型下的产品');
      await withTransaction(pool, async (conn) => {
        await conn.query('DELETE FROM service_type_brands WHERE service_type_id = ?', [id]);
        await conn.query('DELETE FROM service_types WHERE id = ?', [id]);
      });
      res.json({ ok: true, data: {} });
    }),
  );

  router.put(
    '/service-types/:id/brands',
    asyncHandler(async (req, res) => {
      const id = readIdParam(req);
      const exists = await one(pool, 'SELECT id FROM service_types WHERE id = ?', [id]);
      if (!exists) throw notFound('服务类型不存在');
      const body = bodyObject(req);
      if (!Array.isArray(body.brands)) throw badRequest('品牌关系格式不正确');
      if (body.brands.length > 50) throw badRequest('品牌关系最多 50 条');
      const items = [];
      const seen = new Set();
      for (const item of body.brands) {
        if (!isPlainObject(item)) throw badRequest('品牌关系格式不正确');
        const brandId = readInt(item.brandId, '品牌编号', { min: 1 });
        if (seen.has(brandId)) throw badRequest('品牌不能重复');
        seen.add(brandId);
        const recommend = readString(item.recommend, '品牌推荐语', { max: 120 });
        const sort = has(item, 'sort') ? readInt(item.sort, '排序', { min: -100000, max: 100000 }) : 0;
        items.push({ brandId, recommend, sort });
      }
      if (items.length > 0) {
        const brandRows = await q(pool, 'SELECT id FROM product_brands WHERE id IN (?)', [
          items.map((i) => i.brandId),
        ]);
        const found = new Set(brandRows.map((r) => Number(r.id)));
        for (const item of items) {
          if (!found.has(item.brandId)) throw badRequest('品牌不存在');
        }
      }
      const now = Date.now();
      await withTransaction(pool, async (conn) => {
        await conn.query('DELETE FROM service_type_brands WHERE service_type_id = ?', [id]);
        for (const item of items) {
          await conn.query(
            'INSERT INTO service_type_brands (service_type_id, brand_id, recommend, sort) VALUES (?, ?, ?, ?)',
            [id, item.brandId, item.recommend, item.sort],
          );
        }
        await conn.query('UPDATE service_types SET updated_at = ? WHERE id = ?', [now, id]);
      });
      res.json({ ok: true, data: await serviceTypeJson(pool, ctxOf(req), id) });
    }),
  );

  /* ---------------- 产品品牌库 ---------------- */

  router.get(
    '/product-brands',
    asyncHandler(async (req, res) => {
      const rows = await q(
        pool,
        `SELECT b.*, COUNT(p.id) AS product_count
           FROM product_brands b
           LEFT JOIN products p ON p.brand_id = b.id
          GROUP BY b.id
          ORDER BY b.sort ASC, b.id ASC`,
      );
      const mediaMap = await fetchMediaMap(pool, rows.map((r) => r.logo_media_id));
      res.json({
        ok: true,
        data: rows.map((row) => ({
          id: Number(row.id),
          name: row.name,
          logo: serializeMedia(ctxOf(req).config, req, mediaMap.get(row.logo_media_id) || null),
          sort: Number(row.sort),
          productCount: Number(row.product_count),
        })),
      });
    }),
  );

  router.post(
    '/product-brands',
    asyncHandler(async (req, res) => {
      const body = bodyObject(req);
      const name = readString(body.name, '品牌名称', { max: 24 });
      if (!has(body, 'logoMediaId') || body.logoMediaId === null || body.logoMediaId === '') {
        throw badRequest('请上传品牌图标');
      }
      const logoMediaId = readMediaIdOrNull(body.logoMediaId, '品牌图标');
      await ensureMediaExists(pool, logoMediaId, '品牌图标');
      const sort = has(body, 'sort') ? readInt(body.sort, '排序', { min: -100000, max: 100000 }) : 0;
      const now = Date.now();
      const result = await exec(
        pool,
        'INSERT INTO product_brands (name, logo_media_id, sort, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        [name, logoMediaId, sort, now, now],
      );
      const row = await one(pool, 'SELECT * FROM product_brands WHERE id = ?', [result.insertId]);
      res.json({ ok: true, data: await productBrandJson(pool, ctxOf(req), row) });
    }),
  );

  router.patch(
    '/product-brands/:id',
    asyncHandler(async (req, res) => {
      const id = readIdParam(req, '品牌不存在');
      const row = await one(pool, 'SELECT * FROM product_brands WHERE id = ?', [id]);
      if (!row) throw notFound('品牌不存在');
      const body = bodyObject(req);
      const updates = {};
      if (has(body, 'name')) updates.name = readString(body.name, '品牌名称', { max: 24 });
      if (has(body, 'logoMediaId')) {
        const mediaId = readMediaIdOrNull(body.logoMediaId, '品牌图标');
        if (!mediaId) throw badRequest('请上传品牌图标');
        await ensureMediaExists(pool, mediaId, '品牌图标');
        updates.logo_media_id = mediaId;
      }
      if (has(body, 'sort')) updates.sort = readInt(body.sort, '排序', { min: -100000, max: 100000 });
      if (Object.keys(updates).length > 0) {
        updates.updated_at = Date.now();
        await exec(
          pool,
          `UPDATE product_brands SET ${Object.keys(updates).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`,
          [...Object.values(updates), id],
        );
      }
      const fresh = await one(pool, 'SELECT * FROM product_brands WHERE id = ?', [id]);
      res.json({ ok: true, data: await productBrandJson(pool, ctxOf(req), fresh) });
    }),
  );

  router.delete(
    '/product-brands/:id',
    asyncHandler(async (req, res) => {
      const id = readIdParam(req, '品牌不存在');
      const row = await one(pool, 'SELECT id FROM product_brands WHERE id = ?', [id]);
      if (!row) throw notFound('品牌不存在');
      const usedByType = await one(
        pool,
        'SELECT COUNT(*) AS n FROM service_type_brands WHERE brand_id = ?',
        [id],
      );
      const usedByProduct = await one(pool, 'SELECT COUNT(*) AS n FROM products WHERE brand_id = ?', [id]);
      if (Number(usedByType.n) > 0 || Number(usedByProduct.n) > 0) {
        throw conflict('该品牌正在使用，无法删除');
      }
      await exec(pool, 'DELETE FROM product_brands WHERE id = ?', [id]);
      res.json({ ok: true, data: {} });
    }),
  );

  return router;
}
