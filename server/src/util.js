import crypto from 'node:crypto';

/** 契约 0.2 错误码 ↔ HTTP 状态码 */
export const ERROR_STATUS = {
  VALIDATION: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  TOO_MANY: 429,
  INTERNAL: 500,
};

export class HttpError extends Error {
  constructor(code, message, status) {
    super(message);
    this.name = 'HttpError';
    this.code = code;
    this.status = status || ERROR_STATUS[code] || 500;
  }
}

export const badRequest = (message) => new HttpError('VALIDATION', message);
export const unauthorized = (message = '请先登录') => new HttpError('UNAUTHORIZED', message);
export const forbidden = (message = '无权访问') => new HttpError('FORBIDDEN', message);
export const notFound = (message = '资源不存在') => new HttpError('NOT_FOUND', message);
export const conflict = (message) => new HttpError('CONFLICT', message);
export const tooMany = (message) => new HttpError('TOO_MANY', message);

/** express 4 不自动捕获 async 异常，统一包一层 */
export function asyncHandler(fn) {
  return function wrapped(req, res, next) {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

/** 成功信封 */
export function sendOk(res, data = {}) {
  res.status(200).json({ ok: true, data });
}

/** 12 位十六进制 requestId */
export function newRequestId() {
  return crypto.randomBytes(6).toString('hex');
}

export function nowMs() {
  return Date.now();
}

export function toIso(ms) {
  if (ms === null || ms === undefined || ms === '') return null;
  const n = Number(ms);
  if (!Number.isFinite(n)) return null;
  return new Date(n).toISOString();
}

export function toIntOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

/* ---------------- 业务时区（Asia/Shanghai，固定 +08:00） ---------------- */

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;

function pad2(n) {
  return String(n).padStart(2, '0');
}

/** 把 epoch 毫秒换算成门店本地（Asia/Shanghai）年月日时分 */
export function shanghaiParts(ms = Date.now()) {
  const d = new Date(Number(ms) + SHANGHAI_OFFSET_MS);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds(),
  };
}

/** 门店本地日期前缀 YYYY-MM-DD */
export function shanghaiDatePrefix(ms = Date.now()) {
  const p = shanghaiParts(ms);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

/**
 * 严格解析契约 0.5 的 `YYYY-MM-DD HH:mm`（门店本地时间，无时区后缀）。
 * 非法格式或不存在的时间返回 null；合法时返回 epoch 毫秒。
 */
export function parseAppointAt(input) {
  if (typeof input !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(input.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (hour > 23 || minute > 59) return null;
  if (year < 1970 || year > 9999) return null;
  const utc = Date.UTC(year, month - 1, day, hour, minute);
  const check = new Date(utc);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day ||
    check.getUTCHours() !== hour ||
    check.getUTCMinutes() !== minute
  ) {
    return null; // 例如 2026-02-30
  }
  return utc - SHANGHAI_OFFSET_MS;
}

/** 门店本地时间字符串（用于日志/展示） */
export function formatAppointAt(ms) {
  const p = shanghaiParts(ms);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)} ${pad2(p.hour)}:${pad2(p.minute)}`;
}

/* ---------------- 文本 / 摘要 ---------------- */

export function sha256Hex(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function randomMediaId() {
  return crypto.randomBytes(16).toString('hex');
}

/** 按 Unicode 字符计数（汉字、emoji 均算 1 个） */
export function charLength(value) {
  return Array.from(String(value)).length;
}

export function trimText(value) {
  return typeof value === 'string' ? value.trim() : value;
}

export function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function base64UrlEncode(input) {
  return Buffer.from(input).toString('base64url');
}

export function base64UrlDecode(input) {
  return Buffer.from(input, 'base64url').toString('utf8');
}

/** 常量时间比较字符串 */
export function safeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
