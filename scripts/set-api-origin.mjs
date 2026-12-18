#!/usr/bin/env node
/**
 * 设置小程序接口域名（写入 miniprogram/config.js 的 PROD_ORIGIN）。
 * 用法: node scripts/set-api-origin.mjs https://xxxx.ap-shanghai.run.tcloudbase.com
 *       node scripts/set-api-origin.mjs --show
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CONFIG = path.join(ROOT, 'miniprogram', 'config.js');

const arg = process.argv[2];
if (!arg || arg === '--show') {
  const src = fs.readFileSync(CONFIG, 'utf8');
  const m = src.match(/const PROD_ORIGIN = '([^']*)'/);
  console.log('当前 PROD_ORIGIN:', m ? m[1] : '(未找到)');
  console.log('用法: node scripts/set-api-origin.mjs https://<云托管域名>');
  process.exit(0);
}

let origin = arg.trim();
if (!/^https:\/\/[a-zA-Z0-9.-]+(:\d+)?$/.test(origin)) {
  console.error('域名格式不正确，必须是 https:// 开头的域名，不能带路径或结尾斜杠');
  process.exit(1);
}
origin = origin.replace(/\/+$/, '');

const src = fs.readFileSync(CONFIG, 'utf8');
if (!/const PROD_ORIGIN = '[^']*';/.test(src)) {
  console.error('config.js 中未找到 PROD_ORIGIN，请手动修改');
  process.exit(1);
}
const next = src.replace(/const PROD_ORIGIN = '[^']*';/, `const PROD_ORIGIN = '${origin}';`);
fs.writeFileSync(CONFIG, next, 'utf8');
console.log('已写入 PROD_ORIGIN =', origin);
console.log('请同时在微信公众平台配置 request / uploadFile / downloadFile 合法域名：', origin);
