import express from 'express';
import { asyncHandler, badRequest, escapeLike, notFound } from '../../util.js';
import { exec, one, q } from '../../db.js';
import { fetchMediaMap } from '../../media.js';
import {
  adminProductDetailJson,
  parseJsonArray,
  productBaseJson,
  productCases,
  productMediaIds,
} from '../../serialize.js';
import {
  bodyObject,
  collectBlockMediaIds,
  collectCaseMediaIds,
  ensureMediaIdsExist,
  has,
  normalizeBlocks,
  normalizeCases,
  normalizeDiscounts,
  normalizeSpecs,
  readBooleanInt,
  readInt,
  readPagination,
  readQueryText,
  readString,
} from '../../validate.js';

const PRODUCT_SELECT = `
  SELECT p.*, st.name AS service_type_name, b.name AS brand_name, b.logo_media_id AS brand_logo_media_id
    FROM products p
    JOIN service_types st ON st.id = p.service_type_id
    JOIN product_brands b ON b.id = p.brand_id`;

function readIdParam(req) {
  if (!/^\d{1,15}$/.test(String(req.params.id))) throw notFound('产品不存在');
  return Number(req.params.id);
}

async function loadProductRow(pool, id) {
  const row = await one(pool, `${PRODUCT_SELECT} WHERE p.id = ?`, [id]);
  if (!row) throw notFound('产品不存在');
  return row;
}

async function productDetail(pool, ctx, id) {
  const row = await loadProductRow(pool, id);
  const mediaMap = await fetchMediaMap(pool, productMediaIds(row));
  const data = adminProductDetailJson(ctx, row, mediaMap);
  const modelRows = await q(
    pool,
    'SELECT vehicle_model_id FROM product_vehicle_models WHERE product_id = ? ORDER BY vehicle_model_id ASC',
    [id],
  );
  data.applicableVehicleModelIds = modelRows.map((item) => Number(item.vehicle_model_id));
  return data;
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

async function replaceProductVehicleModels(pool, productId, modelIds) {
  await pool.query('DELETE FROM product_vehicle_models WHERE product_id = ?', [productId]);
  if (!modelIds.length) return;
  const rows = await q(pool, 'SELECT id FROM vehicle_models WHERE id IN (?)', [modelIds]);
  if (rows.length !== modelIds.length) throw badRequest('存在无效的适用车型');
  for (const modelId of modelIds) {
    await pool.query(
      'INSERT IGNORE INTO product_vehicle_models (product_id, vehicle_model_id) VALUES (?, ?)',
      [productId, modelId],
    );
  }
}


/** 校验并规范化产品字段；partial=true 时只处理请求中出现的字段 */
async function buildProductFields(pool, body, { partial }) {
  const updates = {};

  if (has(body, 'name')) {
    updates.name = readString(body.name, '产品名称', { max: 60 });
  } else if (!partial) {
    throw badRequest('请填写产品名称');
  }

  if (has(body, 'serviceTypeId')) {
    updates.service_type_id = readInt(body.serviceTypeId, '服务类型编号', { min: 1 });
  } else if (!partial) {
    throw badRequest('请选择服务类型');
  }
  if (has(body, 'brandId')) {
    updates.brand_id = readInt(body.brandId, '品牌编号', { min: 1 });
  } else if (!partial) {
    throw badRequest('请选择品牌');
  }
  if (updates.service_type_id !== undefined || updates.brand_id !== undefined) {
    if (updates.service_type_id !== undefined) {
      const serviceType = await one(pool, 'SELECT id FROM service_types WHERE id = ?', [
        updates.service_type_id,
      ]);
      if (!serviceType) throw badRequest('服务类型不存在');
    }
    if (updates.brand_id !== undefined) {
      const brand = await one(pool, 'SELECT id FROM product_brands WHERE id = ?', [updates.brand_id]);
      if (!brand) throw badRequest('品牌不存在');
    }
  }

  if (has(body, 'price')) updates.price = readInt(body.price, '产品价格', { min: 0, max: 10000000 });
  else if (!partial) updates.price = 0;

  if (has(body, 'priceNote')) updates.price_note = readString(body.priceNote, '价格说明', { min: 0, max: 16 });
  else if (!partial) updates.price_note = '';

  if (has(body, 'recommend')) updates.recommend = readString(body.recommend, '推荐语', { max: 120 });
  else if (!partial) throw badRequest('请填写推荐语');

  if (has(body, 'description')) {
    updates.description = readString(body.description, '产品描述', { min: 0, max: 2000 });
  } else if (!partial) updates.description = '';

  if (has(body, 'tips')) {
    updates.tips = readString(body.tips, '温馨提示', { min: 0, max: 2000 });
  } else if (!partial) updates.tips = '';

  if (has(body, 'sort')) updates.sort = readInt(body.sort, '排序', { min: -100000, max: 100000 });
  else if (!partial) updates.sort = 0;

  if (has(body, 'status')) updates.status = readBooleanInt(body.status, '上架状态');
  else if (!partial) updates.status = 1;

  const mediaIds = [];

  if (has(body, 'discounts')) {
    updates.discounts_json = JSON.stringify(normalizeDiscounts(body.discounts));
  } else if (!partial) {
    updates.discounts_json = '[]';
  }

  if (has(body, 'cases')) {
    const cases = normalizeCases(body.cases, { required: true });
    mediaIds.push(...collectCaseMediaIds(cases));
    updates.cases_json = JSON.stringify(cases);
  } else if (!partial) {
    throw badRequest('请至少上传一张施工案例图');
  }

  if (has(body, 'specs')) {
    updates.specs_json = JSON.stringify(normalizeSpecs(body.specs));
  } else if (!partial) {
    updates.specs_json = '[]';
  }

  if (has(body, 'detailBlocks')) {
    const blocks = normalizeBlocks(body.detailBlocks, '产品详情');
    mediaIds.push(...collectBlockMediaIds(blocks));
    updates.detail_json = JSON.stringify(blocks);
  } else if (!partial) {
    updates.detail_json = '[]';
  }

  if (has(body, 'relatedBlocks')) {
    const blocks = normalizeBlocks(body.relatedBlocks, '关联推荐');
    mediaIds.push(...collectBlockMediaIds(blocks));
    updates.related_json = JSON.stringify(blocks);
  } else if (!partial) {
    updates.related_json = '[]';
  }

  let vehicleModelIds = null;
  if (has(body, 'applicableVehicleModelIds')) {
    vehicleModelIds = readIdArray(body.applicableVehicleModelIds, '适用车型');
  }

  await ensureMediaIdsExist(pool, mediaIds);
  return { fields: updates, vehicleModelIds };
}

export function createAdminProductsRouter(deps) {
  const { pool, config } = deps;
  const router = express.Router();
  const ctxOf = (req) => ({ pool, config, req });

  router.get(
    '/products',
    asyncHandler(async (req, res) => {
      const keyword = readQueryText(req.query.keyword, '搜索关键词', 60);
      const serviceTypeIdRaw = req.query.serviceTypeId;
      const brandIdRaw = req.query.brandId;
      const serviceTypeId =
        serviceTypeIdRaw === undefined || serviceTypeIdRaw === ''
          ? null
          : readInt(Array.isArray(serviceTypeIdRaw) ? serviceTypeIdRaw[0] : serviceTypeIdRaw, '服务类型编号', { min: 1 });
      const brandId =
        brandIdRaw === undefined || brandIdRaw === ''
          ? null
          : readInt(Array.isArray(brandIdRaw) ? brandIdRaw[0] : brandIdRaw, '品牌编号', { min: 1 });
      const statusRaw = req.query.status === undefined || req.query.status === '' ? 'all' : String(req.query.status);
      let statusFilter = null;
      if (statusRaw !== 'all') {
        if (statusRaw !== '0' && statusRaw !== '1') throw badRequest('上架状态不正确');
        statusFilter = Number(statusRaw);
      }
      const { page, pageSize, offset } = readPagination(req.query);

      const where = [];
      const params = [];
      if (keyword) {
        const like = `%${escapeLike(keyword)}%`;
        where.push(`(p.name LIKE ? ESCAPE '\\\\' OR p.recommend LIKE ? ESCAPE '\\\\')`);
        params.push(like, like);
      }
      if (serviceTypeId !== null) {
        where.push('p.service_type_id = ?');
        params.push(serviceTypeId);
      }
      if (brandId !== null) {
        where.push('p.brand_id = ?');
        params.push(brandId);
      }
      if (statusFilter !== null) {
        where.push('p.status = ?');
        params.push(statusFilter);
      }
      const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

      const totalRow = await one(pool, `SELECT COUNT(*) AS n FROM products p ${whereSql}`, params);
      const rows = await q(
        pool,
        `${PRODUCT_SELECT} ${whereSql} ORDER BY p.sort ASC, p.id ASC LIMIT ? OFFSET ?`,
        [...params, pageSize, offset],
      );
      const ctx = ctxOf(req);
      const mediaMap = await fetchMediaMap(pool, [
        ...rows.map((r) => r.brand_logo_media_id),
        ...rows.flatMap((r) => productCases(parseJsonArray(r.cases_json)).map((c) => c.mediaId)),
      ]);
      res.json({
        ok: true,
        data: {
          items: rows.map((row) => ({
            ...productBaseJson(ctx, row, mediaMap),
            status: Number(row.status),
            updatedAt: row.updated_at ? new Date(Number(row.updated_at)).toISOString() : null,
          })),
          total: Number(totalRow.n),
          page,
          pageSize,
        },
      });
    }),
  );

  router.get(
    '/products/:id',
    asyncHandler(async (req, res) => {
      res.json({ ok: true, data: await productDetail(pool, ctxOf(req), readIdParam(req)) });
    }),
  );

  router.post(
    '/products',
    asyncHandler(async (req, res) => {
      const body = bodyObject(req);
      const { fields, vehicleModelIds } = await buildProductFields(pool, body, { partial: false });
      const now = Date.now();
      const result = await exec(
        pool,
        `INSERT INTO products
           (service_type_id, brand_id, name, price, price_note, recommend, description, tips,
            discounts_json, cases_json, specs_json, detail_json, related_json, sort, status,
            created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          fields.service_type_id,
          fields.brand_id,
          fields.name,
          fields.price,
          fields.price_note,
          fields.recommend,
          fields.description,
          fields.tips,
          fields.discounts_json,
          fields.cases_json,
          fields.specs_json,
          fields.detail_json,
          fields.related_json,
          fields.sort,
          fields.status,
          now,
          now,
        ],
      );
      const productId = Number(result.insertId);
      if (vehicleModelIds && vehicleModelIds.length) {
        await replaceProductVehicleModels(pool, productId, vehicleModelIds);
      }
      res.json({ ok: true, data: await productDetail(pool, ctxOf(req), productId) });
    }),
  );

  router.patch(
    '/products/:id',
    asyncHandler(async (req, res) => {
      const id = readIdParam(req);
      await loadProductRow(pool, id);
      const body = bodyObject(req);
      const { fields: updates, vehicleModelIds } = await buildProductFields(pool, body, { partial: true });
      if (Object.keys(updates).length > 0) {
        updates.updated_at = Date.now();
        await exec(
          pool,
          `UPDATE products SET ${Object.keys(updates).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`,
          [...Object.values(updates), id],
        );
      }
      if (vehicleModelIds !== null) {
        await replaceProductVehicleModels(pool, id, vehicleModelIds);
      }
      res.json({ ok: true, data: await productDetail(pool, ctxOf(req), id) });
    }),
  );

  router.patch(
    '/products/:id/status',
    asyncHandler(async (req, res) => {
      const id = readIdParam(req);
      await loadProductRow(pool, id);
      const body = bodyObject(req);
      const status = readBooleanInt(body.status, '上架状态');
      await exec(pool, 'UPDATE products SET status = ?, updated_at = ? WHERE id = ?', [
        status,
        Date.now(),
        id,
      ]);
      res.json({ ok: true, data: await productDetail(pool, ctxOf(req), id) });
    }),
  );

  router.delete(
    '/products/:id',
    asyncHandler(async (req, res) => {
      const id = readIdParam(req);
      await loadProductRow(pool, id);
      await exec(pool, 'DELETE FROM products WHERE id = ?', [id]);
      res.json({ ok: true, data: {} });
    }),
  );

  return router;
}
