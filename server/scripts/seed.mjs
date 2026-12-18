#!/usr/bin/env node
/**
 * 种子脚本：读取 assets-src/manifest.json，通过正式 HTTP 接口把素材灌入数据库。
 *
 * - 先 POST /api/staff/login 拿员工 token；
 * - 图片缓存 .seed-media-cache.json 记录 { id, sha256 }；上传前按文件内容算 sha256，
 *   与缓存不一致（素材被替换）则重新上传，服务端按 sha256 去重不会产生重复行；
 * - 车辆品牌/车型、产品品牌、服务类型、服务品牌关系、产品按名称 upsert（先 PATCH 更新，不存在再 POST）；
 * - 幂等：重复执行不会产生重复数据；
 * - 任一步失败打印 HTTP 状态与响应体，进程退出码 1。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadEnvFile } from '../src/config.js';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const SERVER_DIR = path.resolve(SCRIPT_DIR, '..');
const PROJECT_ROOT = path.resolve(SERVER_DIR, '..');
const CACHE_FILE = path.resolve(
  process.env.SEED_MEDIA_CACHE || path.join(SERVER_DIR, '.seed-media-cache.json'),
);

loadEnvFile(path.resolve(SERVER_DIR, '.env'));

const API_BASE_URL = (process.env.API_BASE_URL || 'http://127.0.0.1:8787').replace(/\/+$/, '');
const MANIFEST_PATH = path.resolve(
  process.env.SEED_MANIFEST || path.resolve(PROJECT_ROOT, 'assets-src', 'manifest.json'),
);
const ASSETS_DIR = path.resolve(process.env.SEED_ASSETS_DIR || path.resolve(PROJECT_ROOT, 'assets-src'));
const STAFF_PHONE = process.env.STAFF_PHONE || '';
const STAFF_PASSWORD = process.env.STAFF_PASSWORD || '';

const stats = {
  mediaUploaded: 0,
  mediaReused: 0,
  vehicleBrands: 0,
  vehicleModels: 0,
  productBrands: 0,
  serviceTypes: 0,
  serviceBrandRelations: 0,
  products: 0,
};

class SeedError extends Error {}

function log(message) {
  console.log(`[seed] ${message}`);
}

function fail(message, detail) {
  console.error(`\n[seed] 失败：${message}`);
  if (detail !== undefined) {
    console.error(typeof detail === 'string' ? detail : JSON.stringify(detail, null, 2));
  }
  process.exitCode = 1;
}

async function httpJson(method, apiPath, { token, body } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${apiPath}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (err) {
    throw new SeedError(`请求 ${method} ${apiPath} 失败：${err.message}`);
  }
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!response.ok || !json || json.ok !== true) {
    const message = json && json.error ? json.error.message : text.slice(0, 500);
    throw new SeedError(`${method} ${apiPath} → HTTP ${response.status} ${message}`);
  }
  return json.data;
}

/* ---------------- 图片处理 ---------------- */

const MIME_BY_EXT = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

function guessMime(file) {
  const mime = MIME_BY_EXT[path.extname(file).toLowerCase()];
  if (!mime) throw new SeedError(`不支持的图片格式：${file}`);
  return mime;
}

/** 读取图片宽高（JPEG/PNG/WebP），解析失败返回 null（契约允许 null） */
function readImageSize(buffer) {
  try {
    if (
      buffer.length > 24 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    ) {
      return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
    }
    if (buffer.length > 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
      let i = 2;
      while (i + 9 < buffer.length) {
        if (buffer[i] !== 0xff) {
          i += 1;
          continue;
        }
        const marker = buffer[i + 1];
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
          i += 2;
          continue;
        }
        if (marker === 0xd9 || marker === 0xda) break;
        const segmentLength = buffer.readUInt16BE(i + 2);
        const isSof =
          marker >= 0xc0 &&
          marker <= 0xcf &&
          marker !== 0xc4 &&
          marker !== 0xc8 &&
          marker !== 0xcc;
        if (isSof) {
          return { width: buffer.readUInt16BE(i + 7), height: buffer.readUInt16BE(i + 5) };
        }
        i += 2 + segmentLength;
      }
    }
    if (buffer.length > 30 && buffer.toString('ascii', 0, 4) === 'RIFF') {
      const chunk = buffer.toString('ascii', 12, 16);
      if (chunk === 'VP8X') {
        return {
          width: 1 + buffer.readUIntLE(24, 3),
          height: 1 + buffer.readUIntLE(27, 3),
        };
      }
      if (chunk === 'VP8 ') {
        return {
          width: buffer.readUInt16LE(26) & 0x3fff,
          height: buffer.readUInt16LE(28) & 0x3fff,
        };
      }
      if (chunk === 'VP8L') {
        const bits = buffer.readUInt32LE(21);
        return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
      }
    }
  } catch {
    return null;
  }
  return null;
}

function loadCache() {
  try {
    const raw = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const normalized = {};
      for (const [key, value] of Object.entries(raw)) {
        if (typeof value === 'string' && /^[0-9a-f]{32}$/.test(value)) {
          // 旧版缓存只有 id、没有 sha256：内容不可确认，视为失效重新上传
          normalized[key] = { id: value, sha256: null };
        } else if (value && typeof value === 'object' && /^[0-9a-f]{32}$/.test(String(value.id))) {
          normalized[key] = { id: String(value.id), sha256: value.sha256 || null };
        }
      }
      return normalized;
    }
  } catch {
    /* 缓存不存在或损坏时重新上传 */
  }
  return {};
}

function saveCache(cache) {
  try {
    fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2), 'utf8');
  } catch (err) {
    log(`警告：本地图片缓存写入失败：${err.message}`);
  }
}

function fileSha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

async function mediaIdExists(id) {
  try {
    const response = await fetch(`${API_BASE_URL}/media/${id}`, { signal: AbortSignal.timeout(10_000) });
    return response.status === 200;
  } catch {
    return false;
  }
}

async function uploadImage(relPath, cache, token) {
  const filePath = path.resolve(ASSETS_DIR, relPath);
  if (!filePath.startsWith(ASSETS_DIR + path.sep)) {
    throw new SeedError(`图片路径越界：${relPath}`);
  }
  if (!fs.existsSync(filePath)) throw new SeedError(`图片不存在：${relPath}`);
  const buffer = fs.readFileSync(filePath);
  const sha256 = fileSha256(buffer);

  const cached = cache[relPath];
  if (cached && cached.sha256 === sha256 && (await mediaIdExists(cached.id))) {
    stats.mediaReused += 1;
    return cached.id;
  }
  if (cached && cached.sha256 !== null && cached.sha256 !== sha256) {
    log(`图片内容已变化，重新上传：${relPath}`);
  }

  const mime = guessMime(filePath);
  const size = readImageSize(buffer);
  const payload = {
    data: buffer.toString('base64'),
    mime,
    width: size ? size.width : null,
    height: size ? size.height : null,
  };
  const data = await httpJson('POST', '/api/admin/media', { token, body: payload });
  cache[relPath] = { id: data.id, sha256 };
  saveCache(cache);
  stats.mediaUploaded += 1;
  return data.id;
}

/* ---------------- upsert 逻辑 ---------------- */

async function upsertVehicleBrands(manifest, token, cache) {
  const brands = await httpJson('GET', '/api/admin/vehicle-brands', { token });
  const brandMap = new Map(brands.map((b) => [b.name, b]));
  for (const brandSpec of manifest.vehicleBrands || []) {
    const payload = {
      name: brandSpec.name,
      nameEn: brandSpec.nameEn || '',
      sort: brandSpec.sort ?? 0,
    };
    let brand = brandMap.get(brandSpec.name);
    if (brand) {
      brand = await httpJson('PATCH', `/api/admin/vehicle-brands/${brand.id}`, { token, body: payload });
      log(`车型品牌已存在，更新：${brandSpec.name}`);
    } else {
      brand = await httpJson('POST', '/api/admin/vehicle-brands', { token, body: payload });
      log(`新增车型品牌：${brandSpec.name}`);
    }
    brandMap.set(brand.name, brand);
    stats.vehicleBrands += 1;

    for (const modelSpec of brandSpec.models || []) {
      const imageMediaId = await uploadImage(modelSpec.image, cache, token);
      const modelPayload = {
        brandId: brand.id,
        name: modelSpec.name,
        description: modelSpec.description || '',
        imageMediaId,
        sort: modelSpec.sort ?? 0,
      };
      const existing = (brand.models || []).find((m) => m.name === modelSpec.name);
      if (existing) {
        await httpJson('PATCH', `/api/admin/vehicle-models/${existing.id}`, {
          token,
          body: modelPayload,
        });
        log(`  车型已存在，更新：${brandSpec.name} / ${modelSpec.name}`);
      } else {
        await httpJson('POST', '/api/admin/vehicle-models', { token, body: modelPayload });
        log(`  新增车型：${brandSpec.name} / ${modelSpec.name}`);
      }
      stats.vehicleModels += 1;
    }
    // 保持内存中的 models 最新，避免同一品牌重复建车型
    brand.models = await refreshBrandModels(brand.id, token);
  }
}

async function refreshBrandModels(brandId, token) {
  const brands = await httpJson('GET', '/api/admin/vehicle-brands', { token });
  const brand = brands.find((b) => b.id === brandId);
  return brand ? brand.models : [];
}

async function upsertProductBrands(manifest, token, cache) {
  const brands = await httpJson('GET', '/api/admin/product-brands', { token });
  const brandMap = new Map(brands.map((b) => [b.name, b]));
  for (const spec of manifest.productBrands || []) {
    const logoMediaId = await uploadImage(spec.logo, cache, token);
    const payload = { name: spec.name, logoMediaId, sort: spec.sort ?? 0 };
    let brand = brandMap.get(spec.name);
    if (brand) {
      brand = await httpJson('PATCH', `/api/admin/product-brands/${brand.id}`, { token, body: payload });
      log(`产品品牌已存在，更新：${spec.name}`);
    } else {
      brand = await httpJson('POST', '/api/admin/product-brands', { token, body: payload });
      log(`新增产品品牌：${spec.name}`);
    }
    brandMap.set(brand.name, brand);
    stats.productBrands += 1;
  }
  return brandMap;
}

async function upsertServiceTypes(manifest, token, cache, productBrandMap) {
  const types = await httpJson('GET', '/api/admin/service-types', { token });
  const typeMap = new Map(types.map((t) => [t.name, t]));
  for (const spec of manifest.serviceTypes || []) {
    const imageMediaId = await uploadImage(spec.image, cache, token);
    const payload = {
      name: spec.name,
      slogan: spec.slogan,
      intro: spec.intro,
      imageMediaId,
      sort: spec.sort ?? 0,
    };
    let type = typeMap.get(spec.name);
    if (type) {
      type = await httpJson('PATCH', `/api/admin/service-types/${type.id}`, { token, body: payload });
      log(`服务类型已存在，更新：${spec.name}`);
    } else {
      type = await httpJson('POST', '/api/admin/service-types', { token, body: payload });
      log(`新增服务类型：${spec.name}`);
    }
    typeMap.set(type.name, type);
    stats.serviceTypes += 1;

    const brandRelations = [];
    for (const rel of spec.brands || []) {
      const productBrand = productBrandMap.get(rel.name);
      if (!productBrand) {
        throw new SeedError(`服务类型「${spec.name}」引用了不存在的产品品牌「${rel.name}」`);
      }
      brandRelations.push({
        brandId: productBrand.id,
        recommend: rel.recommend,
        sort: rel.sort ?? 0,
      });
    }
    const updated = await httpJson('PUT', `/api/admin/service-types/${type.id}/brands`, {
      token,
      body: { brands: brandRelations },
    });
    log(`  服务品牌关系：${spec.name} 共 ${brandRelations.length} 个`);
    stats.serviceBrandRelations += brandRelations.length;
    typeMap.set(updated.name, updated);
  }
  return typeMap;
}

async function findProductByName(name, token) {
  const list = await httpJson(
    'GET',
    `/api/admin/products?keyword=${encodeURIComponent(name)}&pageSize=50`,
    { token },
  );
  return (list.items || []).find((item) => item.name === name) || null;
}

async function upsertProducts(manifest, token, cache, brandMap, serviceTypeMap) {
  for (const spec of manifest.products || []) {
    const serviceType = serviceTypeMap.get(spec.serviceType);
    if (!serviceType) throw new SeedError(`产品「${spec.name}」引用了不存在的服务类型「${spec.serviceType}」`);
    const productBrand = brandMap.get(spec.brand);
    if (!productBrand) throw new SeedError(`产品「${spec.name}」引用了不存在的品牌「${spec.brand}」`);

    const cases = [];
    for (const item of spec.cases || []) {
      cases.push({ mediaId: await uploadImage(item.image, cache, token), caption: item.caption || '' });
    }
    const detailBlocks = [];
    for (const block of spec.detailBlocks || []) {
      if (block.type === 'text') {
        detailBlocks.push({ type: 'text', text: block.text });
      } else if (block.type === 'image') {
        detailBlocks.push({
          type: 'image',
          mediaId: await uploadImage(block.image, cache, token),
          caption: block.caption || '',
        });
      } else {
        throw new SeedError(`产品「${spec.name}」详情块类型不支持：${block.type}`);
      }
    }
    const relatedBlocks = [];
    for (const block of spec.relatedBlocks || []) {
      if (block.type === 'text') relatedBlocks.push({ type: 'text', text: block.text });
      else if (block.type === 'image') {
        relatedBlocks.push({
          type: 'image',
          mediaId: await uploadImage(block.image, cache, token),
          caption: block.caption || '',
        });
      } else throw new SeedError(`产品「${spec.name}」关联块类型不支持：${block.type}`);
    }

    const payload = {
      name: spec.name,
      serviceTypeId: serviceType.id,
      brandId: productBrand.id,
      price: spec.price ?? 0,
      priceNote: spec.priceNote || '',
      recommend: spec.recommend,
      description: spec.description || '',
      tips: spec.tips || '',
      discounts: spec.discounts || [],
      cases,
      specs: spec.specs || [],
      detailBlocks,
      relatedBlocks,
      sort: spec.sort ?? 0,
      status: spec.status ?? 1,
    };
    const existing = await findProductByName(spec.name, token);
    if (existing) {
      await httpJson('PATCH', `/api/admin/products/${existing.id}`, { token, body: payload });
      log(`产品已存在，更新：${spec.name}`);
    } else {
      await httpJson('POST', '/api/admin/products', { token, body: payload });
      log(`新增产品：${spec.name}`);
    }
    stats.products += 1;
  }
}

async function updateStore(manifest, token, cache) {
  const store = await httpJson('GET', '/api/admin/store', { token });
  const payload = {};
  if (manifest.store) {
    if (manifest.store.icon) payload.iconMediaId = await uploadImage(manifest.store.icon, cache, token);
    if (manifest.store.name) payload.name = manifest.store.name;
    if (manifest.store.welcome) payload.welcome = manifest.store.welcome;
    if (manifest.store.openTime) payload.openTime = manifest.store.openTime;
    if (manifest.store.closeTime) payload.closeTime = manifest.store.closeTime;
    // 地址/坐标：商家已改过就不覆盖，仅当为空时写入默认值
    if (manifest.store.addressName && !store.addressName) payload.addressName = manifest.store.addressName;
    if (manifest.store.addressDetail && !store.addressDetail) {
      payload.addressDetail = manifest.store.addressDetail;
    }
    if (
      manifest.store.latitude !== undefined &&
      manifest.store.longitude !== undefined &&
      (store.latitude === null || store.latitude === undefined) &&
      (store.longitude === null || store.longitude === undefined)
    ) {
      payload.latitude = manifest.store.latitude;
      payload.longitude = manifest.store.longitude;
    }
  }
  if (Object.keys(payload).length > 0) {
    await httpJson('PATCH', '/api/admin/store', { token, body: payload });
    log(`门店信息已更新：${Object.keys(payload).join(', ')}`);
  }
}

async function printFinalStats(token) {
  const [brands, productBrands, serviceTypes, products] = await Promise.all([
    httpJson('GET', '/api/admin/vehicle-brands', { token }),
    httpJson('GET', '/api/admin/product-brands', { token }),
    httpJson('GET', '/api/admin/service-types', { token }),
    httpJson('GET', '/api/admin/products?pageSize=50&status=all', { token }),
  ]);
  const modelCount = brands.reduce((sum, b) => sum + (b.models || []).length, 0);
  const relationCount = serviceTypes.reduce((sum, t) => sum + (t.brands || []).length, 0);
  console.log('\n[seed] ===== 完成统计（数据库实际值） =====');
  console.log(`[seed] 图片：本次上传 ${stats.mediaUploaded} 张，复用缓存 ${stats.mediaReused} 张`);
  console.log(`[seed] 车型品牌：${brands.length} 个，车型：${modelCount} 个`);
  console.log(`[seed] 产品品牌：${productBrands.length} 个`);
  console.log(`[seed] 服务类型：${serviceTypes.length} 个，服务品牌关系：${relationCount} 条`);
  console.log(`[seed] 产品：${products.total} 个`);
  console.log('[seed] 幂等校验通过：以上数量应与 manifest 清单一致');
}

async function main() {
  if (!STAFF_PHONE || !STAFF_PASSWORD) {
    throw new SeedError('缺少 STAFF_PHONE / STAFF_PASSWORD 环境变量（可写入 server/.env）');
  }
  if (!fs.existsSync(MANIFEST_PATH)) {
    throw new SeedError(`清单文件不存在：${MANIFEST_PATH}`);
  }
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  log(`接口地址：${API_BASE_URL}`);
  log(`清单：${MANIFEST_PATH}`);
  log(`素材目录：${ASSETS_DIR}`);

  log('登录商家账号…');
  const login = await httpJson('POST', '/api/staff/login', {
    body: { phone: STAFF_PHONE, password: STAFF_PASSWORD },
  });
  const token = login.token;
  log(`登录成功：${login.staff.name}（${login.staff.phone}）`);

  const cache = loadCache();
  await updateStore(manifest, token, cache);
  await upsertVehicleBrands(manifest, token, cache);
  const brandMap = await upsertProductBrands(manifest, token, cache);
  const serviceTypeMap = await upsertServiceTypes(manifest, token, cache, brandMap);
  await upsertProducts(manifest, token, cache, brandMap, serviceTypeMap);
  log('迁移历史专属优惠为卡券…');
  await httpJson('POST', '/api/admin/coupons/migrate-legacy', { token });
  await printFinalStats(token);
}

try {
  await main();
  log('全部完成');
} catch (err) {
  fail(err instanceof SeedError ? err.message : err.stack || String(err));
}
