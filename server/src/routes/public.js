import express from 'express';
import { asyncHandler, badRequest, escapeLike, notFound } from '../util.js';
import { one, q } from '../db.js';
import { fetchMediaMap, serializeMedia } from '../media.js';
import {
  adminStoreJson,
  parseJsonArray,
  productBaseJson,
  productCases,
  productDetailJson,
  productMediaIds,
  storeJson,
} from '../serialize.js';
import { readInt, readPagination, readQueryText } from '../validate.js';

function numericParam(value, label) {
  if (value === undefined || value === null || value === '') return null;
  return readInt(Array.isArray(value) ? value[0] : value, label, { min: 1 });
}

/** 车型品牌（含车型）；onlyWithModels=true 时过滤空品牌 */
export async function loadVehicleBrands(pool, ctx, { onlyWithModels = false } = {}) {
  const brands = await q(pool, 'SELECT * FROM vehicle_brands ORDER BY sort ASC, id ASC');
  if (brands.length === 0) return [];
  const models = await q(
    pool,
    'SELECT * FROM vehicle_models WHERE brand_id IN (?) ORDER BY sort ASC, id ASC',
    [brands.map((b) => b.id)],
  );
  const grouped = new Map();
  for (const model of models) {
    const key = Number(model.brand_id);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(model);
  }
  const mediaMap = await fetchMediaMap(
    pool,
    models.map((m) => m.image_media_id),
  );
  const result = [];
  for (const brand of brands) {
    const list = grouped.get(Number(brand.id)) || [];
    if (onlyWithModels && list.length === 0) continue;
    result.push({
      id: Number(brand.id),
      name: brand.name,
      nameEn: brand.name_en || '',
      sort: Number(brand.sort),
      models: list.map((model) => ({
        id: Number(model.id),
        name: model.name,
        description: model.description || '',
        image: serializeMedia(ctx.config, ctx.req, mediaMap.get(model.image_media_id) || null),
        sort: Number(model.sort),
      })),
    });
  }
  return result;
}

/** 服务类型（含品牌关系）；withSort 供商家端使用 */
export async function loadServiceTypes(pool, ctx, { withSort = false, withProductCount = false } = {}) {
  const types = await q(pool, 'SELECT * FROM service_types ORDER BY sort ASC, id ASC');
  if (types.length === 0) return [];
  const relations = await q(
    pool,
    `SELECT stb.*, pb.name AS brand_name, pb.logo_media_id
       FROM service_type_brands stb
       JOIN product_brands pb ON pb.id = stb.brand_id
      WHERE stb.service_type_id IN (?)
      ORDER BY stb.sort ASC, stb.id ASC`,
    [types.map((t) => t.id)],
  );
  const counts = new Map();
  if (withProductCount) {
    const rows = await q(
      pool,
      'SELECT service_type_id, COUNT(*) AS n FROM products GROUP BY service_type_id',
    );
    for (const row of rows) counts.set(Number(row.service_type_id), Number(row.n));
  }
  const mediaMap = await fetchMediaMap(pool, [
    ...types.map((t) => t.image_media_id),
    ...relations.map((r) => r.logo_media_id),
  ]);
  const grouped = new Map();
  for (const rel of relations) {
    const key = Number(rel.service_type_id);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push({
      id: Number(rel.brand_id),
      name: rel.brand_name,
      logo: serializeMedia(ctx.config, ctx.req, mediaMap.get(rel.logo_media_id) || null),
      recommend: rel.recommend || '',
      sort: Number(rel.sort),
    });
  }
  return types.map((type) => {
    const item = {
      id: Number(type.id),
      name: type.name,
      slogan: type.slogan || '',
      intro: type.intro || '',
      image: serializeMedia(ctx.config, ctx.req, mediaMap.get(type.image_media_id) || null),
    };
    if (withSort) item.sort = Number(type.sort);
    item.brands = grouped.get(Number(type.id)) || [];
    if (withProductCount) item.productCount = counts.get(Number(type.id)) || 0;
    return item;
  });
}

export async function loadStore(pool, ctx) {
  const row = await one(pool, 'SELECT * FROM store WHERE id = 1');
  if (!row) throw notFound('门店信息不存在');
  const mediaMap = await fetchMediaMap(pool, [row.icon_media_id]);
  return { row, icon: mediaMap.get(row.icon_media_id) || null };
}

export function createPublicRouter(deps) {
  const { pool, config } = deps;
  const router = express.Router();
  const ctxOf = (req) => ({ pool, config, req });

  router.get(
    '/bootstrap',
    asyncHandler(async (req, res) => {
      const ctx = ctxOf(req);
      const { row: store, icon } = await loadStore(pool, ctx);
      const [vehicleBrands, serviceTypes] = await Promise.all([
        loadVehicleBrands(pool, ctx, { onlyWithModels: true }),
        loadServiceTypes(pool, ctx),
      ]);
      res.json({
        ok: true,
        data: {
          store: storeJson(ctx, store, icon),
          vehicleBrands: vehicleBrands.map(({ sort, ...rest }) => ({
            ...rest,
            models: rest.models.map(({ sort: modelSort, ...model }) => model),
          })),
          serviceTypes,
        },
      });
    }),
  );

  router.get(
    '/vehicle-brands',
    asyncHandler(async (req, res) => {
      const ctx = ctxOf(req);
      const brands = await loadVehicleBrands(pool, ctx, { onlyWithModels: true });
      res.json({
        ok: true,
        data: brands.map(({ sort, ...rest }) => ({ ...rest, models: rest.models.map(({ sort: s, ...m }) => m) })),
      });
    }),
  );

  router.get(
    '/service-types',
    asyncHandler(async (req, res) => {
      const ctx = ctxOf(req);
      const types = await loadServiceTypes(pool, ctx);
      res.json({ ok: true, data: types });
    }),
  );

  router.get(
    '/service-types/:id',
    asyncHandler(async (req, res) => {
      const id = readInt(req.params.id, '服务类型编号', { min: 1 });
      const ctx = ctxOf(req);
      const types = await loadServiceTypes(pool, ctx);
      const found = types.find((t) => t.id === id);
      if (!found) throw notFound('服务类型不存在');
      res.json({ ok: true, data: found });
    }),
  );

  router.get(
    '/store',
    asyncHandler(async (req, res) => {
      const ctx = ctxOf(req);
      const { row, icon } = await loadStore(pool, ctx);
      res.json({ ok: true, data: storeJson(ctx, row, icon) });
    }),
  );

  router.get(
    '/product-brands',
    asyncHandler(async (req, res) => {
      const ctx = ctxOf(req);
      const vehicleModelId = numericParam(req.query.vehicleModelId, '车型编号');
      const where = ['p.status = 1'];
      const params = [];
      if (vehicleModelId !== null) {
        where.push(`(
          NOT EXISTS (SELECT 1 FROM product_vehicle_models pvm WHERE pvm.product_id = p.id)
          OR EXISTS (
            SELECT 1 FROM product_vehicle_models pvm
             WHERE pvm.product_id = p.id AND pvm.vehicle_model_id = ?
          )
        )`);
        params.push(vehicleModelId);
      }
      const rows = await q(
        pool,
        `SELECT b.*, COUNT(DISTINCT p.id) AS product_count
           FROM product_brands b
           JOIN products p ON p.brand_id = b.id
          WHERE ${where.join(' AND ')}
          GROUP BY b.id
          ORDER BY b.sort ASC, b.id ASC`,
        params,
      );
      const mediaMap = await fetchMediaMap(pool, rows.map((r) => r.logo_media_id));
      res.json({
        ok: true,
        data: rows.map((row) => ({
          id: Number(row.id),
          name: row.name,
          logo: serializeMedia(ctx.config, ctx.req, mediaMap.get(row.logo_media_id) || null),
          productCount: Number(row.product_count),
        })),
      });
    }),
  );

  // 首页合作品牌馆：只返回有启用产品的品牌。
  router.get(
    '/brand-hall',
    asyncHandler(async (req, res) => {
      const ctx = ctxOf(req);
      const rows = await q(
        pool,
        `SELECT b.*, COUNT(DISTINCT p.id) AS product_count,
                COUNT(DISTINCT p.service_type_id) AS service_count
           FROM product_brands b
           JOIN products p ON p.brand_id = b.id AND p.status = 1
          GROUP BY b.id
          ORDER BY b.sort ASC, b.id ASC`,
      );
      const mediaMap = await fetchMediaMap(pool, rows.map((r) => r.logo_media_id));
      res.json({
        ok: true,
        data: {
          items: rows.map((row) => ({
            id: Number(row.id),
            name: row.name,
            logo: serializeMedia(ctx.config, ctx.req, mediaMap.get(row.logo_media_id) || null),
            productCount: Number(row.product_count),
            serviceCount: Number(row.service_count),
          })),
        },
      });
    }),
  );

  // 品牌详情：只返回该品牌有启用产品的服务类型，recommend 为品牌×服务推荐语。
  router.get(
    '/brands/:id/services',
    asyncHandler(async (req, res) => {
      const ctx = ctxOf(req);
      const brandId = readInt(req.params.id, '品牌编号', { min: 1 });
      const brand = await one(pool, 'SELECT * FROM product_brands WHERE id = ?', [brandId]);
      if (!brand) throw notFound('品牌不存在');
      const rows = await q(
        pool,
        `SELECT st.*, stb.recommend AS brand_recommend, stb.sort AS relation_sort,
                (SELECT COUNT(*) FROM products p
                  WHERE p.service_type_id = st.id AND p.brand_id = ? AND p.status = 1) AS product_count
           FROM service_type_brands stb
           JOIN service_types st ON st.id = stb.service_type_id
          WHERE stb.brand_id = ?
            AND EXISTS (SELECT 1 FROM products p
                         WHERE p.service_type_id = st.id AND p.brand_id = ? AND p.status = 1)
          ORDER BY stb.sort ASC, st.sort ASC, st.id ASC`,
        [brandId, brandId, brandId],
      );
      const mediaMap = await fetchMediaMap(pool, [
        brand.logo_media_id,
        ...rows.map((row) => row.image_media_id),
      ]);
      res.json({
        ok: true,
        data: {
          brand: {
            id: Number(brand.id),
            name: brand.name,
            logo: serializeMedia(ctx.config, ctx.req, mediaMap.get(brand.logo_media_id) || null),
          },
          items: rows.map((row) => ({
            id: Number(row.id),
            name: row.name,
            slogan: row.slogan || '',
            intro: row.intro || '',
            image: serializeMedia(ctx.config, ctx.req, mediaMap.get(row.image_media_id) || null),
            recommend: row.brand_recommend || '',
            productCount: Number(row.product_count),
          })),
        },
      });
    }),
  );

  router.get(
    '/products',
    asyncHandler(async (req, res) => {
      const ctx = ctxOf(req);
      const brandId = numericParam(req.query.brandId, '品牌编号');
      const serviceTypeId = numericParam(req.query.serviceTypeId, '服务类型编号');
      const vehicleModelId = numericParam(req.query.vehicleModelId, '车型编号');
      const keyword = readQueryText(req.query.keyword, '搜索关键词');
      const { page, pageSize, offset } = readPagination(req.query);

      const where = ['p.status = 1'];
      const params = [];
      if (brandId !== null) {
        where.push('p.brand_id = ?');
        params.push(brandId);
      }
      if (serviceTypeId !== null) {
        where.push('p.service_type_id = ?');
        params.push(serviceTypeId);
      }
      if (vehicleModelId !== null) {
        where.push(`(
          NOT EXISTS (SELECT 1 FROM product_vehicle_models pvm WHERE pvm.product_id = p.id)
          OR EXISTS (
            SELECT 1 FROM product_vehicle_models pvm
             WHERE pvm.product_id = p.id AND pvm.vehicle_model_id = ?
          )
        )`);
        params.push(vehicleModelId);
      }
      if (keyword) {
        where.push(
          '(p.name LIKE ? ESCAPE "\\\\" OR p.recommend LIKE ? ESCAPE "\\\\" OR b.name LIKE ? ESCAPE "\\\\" OR st.name LIKE ? ESCAPE "\\\\")',
        );
        const like = `%${escapeLike(keyword)}%`;
        params.push(like, like, like, like);
      }
      const whereSql = `WHERE ${where.join(' AND ')}`;

      const totalRow = await one(
        pool,
        `SELECT COUNT(*) AS n
           FROM products p
           JOIN service_types st ON st.id = p.service_type_id
           JOIN product_brands b ON b.id = p.brand_id
           ${whereSql}`,
        params,
      );
      const rows = await q(
        pool,
        `SELECT p.*, st.name AS service_type_name, b.name AS brand_name, b.logo_media_id AS brand_logo_media_id
           FROM products p
           JOIN service_types st ON st.id = p.service_type_id
           JOIN product_brands b ON b.id = p.brand_id
           ${whereSql}
          ORDER BY p.price ASC, p.sort ASC, p.id ASC
          LIMIT ? OFFSET ?`,
        [...params, pageSize, offset],
      );
      const mediaMap = await fetchMediaMap(pool, [
        ...rows.map((r) => r.brand_logo_media_id),
        ...rows.flatMap((r) => productCases(parseJsonArray(r.cases_json)).map((c) => c.mediaId)),
      ]);
      res.json({
        ok: true,
        data: {
          items: rows.map((row) => productBaseJson(ctx, row, mediaMap)),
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
      if (!/^\d{1,15}$/.test(String(req.params.id))) throw notFound('产品不存在');
      const id = Number(req.params.id);
      const ctx = ctxOf(req);
      const row = await one(
        pool,
        `SELECT p.*, st.name AS service_type_name, b.name AS brand_name, b.logo_media_id AS brand_logo_media_id
           FROM products p
           JOIN service_types st ON st.id = p.service_type_id
           JOIN product_brands b ON b.id = p.brand_id
          WHERE p.id = ? AND p.status = 1`,
        [id],
      );
      if (!row) throw notFound('产品不存在');
      const mediaMap = await fetchMediaMap(pool, productMediaIds(row));
      res.json({ ok: true, data: productDetailJson(ctx, row, mediaMap) });
    }),
  );

  return router;
}
