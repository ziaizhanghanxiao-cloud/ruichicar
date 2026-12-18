import crypto from 'node:crypto';
import express from 'express';
import { asyncHandler, badRequest, notFound, sha256Hex } from './util.js';
import { one, q } from './db.js';
import { readInt } from './validate.js';

const MIME_EXT = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const CLOUD_STORAGE_HOST_SUFFIXES = [
  '.tcb.qcloud.la',
  '.tcb.qcloud.com',
  '.myqcloud.com',
  '.qcloud.com',
  '.cloudbaseapp.com',
];

function isAllowedCloudImageUrl(raw) {
  let url;
  try {
    url = new URL(String(raw || ''));
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  const host = url.hostname.toLowerCase();
  return CLOUD_STORAGE_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

/** 从云存储临时 URL 下载图片，限制大小和耗时 */
export async function downloadCloudImage(url, maxBytes) {
  if (!isAllowedCloudImageUrl(url)) {
    throw badRequest('图片地址不正确');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, { signal: controller.signal, redirect: 'follow' });
    if (!response.ok) throw badRequest('图片下载失败，请重试');
    const contentLength = Number(response.headers.get('content-length') || 0);
    if (contentLength > maxBytes) throw badRequest('图片超过 20MB，请选择更小的原图');
    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    if (buffer.length === 0) throw badRequest('图片数据格式不正确');
    if (buffer.length > maxBytes) throw badRequest('图片超过 20MB，请选择更小的原图');
    return buffer;
  } catch (err) {
    if (err && err.name === 'AbortError') throw badRequest('图片下载超时，请重试');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** 通过魔数识别真实图片格式 */
export function detectImageMime(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  const riff = buffer.toString('ascii', 0, 4);
  const webp = buffer.toString('ascii', 8, 12);
  if (riff === 'RIFF' && webp === 'WEBP') return 'image/webp';
  return null;
}

function decodeBase64(data) {
  if (typeof data !== 'string') throw badRequest('图片数据格式不正确');
  const compact = data.replace(/\s+/g, '');
  if (compact.length === 0) throw badRequest('图片数据格式不正确');
  if (compact.length > Math.ceil((28 * 1024 * 1024 * 4) / 3)) {
    throw badRequest('图片超过 20MB，请选择更小的原图');
  }
  if (compact.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(compact)) {
    throw badRequest('图片数据格式不正确');
  }
  const buffer = Buffer.from(compact, 'base64');
  if (buffer.length === 0) throw badRequest('图片数据格式不正确');
  return buffer;
}

function readDimension(value, label) {
  if (value === undefined || value === null || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(n) || n < 1 || n > 30000) throw badRequest(`${label}格式不正确`);
  return n;
}

/** 媒体绝对 URL 前缀：PUBLIC_BASE_URL 优先，否则由请求头拼出 */
export function mediaBaseUrl(config, req) {
  if (config.publicBaseUrl) return config.publicBaseUrl;
  const proto = String(req.get('x-forwarded-proto') || req.protocol || 'http')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const scheme = proto === 'https' ? 'https' : 'http';
  const host = String(req.get('x-forwarded-host') || req.get('host') || 'localhost')
    .split(',')[0]
    .trim();
  return `${scheme}://${host || 'localhost'}`;
}

export function mediaUrl(config, req, row) {
  return `${mediaBaseUrl(config, req)}/media/${row.id}.${row.ext}`;
}

/** 统一媒体序列化：{id,url,width,height} */
export function serializeMedia(config, req, row) {
  if (!row) return null;
  return {
    id: row.id,
    url: mediaUrl(config, req, row),
    width: row.width === null || row.width === undefined ? null : Number(row.width),
    height: row.height === null || row.height === undefined ? null : Number(row.height),
  };
}

/** 批量取 media 行，返回 Map<id, row> */
export async function fetchMediaMap(pool, ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const rows = await q(
    pool,
    'SELECT id, mime, ext, size, width, height, sha256 FROM media WHERE id IN (?)',
    [unique],
  );
  const map = new Map();
  for (const row of rows) map.set(row.id, row);
  return map;
}

function readCloudFileId(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw badRequest('云文件标识不正确');
  const fileId = value.trim();
  if (!fileId) return null;
  if (!fileId.startsWith('cloud://') || fileId.length > 512) {
    throw badRequest('云文件标识不正确');
  }
  return fileId;
}

/**
 * 保存已解码的图片 Buffer（按 sha256 去重）。
 * @returns {Promise<{row: object, reused: boolean}>}
 */
export async function storeMediaBuffer(pool, config, payload, createdBy) {
  const mime = String(payload?.mime || '').toLowerCase();
  if (!MIME_EXT[mime]) throw badRequest('仅支持 JPG、PNG、WEBP 格式的图片');
  const buffer = payload?.buffer;
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw badRequest('图片数据格式不正确');
  if (buffer.length > config.mediaMaxBytes) throw badRequest('图片超过 20MB，请选择更小的原图');
  const detected = detectImageMime(buffer);
  if (!detected) throw badRequest('图片格式不正确');
  if (detected !== mime) throw badRequest('图片格式与文件内容不一致');

  const width = readDimension(payload?.width, '图片宽度');
  const height = readDimension(payload?.height, '图片高度');
  const cloudFileId = readCloudFileId(payload?.cloudFileId);
  const sha256 = sha256Hex(buffer);

  const existing = await one(
    pool,
    'SELECT id, mime, ext, size, width, height, sha256, cloud_file_id FROM media WHERE sha256 = ? LIMIT 1',
    [sha256],
  );
  if (existing) {
    if (cloudFileId && !existing.cloud_file_id) {
      await pool.query('UPDATE media SET cloud_file_id = ? WHERE id = ?', [cloudFileId, existing.id]);
      existing.cloud_file_id = cloudFileId;
    }
    return { row: existing, reused: true };
  }

  const id = crypto.randomBytes(16).toString('hex');
  const now = Date.now();
  await pool.query(
    `INSERT INTO media (id, mime, ext, size, width, height, sha256, cloud_file_id, data, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, mime, MIME_EXT[mime], buffer.length, width, height, sha256, cloudFileId, buffer, createdBy, now],
  );
  return {
    row: { id, mime, ext: MIME_EXT[mime], size: buffer.length, width, height, sha256, cloud_file_id: cloudFileId },
    reused: false,
  };
}

/**
 * 上传媒体（按 sha256 去重）。
 * @returns {Promise<{row: object, reused: boolean}>}
 */
export async function uploadMedia(pool, config, payload, createdBy) {
  const mime = String(payload?.mime || '').toLowerCase();
  if (!MIME_EXT[mime]) throw badRequest('仅支持 JPG、PNG、WEBP 格式的图片');
  const buffer = decodeBase64(payload?.data);
  return storeMediaBuffer(pool, config, {
    mime,
    buffer,
    width: payload?.width,
    height: payload?.height,
  }, createdBy);
}

/** POST /api/admin/media 与 /api/sales/media：内容图片/销售头像上传 */
export function uploadHandler(deps) {
  const { pool, config } = deps;
  return asyncHandler(async (req, res) => {
    const identity = req.staff
      ? { type: 'staff', id: Number(req.staff.id) }
      : req.sales
        ? { type: 'sales', id: Number(req.sales.id) }
        : null;
    if (!identity) throw badRequest('请先登录');
    const createdBy = `${identity.type}:${identity.id}`;
    const { row } = await uploadMedia(pool, config, req.body || {}, createdBy);
    res.status(200).json({
      ok: true,
      data: {
        id: row.id,
        url: mediaUrl(config, req, row),
        width: row.width === null || row.width === undefined ? null : Number(row.width),
        height: row.height === null || row.height === undefined ? null : Number(row.height),
      },
    });
  });
}

/** POST /api/admin/media/raw 与 /api/sales/media/raw：二进制上传，避开 callContainer 文本 100KiB 限制 */
export function uploadRawHandler(deps) {
  const { pool, config } = deps;
  return asyncHandler(async (req, res) => {
    const identity = req.staff
      ? { type: 'staff', id: Number(req.staff.id) }
      : req.sales
        ? { type: 'sales', id: Number(req.sales.id) }
        : null;
    if (!identity) throw badRequest('请先登录');
    const createdBy = `${identity.type}:${identity.id}`;
    const mime = String(req.query.mime || req.get('content-type') || '').toLowerCase();
    const { row } = await storeMediaBuffer(
      pool,
      config,
      {
        mime,
        buffer: req.body,
        width: req.query.width,
        height: req.query.height,
      },
      createdBy,
    );
    res.status(200).json({
      ok: true,
      data: {
        id: row.id,
        url: mediaUrl(config, req, row),
        width: row.width === null || row.width === undefined ? null : Number(row.width),
        height: row.height === null || row.height === undefined ? null : Number(row.height),
      },
    });
  });
}

/** POST /api/admin/media/from-url 与 /api/sales/media/from-url：对象存储中转，避免把图片塞进 callContainer */
export function uploadFromUrlHandler(deps) {
  const { pool, config } = deps;
  return asyncHandler(async (req, res) => {
    const identity = req.staff
      ? { type: 'staff', id: Number(req.staff.id) }
      : req.sales
        ? { type: 'sales', id: Number(req.sales.id) }
        : null;
    if (!identity) throw badRequest('请先登录');
    const body = req.body || {};
    const sourceUrl = String(body.url || '');
    const buffer = await downloadCloudImage(sourceUrl, config.mediaMaxBytes);
    const createdBy = `${identity.type}:${identity.id}`;
    const { row } = await storeMediaBuffer(
      pool,
      config,
      {
        mime: String(body.mime || '').toLowerCase(),
        buffer,
        width: body.width,
        height: body.height,
        cloudFileId: body.fileId,
      },
      createdBy,
    );
    res.status(200).json({
      ok: true,
      data: {
        id: row.id,
        url: mediaUrl(config, req, row),
        width: row.width === null || row.width === undefined ? null : Number(row.width),
        height: row.height === null || row.height === undefined ? null : Number(row.height),
      },
    });
  });
}

/** GET /media/:file（public，不加 /api 前缀） */
export function createMediaRouter(deps) {
  const { pool } = deps;
  const router = express.Router();
  router.get(
    '/:file',
    asyncHandler(async (req, res) => {
      const raw = String(req.params.file || '');
      const match = /^([0-9a-fA-F]{32})(?:\.(?:jpe?g|png|webp))?$/.exec(raw);
      if (!match) throw notFound('图片不存在');
      const id = match[1].toLowerCase();
      const row = await one(pool, 'SELECT * FROM media WHERE id = ?', [id]);
      if (!row) throw notFound('图片不存在');
      const etag = `"${row.sha256}"`;
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const inm = req.get('if-none-match');
      if (inm && inm.split(',').some((v) => v.trim() === etag || v.trim() === row.sha256)) {
        res.status(304).end();
        return;
      }
      res.setHeader('Content-Type', row.mime);
      res.setHeader('Content-Length', String(row.data.length));
      res.status(200).end(row.data);
    }),
  );
  return router;
}

/** GET /api/media/:id/cloud-file：返回云存储原图 fileID，供 wx.cloud.downloadFile 使用。 */
export function mediaCloudFileHandler(deps) {
  const { pool } = deps;
  return asyncHandler(async (req, res) => {
    const id = String(req.params.id || '').toLowerCase();
    if (!/^[0-9a-f]{32}$/.test(id)) throw notFound('图片不存在');
    const row = await one(pool, 'SELECT id, cloud_file_id FROM media WHERE id = ?', [id]);
    if (!row) throw notFound('图片不存在');
    res.json({ ok: true, data: { cloudFileId: row.cloud_file_id || '' } });
  });
}

/**
 * GET /api/media/:id/base64
 * 供 wx.cloud.callContainer 使用：无需公网 downloadFile 域名，返回 JSON + base64。
 * 图片本身是公开展示资源。
 */
export function containerMediaHandler(deps) {
  const { pool } = deps;
  return asyncHandler(async (req, res) => {
    const id = String(req.params.id || '').toLowerCase();
    if (!/^[0-9a-f]{32}$/.test(id)) throw notFound('图片不存在');
    const row = await one(
      pool,
      'SELECT id, mime, width, height, data FROM media WHERE id = ?',
      [id],
    );
    if (!row) throw notFound('图片不存在');

    // callContainer 返回包有大小上限；原图较大时由客户端按 offset/limit 分块拉取。
    // GET 用 query，POST 用 body；不传 offset/limit 时保持完整返回，兼容旧客户端。
    const input = req.method === 'POST' && req.body && typeof req.body === 'object'
      ? req.body
      : req.query;
    const chunked = input.offset !== undefined || input.limit !== undefined;
    if (!chunked) {
      res.json({
        ok: true,
        data: {
          id: row.id,
          mime: row.mime,
          width: row.width === null || row.width === undefined ? null : Number(row.width),
          height: row.height === null || row.height === undefined ? null : Number(row.height),
          size: row.data.length,
          data: row.data.toString('base64'),
        },
      });
      return;
    }

    const offset = readInt(input.offset === undefined ? 0 : input.offset, '图片偏移量', {
      min: 0,
      max: 64 * 1024 * 1024,
    });
    const limit = readInt(input.limit === undefined ? 600 * 1024 : input.limit, '图片分块大小', {
      min: 1,
      max: 700 * 1024,
    });
    const start = Math.min(offset, row.data.length);
    const end = Math.min(start + limit, row.data.length);
    res.json({
      ok: true,
      data: {
        id: row.id,
        mime: row.mime,
        width: row.width === null || row.width === undefined ? null : Number(row.width),
        height: row.height === null || row.height === undefined ? null : Number(row.height),
        size: row.data.length,
        offset: start,
        nextOffset: end,
        data: row.data.subarray(start, end).toString('base64'),
      },
    });
  });
}

