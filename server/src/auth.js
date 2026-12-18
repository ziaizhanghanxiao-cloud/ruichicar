import crypto from 'node:crypto';
import { asyncHandler, unauthorized, forbidden, base64UrlDecode, safeEqual } from './util.js';
import { one } from './db.js';

const INVALID_TOKEN_MESSAGE = '登录已失效，请重新登录';

function hmacBase64Url(secret, message) {
  return crypto.createHmac('sha256', secret).update(message).digest('base64url');
}

/**
 * token = base64url(JSON payload) + "." + base64url(HMAC-SHA256(JSON payload, AUTH_SECRET))
 * payload 为 compact JSON 字符串原文，签名与校验都基于解码后的该原文，避免重序列化歧义。
 */
export function signToken(config, payload) {
  const json = JSON.stringify(payload);
  const encoded = Buffer.from(json, 'utf8').toString('base64url');
  return `${encoded}.${hmacBase64Url(config.authSecret, json)}`;
}

export function issueStaffToken(config, staff) {
  const nowSec = Math.floor(Date.now() / 1000);
  return signToken(config, {
    t: 's',
    id: Number(staff.id),
    v: Number(staff.token_version),
    exp: nowSec + config.tokenTtlSeconds,
  });
}

export function issueSalesToken(config, account) {
  const nowSec = Math.floor(Date.now() / 1000);
  return signToken(config, {
    t: 'u',
    id: Number(account.id),
    v: Number(account.token_version),
    exp: nowSec + config.tokenTtlSeconds,
  });
}

/** 校验签名与过期时间；失败返回 null（不抛异常，交给调用方决定状态码） */
export function verifyToken(config, token) {
  if (typeof token !== 'string' || token.length < 10 || token.length > 4096) return null;
  const dot = token.lastIndexOf('.');
  if (dot <= 0 || dot === token.length - 1) return null;
  const encoded = token.slice(0, dot);
  const signature = token.slice(dot + 1);
  let json;
  try {
    json = base64UrlDecode(encoded);
  } catch {
    return null;
  }
  const expected = hmacBase64Url(config.authSecret, json);
  if (!safeEqual(expected, signature)) return null;
  let payload;
  try {
    payload = JSON.parse(json);
  } catch {
    return null;
  }
  if (!payload || typeof payload !== 'object') return null;
  if (payload.t !== 's' && payload.t !== 'u') return null;
  if (!Number.isInteger(payload.id) || payload.id <= 0) return null;
  if (!Number.isInteger(payload.v) || payload.v < 0) return null;
  if (!Number.isInteger(payload.exp)) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.exp <= nowSec) return null;
  return payload;
}

function readBearer(req) {
  const header = req.get('authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) return null;
  return match[1].trim();
}

/** 员工 token 中间件（仅开发者内容管理使用） */
export function requireStaff(pool, config) {
  return asyncHandler(async (req, res, next) => {
    const token = readBearer(req);
    if (!token) throw unauthorized('请先登录');
    const payload = verifyToken(config, token);
    if (!payload) throw unauthorized(INVALID_TOKEN_MESSAGE);
    if (payload.t !== 's') throw forbidden('无权访问');
    const staff = await one(pool, 'SELECT * FROM staff WHERE id = ?', [payload.id]);
    if (!staff || staff.status !== 'active') throw unauthorized(INVALID_TOKEN_MESSAGE);
    if (staff.role !== 'owner' && staff.role !== 'manager') throw forbidden('无权访问商家工作台');
    if (Number(staff.token_version) !== payload.v) throw unauthorized(INVALID_TOKEN_MESSAGE);
    req.staff = staff;
    req.tokenPayload = payload;
    next();
  });
}

/** 销售 token 中间件 */
export function requireSales(pool, config) {
  return asyncHandler(async (req, res, next) => {
    const token = readBearer(req);
    if (!token) throw unauthorized('请先登录');
    const payload = verifyToken(config, token);
    if (!payload || payload.t !== 'u') throw unauthorized(INVALID_TOKEN_MESSAGE);
    const account = await one(pool, 'SELECT * FROM sales_accounts WHERE id = ?', [payload.id]);
    if (!account || account.status !== 'active') throw unauthorized(INVALID_TOKEN_MESSAGE);
    if (Number(account.token_version) !== payload.v) throw unauthorized(INVALID_TOKEN_MESSAGE);
    req.sales = account;
    req.tokenPayload = payload;
    next();
  });
}
