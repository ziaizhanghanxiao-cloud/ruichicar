import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { hashPassword } from './password.js';
import { nowMs } from './util.js';

const SRC_DIR = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = path.resolve(SRC_DIR, '..', 'schema.sql');

/** 创建连接池 */
export function openPool(config) {
  const pool = mysql.createPool({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    database: config.db.name,
    charset: 'utf8mb4_unicode_ci',
    waitForConnections: true,
    connectionLimit: config.db.connectionLimit || 10,
    queueLimit: 0,
    supportBigNumbers: true,
    bigNumberStrings: false,
    dateStrings: true,
    multipleStatements: false,
  });
  return pool;
}

/** 测试库/新环境可能尚不存在：先连到实例，必要时 CREATE DATABASE */
export async function ensureDatabase(config) {
  let conn;
  try {
    conn = await mysql.createConnection({
      host: config.db.host,
      port: config.db.port,
      user: config.db.user,
      password: config.db.password,
      charset: 'utf8mb4_unicode_ci',
    });
  } catch (err) {
    throw new Error(
      `无法连接 MySQL（${config.db.host}:${config.db.port}，用户 ${config.db.user}）：` +
        `${err.code || err.message}`,
    );
  }
  try {
    await conn.query(
      `CREATE DATABASE IF NOT EXISTS \`${config.db.name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
  } catch (err) {
    throw new Error(
      `创建/检查数据库 \`${config.db.name}\` 失败（请确认 DB_USER 具有 CREATE 权限）：` +
        `${err.code || err.message}`,
    );
  } finally {
    await conn.end();
  }
}

/** 执行 schema.sql（幂等） */
export async function ensureSchema(pool, schemaPath = SCHEMA_PATH) {
  const sql = fs.readFileSync(schemaPath, 'utf8');
  const statements = sql
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const statement of statements) {
    try {
      await pool.query(statement);
    } catch (err) {
      const errno = Number(err && err.errno);
      const duplicateFk =
        errno === 1826 ||
        errno === 1061 ||
        /Duplicate foreign key constraint name/i.test(String((err && err.message) || ''));
      const foreignKeyMigration = /ALTER\s+TABLE[\s\S]*\bADD\s+CONSTRAINT[\s\S]*\bFOREIGN\s+KEY/i.test(
        statement,
      );
      const duplicateSchemaObject = errno === 1060 || errno === 1061; // duplicate column/key
      // 已有库可能带有历史重复数据/半初始化表，导致外键 ALTER 重建表失败。
      // 外键迁移失败不应让整个容器启动失败；记录告警，业务表和应用层保护仍可用。
      if (duplicateFk || foreignKeyMigration || duplicateSchemaObject) {
        console.warn(
          JSON.stringify({
            level: 'warn',
            message: 'skip failed schema foreign-key migration',
            errno,
            error: String((err && err.message) || '').slice(0, 300),
            time: new Date().toISOString(),
          }),
        );
        continue;
      }
      throw err;
    }
  }
}

export async function q(pool, sql, params = []) {
  const [rows] = await pool.query(sql, params);
  return rows;
}

export async function one(pool, sql, params = []) {
  const rows = await q(pool, sql, params);
  return rows.length > 0 ? rows[0] : null;
}

export async function exec(pool, sql, params = []) {
  const [result] = await pool.query(sql, params);
  return result;
}

/** 事务封装：fn(conn) 抛错自动回滚 */
export async function withTransaction(pool, fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    try {
      await conn.rollback();
    } catch {
      /* 回滚失败时保留原始错误 */
    }
    throw err;
  } finally {
    conn.release();
  }
}

export function assertValidStaffConfig(config) {
  const hasPhone = Boolean(config.staffPhone);
  const hasPassword = Boolean(config.staffPassword);
  if (!hasPhone && !hasPassword) return false;
  if (!hasPhone || !hasPassword) {
    throw new Error('STAFF_PHONE 与 STAFF_PASSWORD 必须同时配置');
  }
  if (!/^1[3-9]\d{9}$/.test(config.staffPhone)) {
    throw new Error('STAFF_PHONE 必须是 11 位大陆手机号');
  }
  if (!/^(?=.*[A-Za-z])(?=.*\d).{8,32}$/.test(config.staffPassword)) {
    throw new Error('STAFF_PASSWORD 需为 8~32 位且同时包含字母和数字');
  }
  return true;
}

/** 默认门店 + owner 店长（幂等；仅缺失时写入） */
export async function ensureDefaults(pool, config) {
  const now = nowMs();
  await pool.query(
    `INSERT IGNORE INTO store
       (id, name, welcome, icon_media_id, open_time, close_time, open_status,
        address_name, address_detail, latitude, longitude, updated_at)
     VALUES (1, '淮南瑞驰养车', '专业汽车养护门店，期待你的到来！', NULL, '08:00', '18:30', 1,
             '淮南瑞驰养车', '安徽省淮南市', 32.625500, 116.999600, ?)`,
    [now],
  );

  const hasConfig = assertValidStaffConfig(config);
  if (!hasConfig) return;
  const staffCount = await one(pool, 'SELECT COUNT(*) AS n FROM staff');
  if (Number(staffCount.n) > 0) return;
  const hash = await hashPassword(config.staffPassword);
  await pool.query(
    `INSERT IGNORE INTO staff (phone, name, password_hash, role, status, token_version, created_at, updated_at)
     VALUES (?, '店长', ?, 'owner', 'active', 0, ?, ?)`,
    [config.staffPhone, hash, now, now],
  );
}

const KNOWN_TABLES = [
  'operation_logs',
  'sales_coupons',
  'coupon_products',
  'coupons',
  'product_vehicle_models',
  'sales_notice_dismissals',
  'sales_accounts',
  'media',
  'products',
  'service_type_brands',
  'service_types',
  'product_brands',
  'vehicle_models',
  'vehicle_brands',
  'store',
  'staff',
];

/** 测试用：清空所有业务表 */
export async function truncateAll(pool) {
  const conn = await pool.getConnection();
  try {
    await conn.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const table of KNOWN_TABLES) {
      await conn.query(`TRUNCATE TABLE \`${table}\``);
    }
  } finally {
    try {
      await conn.query('SET FOREIGN_KEY_CHECKS = 1');
    } finally {
      conn.release();
    }
  }
}

export async function closePool(pool) {
  await pool.end();
}