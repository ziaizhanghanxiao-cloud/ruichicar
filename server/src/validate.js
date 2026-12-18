import {
  badRequest,
  charLength,
  isPlainObject,
  trimText,
} from './util.js';
import { one, q } from './db.js';

/** 取 JSON 请求体；非法结构统一 400 */export function bodyObject(req) {
  const body = req.body;
  if (body === undefined || body === null) return {};
  if (!isPlainObject(body)) throw badRequest('请求格式不正确');
  return body;
}

export function has(body, key) {
  return Object.prototype.hasOwnProperty.call(body, key) && body[key] !== undefined;
}

/** 必填字符串（去首尾空格后计数） */
export function readString(value, label, { min = 1, max = Infinity, emptyMessage } = {}) {
  if (typeof value !== 'string') {
    throw badRequest(min > 0 ? (emptyMessage || `请填写${label}`) : `${label}格式不正确`);
  }
  const v = value.trim();
  const len = charLength(v);
  if (len < min) throw badRequest(emptyMessage || `请填写${label}`);
  if (len > max) throw badRequest(`${label}不能超过 ${max} 个字符`);
  return v;
}

export function readNullableString(value, label, opts = {}) {
  if (value === null) return null;
  return readString(value, label, opts);
}

/** 非负/范围整数，允许纯数字字符串（兼容小程序 picker） */
export function readInt(value, label, { min = -Infinity, max = Infinity, message } = {}) {
  let n;
  if (typeof value === 'number') {
    n = value;
  } else if (typeof value === 'string' && /^-?\d{1,15}$/.test(value.trim())) {
    n = Number(value.trim());
  } else {
    throw badRequest(message || `${label}格式不正确`);
  }
  if (!Number.isSafeInteger(n)) throw badRequest(message || `${label}格式不正确`);
  if (n < min || n > max) {
    if (message) throw badRequest(message);
    if (max === Infinity) throw badRequest(`${label}不能小于 ${min}`);
    throw badRequest(`${label}需在 ${min}~${max} 之间`);
  }
  return n;
}

export function readIntOrNull(value, label, opts = {}) {
  if (value === null) return null;
  return readInt(value, label, opts);
}

export function readBooleanInt(value, label) {
  const n = readInt(value, label, { min: 0, max: 1, message: `${label}只能是 0 或 1` });
  return n;
}

export function readEnum(value, label, allowed, message) {
  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw badRequest(message || `${label}格式不正确`);
  }
  return value;
}

/** 密码 / 手机号 / 营业时间 等固定格式 */
export function readPhone(value, label = '手机号', { allowEmpty = false } = {}) {
  if (allowEmpty && (value === '' || value === null)) return '';
  if (typeof value !== 'string') throw badRequest(`请填写${label}`);
  const v = value.trim();
  if (!/^1[3-9]\d{9}$/.test(v)) throw badRequest(`${label}格式不正确`);
  return v;
}

export function readStaffPassword(value, label = '密码', { min = 1, max = 64 } = {}) {
  if (typeof value !== 'string') throw badRequest(`请填写${label}`);
  const v = value;
  const len = charLength(v);
  if (len < min) throw badRequest(`请填写${label}`);
  if (len > max) throw badRequest(`${label}不能超过 ${max} 个字符`);
  return v;
}

export function readNewStaffPassword(value) {
  if (typeof value !== 'string') throw badRequest('请填写新密码');
  if (!/^(?=.*[A-Za-z])(?=.*\d).{8,32}$/.test(value)) {
    throw badRequest('新密码需 8~32 位且包含字母和数字');
  }
  return value;
}

export function readHmTime(value, label) {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value.trim())) {
    throw badRequest(`${label}格式应为 HH:mm`);
  }
  return value.trim();
}

export function readCoordinate(value, label, range) {
  if (typeof value !== 'number' && typeof value !== 'string') {
    throw badRequest(`${label}格式不正确`);
  }
  const n = Number(value);
  if (!Number.isFinite(n) || n < range[0] || n > range[1]) {
    throw badRequest(`${label}超出有效范围`);
  }
  return n;
}

export function readSlogan(value) {
  if (typeof value !== 'string') throw badRequest('标语需为 8 个字');
  const raw = value.trim();
  if (charLength(raw) < 1 || charLength(raw) > 20) throw badRequest('标语需为 8 个字');
  // 文案原稿形如「隔热防晒 视野在线」：去空白后必须恰好 8 个字
  const compact = raw.replace(/\s/g, '');
  if (charLength(compact) !== 8) throw badRequest('标语需为 8 个字');
  return raw;
}

export function readNickname(value) {
  if (typeof value !== 'string') throw badRequest('请填写昵称');
  const v = value.trim();
  const len = charLength(v);
  if (len < 1) throw badRequest('请填写昵称');
  if (len > 20) throw badRequest('昵称不能超过 20 个字符');
  if (/[\u0000-\u001f\u007f]/.test(v)) throw badRequest('昵称包含不支持的符号');
  return v;
}

/* ---------------- 媒体 ---------------- */

export const MEDIA_ID_RE = /^[0-9a-f]{32}$/;

export function readMediaId(value, label = '图片') {
  if (typeof value !== 'string' || !MEDIA_ID_RE.test(value.trim())) {
    throw badRequest(`${label}不存在或已失效`);
  }
  return value.trim();
}

export function readMediaIdOrNull(value, label = '图片') {
  if (value === null || value === '') return null;
  return readMediaId(value, label);
}

export async function ensureMediaExists(pool, mediaId, label = '图片') {
  const row = await one(pool, 'SELECT id FROM media WHERE id = ?', [mediaId]);
  if (!row) throw badRequest(`${label}不存在或已失效`);
  return mediaId;
}

export async function ensureMediaIdsExist(pool, ids) {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return;
  const rows = await q(pool, 'SELECT id FROM media WHERE id IN (?)', [unique]);
  const found = new Set(rows.map((r) => r.id));
  for (const id of unique) {
    if (!found.has(id)) throw badRequest('图片不存在或已失效');
  }
}

/* ---------------- 关联实体 ---------------- */

export async function ensureVehiclePair(pool, brandId, modelId) {
  if (brandId === null && modelId === null) return { brand: null, model: null };
  if (brandId === null || modelId === null) {
    throw badRequest('请选择完整车型');
  }
  const brand = await one(pool, 'SELECT * FROM vehicle_brands WHERE id = ?', [brandId]);
  if (!brand) throw badRequest('车型品牌不存在');
  const model = await one(pool, 'SELECT * FROM vehicle_models WHERE id = ?', [modelId]);
  if (!model) throw badRequest('车型不存在');
  if (Number(model.brand_id) !== Number(brand.id)) throw badRequest('车型与品牌不匹配');
  return { brand, model };
}

export async function ensureServiceBrand(pool, serviceTypeId, brandId) {
  const serviceType = await one(pool, 'SELECT * FROM service_types WHERE id = ?', [serviceTypeId]);
  if (!serviceType) throw badRequest('服务类型不存在');
  const brand = await one(pool, 'SELECT * FROM product_brands WHERE id = ?', [brandId]);
  if (!brand) throw badRequest('服务品牌不存在');
  const relation = await one(
    pool,
    'SELECT id FROM service_type_brands WHERE service_type_id = ? AND brand_id = ?',
    [serviceTypeId, brandId],
  );
  if (!relation) throw badRequest('该品牌不属于所选服务类型');
  return { serviceType, brand };
}

export async function ensureActiveProduct(pool, productId, { serviceTypeId = null, brandId = null } = {}) {
  const product = await one(pool, 'SELECT * FROM products WHERE id = ?', [productId]);
  if (!product || Number(product.status) !== 1) throw badRequest('产品不存在或已下架');
  if (serviceTypeId !== null && Number(product.service_type_id) !== Number(serviceTypeId)) {
    throw badRequest('产品不属于所选服务类型');
  }
  if (brandId !== null && Number(product.brand_id) !== Number(brandId)) {
    throw badRequest('产品不属于所选品牌');
  }
  return product;
}

/* ---------------- 产品 JSON 内容深度校验 ---------------- */

export function normalizeDiscounts(value) {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) throw badRequest('优惠内容格式不正确');
  const result = [];
  for (const item of value) {
    if (typeof item !== 'string') throw badRequest('优惠内容格式不正确');
    const text = item.trim();
    if (text === '') continue;
    if (charLength(text) > 60) throw badRequest('每条优惠内容不能超过 60 个字符');
    result.push(text);
  }
  if (result.length > 20) throw badRequest('优惠内容最多 20 条');
  return result;
}

export function normalizeSpecs(value) {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) throw badRequest('详细参数格式不正确');
  const result = [];
  for (const item of value) {
    if (!isPlainObject(item)) throw badRequest('详细参数格式不正确');
    if (typeof item.label !== 'string' || typeof item.value !== 'string') {
      throw badRequest('详细参数格式不正确');
    }
    const label = item.label.trim();
    const val = item.value.trim();
    if (label === '' || val === '') continue;
    if (charLength(label) > 64) throw badRequest('参数名称不能超过 64 个字符');
    if (charLength(val) > 500) throw badRequest('参数值不能超过 500 个字符');
    result.push({ label, value: val });
  }
  if (result.length > 40) throw badRequest('详细参数最多 40 行');
  return result;
}

export function normalizeCases(value, { required = false } = {}) {
  if (value === null || value === undefined) {
    if (required) throw badRequest('请至少上传一张施工案例图');
    return [];
  }
  if (!Array.isArray(value)) throw badRequest('施工案例格式不正确');
  const result = [];
  for (const item of value) {
    if (!isPlainObject(item)) throw badRequest('施工案例格式不正确');
    if (typeof item.mediaId !== 'string' || !MEDIA_ID_RE.test(item.mediaId.trim())) {
      throw badRequest('施工案例图片不存在或已失效');
    }
    const caption = typeof item.caption === 'string' ? item.caption.trim() : '';
    if (charLength(caption) > 60) throw badRequest('施工案例说明不能超过 60 个字符');
    result.push({ mediaId: item.mediaId.trim(), caption });
  }
  if (result.length === 0 && required) throw badRequest('请至少上传一张施工案例图');
  if (result.length > 20) throw badRequest('施工案例最多 20 张');
  return result;
}

export function normalizeBlocks(value, label) {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) throw badRequest(`${label}格式不正确`);
  const result = [];
  for (const item of value) {
    if (!isPlainObject(item)) throw badRequest(`${label}格式不正确`);
    if (item.type === 'text') {
      if (typeof item.text !== 'string') throw badRequest(`${label}格式不正确`);
      const text = item.text.trim();
      if (text === '') continue;
      if (charLength(text) > 2000) throw badRequest(`${label}单段文字不能超过 2000 个字符`);
      result.push({ type: 'text', text });
    } else if (item.type === 'image') {
      if (typeof item.mediaId !== 'string' || !MEDIA_ID_RE.test(item.mediaId.trim())) {
        throw badRequest(`${label}图片不存在或已失效`);
      }
      const caption = typeof item.caption === 'string' ? item.caption.trim() : '';
      if (charLength(caption) > 60) throw badRequest(`${label}图片说明不能超过 60 个字符`);
      result.push({ type: 'image', mediaId: item.mediaId.trim(), caption });
    } else {
      throw badRequest(`${label}格式不正确`);
    }
  }
  if (result.length > 60) throw badRequest(`${label}最多 60 个内容块`);
  return result;
}

/** 收集产品 JSON 内容里出现的所有 mediaId */
export function collectCaseMediaIds(cases) {
  return cases.map((c) => c.mediaId);
}

export function collectBlockMediaIds(blocks) {
  return blocks.filter((b) => b.type === 'image').map((b) => b.mediaId);
}

/** 查询参数里的分页 */
export function readPagination(query, { defaultPageSize = 20 } = {}) {
  const page = parseQueryInt(query.page, 1, 1, 1_000_000, '页码不正确');
  let pageSize = parseQueryInt(query.pageSize, defaultPageSize, 1, 50, '每页数量需在 1~50 之间');
  if (pageSize > 50) pageSize = 50;
  return { page, pageSize, offset: (page - 1) * pageSize };
}

function parseQueryInt(value, fallback, min, max, message) {
  if (value === undefined || value === null || value === '') return fallback;
  const text = Array.isArray(value) ? value[0] : value;
  if (typeof text !== 'string' || !/^\d{1,9}$/.test(text.trim())) throw badRequest(message);
  const n = Number(text.trim());
  if (n < min || n > max) throw badRequest(message);
  return n;
}

export function readQueryText(value, label = '搜索关键词', maxLength = 60) {
  if (value === undefined || value === null || value === '') return '';
  const text = Array.isArray(value) ? value[0] : value;
  if (typeof text !== 'string') throw badRequest(`${label}格式不正确`);
  const v = text.trim();
  if (charLength(v) > maxLength) throw badRequest(`${label}不能超过 ${maxLength} 个字符`);
  return v;
}
