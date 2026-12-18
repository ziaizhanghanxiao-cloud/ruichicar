#!/usr/bin/env node
/**
 * 店长密码找回/重置（仅在服务器或本机执行，不暴露为 HTTP 接口）。
 *
 * 用法：
 *   node scripts/reset-staff-password.mjs 13800000000 NewPass1234
 *
 * 该脚本需要读取 server/.env 中的数据库配置；执行后旧登录 token 全部失效。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, loadEnvFile } from '../src/config.js';
import { closePool, exec, one, openPool } from '../src/db.js';
import { hashPassword } from '../src/password.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadEnvFile(path.resolve(__dirname, '..', '.env'));

const phone = String(process.argv[2] || '').trim();
const newPassword = String(process.argv[3] || '');

function fail(message) {
  console.error(`[重置失败] ${message}`);
  process.exit(1);
}

if (!/^1[3-9]\d{9}$/.test(phone)) {
  fail('手机号需为 11 位大陆手机号：node scripts/reset-staff-password.mjs <手机号> <新密码>');
}
if (!/^(?=.*[A-Za-z])(?=.*\d).{8,32}$/.test(newPassword)) {
  fail('新密码需为 8~32 位，且同时包含字母和数字');
}

const config = loadConfig();
const pool = openPool(config);
try {
  const staff = await one(
    pool,
    "SELECT id, phone FROM staff WHERE phone = ? AND status = 'active'",
    [phone],
  );
  if (!staff) fail('未找到该手机号对应的启用中员工账号');
  const passwordHash = await hashPassword(newPassword);
  await exec(
    pool,
    `UPDATE staff
        SET password_hash = ?, token_version = token_version + 1, updated_at = ?
      WHERE id = ?`,
    [passwordHash, Date.now(), staff.id],
  );
  console.log(`[重置成功] 员工 ${phone} 的密码已更新，旧登录 token 已全部失效。`);
} finally {
  await closePool(pool);
}
