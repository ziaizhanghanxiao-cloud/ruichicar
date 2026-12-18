import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_ENV_FILE = path.resolve(process.cwd(), '.env');

/**
 * 读取 .env（若存在）。不覆盖进程里已有的环境变量，便于容器环境变量优先。
 * 只做最小解析：KEY=VALUE、忽略空行与 # 注释、去掉成对引号。
 */
export function loadEnvFile(file = DEFAULT_ENV_FILE) {
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, 'utf8');
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

function toInt(value, fallback) {
  const n = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(n) ? n : fallback;
}

function trimmed(value) {
  return String(value ?? '').trim();
}

/**
 * 生成运行时配置。overrides 优先级最高（测试用）。
 */
export function loadConfig(overrides = {}) {
  loadEnvFile();
  const env = { ...process.env, ...overrides };

  const nodeEnv = trimmed(env.NODE_ENV) || 'development';
  const authSecret = trimmed(env.AUTH_SECRET);
  if (!authSecret) {
    throw new Error('缺少环境变量 AUTH_SECRET：请配置至少 32 位的随机会话密钥');
  }
  if (authSecret.length < 32) {
    throw new Error('环境变量 AUTH_SECRET 长度不足 32 位：请配置至少 32 位的随机会话密钥');
  }

  const dbName = trimmed(env.DB_NAME) || 'rich_millet';
  if (!/^[A-Za-z0-9_]+$/.test(dbName)) {
    throw new Error('环境变量 DB_NAME 只能包含字母、数字与下划线');
  }

  const port = toInt(env.PORT, nodeEnv === 'production' ? 80 : 8787);
  if (port !== 0 && (port < 1 || port > 65535)) {
    throw new Error('环境变量 PORT 必须是 1~65535 之间的整数');
  }

  return {
    nodeEnv,
    isProduction: nodeEnv === 'production',
    isTest: nodeEnv === 'test',
    host: trimmed(env.HOST) || '0.0.0.0',
    port,
    db: {
      host: trimmed(env.DB_HOST) || '127.0.0.1',
      port: toInt(env.DB_PORT, 3306),
      name: dbName,
      user: trimmed(env.DB_USER) || 'root',
      password: String(env.DB_PASSWORD ?? ''),
      connectionLimit: toInt(env.DB_CONNECTION_LIMIT, 10),
    },
    authSecret,
    tokenTtlSeconds: 30 * 24 * 60 * 60,
    staffPhone: trimmed(env.STAFF_PHONE),
    staffPassword: String(env.STAFF_PASSWORD ?? ''),
    cloudService: trimmed(env.CLOUD_SERVICE) || 'rich-millet-api',
    publicBaseUrl: trimmed(env.PUBLIC_BASE_URL).replace(/\/+$/, ''),
    jsonBodyLimit: '32mb',
    mediaMaxBytes: 20 * 1024 * 1024,
    // 业务时区固定 Asia/Shanghai（中国无夏令时，固定 +08:00）
    businessUtcOffsetMs: 8 * 60 * 60 * 1000,
  };
}
