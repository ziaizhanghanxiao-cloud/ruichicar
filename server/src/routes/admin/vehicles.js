import express from 'express';
import { asyncHandler, badRequest, notFound } from '../../util.js';
import { exec, one, withTransaction } from '../../db.js';
import { fetchMediaMap, serializeMedia } from '../../media.js';
import { loadVehicleBrands } from '../public.js';
import {
  bodyObject,
  ensureMediaExists,
  has,
  readInt,
  readIntOrNull,
  readMediaIdOrNull,
  readString,
} from '../../validate.js';

function readIdParam(req, message = '车型品牌不存在') {
  if (!/^\d{1,15}$/.test(String(req.params.id))) throw notFound(message);
  return Number(req.params.id);
}

async function modelJson(pool, ctx, row) {
  const mediaMap = await fetchMediaMap(pool, [row.image_media_id]);
  return {
    id: Number(row.id),
    brandId: Number(row.brand_id),
    name: row.name,
    description: row.description || '',
    image: serializeMedia(ctx.config, ctx.req, mediaMap.get(row.image_media_id) || null),
    sort: Number(row.sort),
  };
}

async function loadBrandJson(pool, ctx, id) {
  const brands = await loadVehicleBrands(pool, ctx, { onlyWithModels: false });
  const found = brands.find((b) => b.id === id);
  if (!found) throw notFound('车型品牌不存在');
  return found;
}

export function createAdminVehiclesRouter(deps) {
  const { pool, config } = deps;
  const router = express.Router();
  const ctxOf = (req) => ({ pool, config, req });

  router.get(
    '/vehicle-brands',
    asyncHandler(async (req, res) => {
      const brands = await loadVehicleBrands(pool, ctxOf(req));
      res.json({ ok: true, data: brands });
    }),
  );

  router.post(
    '/vehicle-brands',
    asyncHandler(async (req, res) => {
      const body = bodyObject(req);
      const name = readString(body.name, '品牌名称', { max: 32 });
      const nameEn = has(body, 'nameEn') ? readString(body.nameEn, '英文名称', { min: 0, max: 32 }) : '';
      const sort = has(body, 'sort') ? readInt(body.sort, '排序', { min: -100000, max: 100000 }) : 0;
      const now = Date.now();
      const result = await exec(
        pool,
        'INSERT INTO vehicle_brands (name, name_en, sort, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        [name, nameEn, sort, now, now],
      );
      res.json({ ok: true, data: await loadBrandJson(pool, ctxOf(req), Number(result.insertId)) });
    }),
  );

  router.patch(
    '/vehicle-brands/:id',
    asyncHandler(async (req, res) => {
      const id = readIdParam(req);
      const exists = await one(pool, 'SELECT id FROM vehicle_brands WHERE id = ?', [id]);
      if (!exists) throw notFound('车型品牌不存在');
      const body = bodyObject(req);
      const updates = {};
      if (has(body, 'name')) updates.name = readString(body.name, '品牌名称', { max: 32 });
      if (has(body, 'nameEn')) updates.name_en = readString(body.nameEn, '英文名称', { min: 0, max: 32 });
      if (has(body, 'sort')) updates.sort = readInt(body.sort, '排序', { min: -100000, max: 100000 });
      if (Object.keys(updates).length > 0) {
        updates.updated_at = Date.now();
        await exec(
          pool,
          `UPDATE vehicle_brands SET ${Object.keys(updates).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`,
          [...Object.values(updates), id],
        );
      }
      res.json({ ok: true, data: await loadBrandJson(pool, ctxOf(req), id) });
    }),
  );

  router.delete(
    '/vehicle-brands/:id',
    asyncHandler(async (req, res) => {
      const id = readIdParam(req);
      const exists = await one(pool, 'SELECT id FROM vehicle_brands WHERE id = ?', [id]);
      if (!exists) throw notFound('车型品牌不存在');
      await withTransaction(pool, async (conn) => {
        await conn.query('DELETE FROM vehicle_models WHERE brand_id = ?', [id]);
        await conn.query('DELETE FROM vehicle_brands WHERE id = ?', [id]);
      });
      res.json({ ok: true, data: {} });
    }),
  );

  router.post(
    '/vehicle-models',
    asyncHandler(async (req, res) => {
      const body = bodyObject(req);
      if (!has(body, 'brandId')) throw notFound('车型品牌不存在');
      const brandId = readInt(body.brandId, '车型品牌编号', { min: 1 });
      const brand = await one(pool, 'SELECT id FROM vehicle_brands WHERE id = ?', [brandId]);
      if (!brand) throw notFound('车型品牌不存在');
      const name = readString(body.name, '车型名称', { max: 64 });
      const description = has(body, 'description')
        ? readString(body.description, '车型描述', { min: 0, max: 80 })
        : '';
      if (!has(body, 'imageMediaId') || body.imageMediaId === null || body.imageMediaId === '') {
        throw badRequest('请上传车型图片');
      }
      const imageMediaId = readMediaIdOrNull(body.imageMediaId, '车型图片');
      if (!imageMediaId) throw badRequest('请上传车型图片');
      await ensureMediaExists(pool, imageMediaId, '车型图片');
      const sort = has(body, 'sort') ? readInt(body.sort, '排序', { min: -100000, max: 100000 }) : 0;
      const now = Date.now();
      const result = await exec(
        pool,
        `INSERT INTO vehicle_models (brand_id, name, description, image_media_id, sort, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [brandId, name, description, imageMediaId, sort, now, now],
      );
      const row = await one(pool, 'SELECT * FROM vehicle_models WHERE id = ?', [result.insertId]);
      res.json({ ok: true, data: await modelJson(pool, ctxOf(req), row) });
    }),
  );

  router.patch(
    '/vehicle-models/:id',
    asyncHandler(async (req, res) => {
      const id = readIdParam(req, '车型不存在');
      const row = await one(pool, 'SELECT * FROM vehicle_models WHERE id = ?', [id]);
      if (!row) throw notFound('车型不存在');
      const body = bodyObject(req);
      const updates = {};
      if (has(body, 'brandId')) {
        const brandId = readInt(body.brandId, '车型品牌编号', { min: 1 });
        const brand = await one(pool, 'SELECT id FROM vehicle_brands WHERE id = ?', [brandId]);
        if (!brand) throw notFound('车型品牌不存在');
        updates.brand_id = brandId;
      }
      if (has(body, 'name')) updates.name = readString(body.name, '车型名称', { max: 64 });
      if (has(body, 'description')) {
        updates.description = readString(body.description, '车型描述', { min: 0, max: 80 });
      }
      if (has(body, 'imageMediaId')) {
        const mediaId = readMediaIdOrNull(body.imageMediaId, '车型图片');
        if (!mediaId) throw badRequest('请上传车型图片');
        await ensureMediaExists(pool, mediaId, '车型图片');
        updates.image_media_id = mediaId;
      }
      if (has(body, 'sort')) updates.sort = readInt(body.sort, '排序', { min: -100000, max: 100000 });
      if (Object.keys(updates).length > 0) {
        updates.updated_at = Date.now();
        await exec(
          pool,
          `UPDATE vehicle_models SET ${Object.keys(updates).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`,
          [...Object.values(updates), id],
        );
      }
      const fresh = await one(pool, 'SELECT * FROM vehicle_models WHERE id = ?', [id]);
      res.json({ ok: true, data: await modelJson(pool, ctxOf(req), fresh) });
    }),
  );

  router.delete(
    '/vehicle-models/:id',
    asyncHandler(async (req, res) => {
      const id = readIdParam(req, '车型不存在');
      const row = await one(pool, 'SELECT id FROM vehicle_models WHERE id = ?', [id]);
      if (!row) throw notFound('车型不存在');
      await exec(pool, 'DELETE FROM vehicle_models WHERE id = ?', [id]);
      res.json({ ok: true, data: {} });
    }),
  );

  return router;
}
