#!/usr/bin/env node
/**
 * RICH Millet 小程序静态检查
 * - app.json / 页面 / 分包 / 组件 / 图标 / 图片引用 / require 路径 / 事件绑定 / WXML 禁用写法
 * - 包体积统计
 * 用法: node scripts/check-miniprogram.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const MP = path.join(ROOT, 'miniprogram');
const errors = [];
const warnings = [];
let checks = 0;

function ok(cond, message) {
  checks++;
  if (!cond) errors.push(message);
}
function warn(cond, message) {
  checks++;
  if (!cond) warnings.push(message);
}
function read(p) {
  return fs.readFileSync(p, 'utf8');
}
function exists(p) {
  return fs.existsSync(p);
}
function rel(p) {
  return path.relative(ROOT, p).replace(/\\/g, '/');
}

// ---------- app.json ----------
const appJsonPath = path.join(MP, 'app.json');
ok(exists(appJsonPath), '缺少 miniprogram/app.json');
const appJson = JSON.parse(read(appJsonPath));

const pages = appJson.pages || [];
ok(pages.length > 0, 'app.json pages 为空');
const allPages = new Set(pages);
const subpackages = appJson.subpackages || [];
const subPageMap = new Map();
for (const sub of subpackages) {
  for (const p of sub.pages || []) {
    const full = `${sub.root}/${p}`;
    ok(!allPages.has(full), `页面重复登记: ${full}`);
    allPages.add(full);
    subPageMap.set(full, sub.root);
  }
}
const tabList = (appJson.tabBar && appJson.tabBar.list) || [];
ok(tabList.length >= 2 && tabList.length <= 5, 'tabBar 必须为 2~5 项');
for (const t of tabList) ok(allPages.has(t.pagePath), `tabBar 页面未登记: ${t.pagePath}`);

// ---------- 页面四件套 ----------
for (const page of allPages) {
  const base = path.join(MP, page);
  for (const ext of ['.js', '.wxml', '.wxss']) {
    ok(exists(base + ext), `页面缺少文件: ${page}${ext}`);
  }
  if (!exists(base + '.json')) {
    errors.push(`页面缺少文件: ${page}.json`);
    checks++;
  }
}

// ---------- 全局组件 ----------
const globalComponents = appJson.usingComponents || {};
for (const [name, p] of Object.entries(globalComponents)) {
  const dir = path.join(MP, p.replace(/^\//, ''));
  for (const ext of ['.js', '.json', '.wxml', '.wxss']) {
    ok(exists(dir + ext), `全局组件 ${name} 缺少 ${p}${ext}`);
  }
}

// ---------- 文件遍历 ----------
function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}
const files = walk(MP);
const pageFiles = files.filter((f) => f.endsWith('.wxml'));
const jsFiles = files.filter((f) => f.endsWith('.js'));

// ---------- BOM / 编码 ----------
for (const f of files.filter((x) => /\.(js|json|wxml|wxss|mjs)$/.test(x))) {
  const buf = fs.readFileSync(f);
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) errors.push(`文件含 BOM: ${rel(f)}`);
  checks++;
  const text = buf.toString('utf8');
  if (text.includes('\uFFFD')) errors.push(`文件不是合法 UTF-8: ${rel(f)}`);
}

// ---------- JSON ----------
for (const f of files.filter((x) => x.endsWith('.json'))) {
  try {
    JSON.parse(read(f));
    checks++;
  } catch (e) {
    errors.push(`JSON 解析失败 ${rel(f)}: ${e.message}`);
  }
}

// ---------- JS 语法与 require 路径 ----------
function resolveRequire(fromFile, spec) {
  const base = path.resolve(path.dirname(fromFile), spec);
  for (const cand of [base, base + '.js', path.join(base, 'index.js')]) {
    if (exists(cand) && fs.statSync(cand).isFile()) return cand;
  }
  return null;
}
for (const f of jsFiles) {
  const src = read(f);
  checks++;
  try {
    new vm.Script(src, { filename: rel(f) });
  } catch (e) {
    errors.push(`JS 语法错误 ${rel(f)}: ${e.message}`);
  }
  for (const m of src.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    if (!m[1].startsWith('.') && !m[1].startsWith('/')) continue;
    const target = resolveRequire(f, m[1].startsWith('/') ? '.' + m[1] : m[1]);
    ok(!!target, `${rel(f)} require 路径不存在: ${m[1]}`);
  }
  // 页面跳转 URL 检查（仅静态字符串）
  for (const m of src.matchAll(/(?:url|path)\s*:\s*['"]([^'"]+)['"]/g)) {
    const url = m[1];
    if (!url.startsWith('/pages/') && !url.startsWith('/package')) continue;
    const pagePath = url.split('?')[0].replace(/^\//, '');
    ok(allPages.has(pagePath), `${rel(f)} 跳转到未登记页面: ${url}`);
  }
  for (const m of src.matchAll(/wx\.(?:navigateTo|redirectTo|reLaunch)\(\s*\{\s*url\s*:\s*[`'"]([^`'"?]+)/g)) {
    const pagePath = m[1].replace(/^\//, '');
    if (!pagePath.includes('${')) ok(allPages.has(pagePath), `${rel(f)} 跳转到未登记页面: ${m[1]}`);
  }
}

// ---------- 图标 / 本地图片引用 ----------
const iconDir = path.join(MP, 'assets', 'icons');
const iconFiles = new Set(fs.readdirSync(iconDir).map((x) => x.toLowerCase()));
for (const f of [...pageFiles, ...jsFiles]) {
  const src = read(f);
  for (const m of src.matchAll(/\/assets\/icons\/([A-Za-z0-9_-]+\.png)/g)) {
    ok(iconFiles.has(m[1].toLowerCase()), `${rel(f)} 引用不存在的图标: ${m[1]}`);
  }
  for (const m of src.matchAll(/\/assets\/(?!icons\/)([A-Za-z0-9_\-/.]+\.(?:png|jpg|jpeg|webp|gif))/gi)) {
    ok(exists(path.join(MP, m[0].replace(/^\//, ''))), `${rel(f)} 引用不存在的本地图片: ${m[0]}`);
  }
}

// ---------- WXML 检查 ----------
const wxmlForbidden = [
  { re: /\.slice\s*\(/, msg: 'WXML 中禁止调用 slice()' },
  { re: /\.toFixed\s*\(/, msg: 'WXML 中禁止调用 toFixed()' },
  { re: /\.map\s*\(/, msg: 'WXML 中禁止调用 map()' },
  { re: /\.filter\s*\(/, msg: 'WXML 中禁止调用 filter()' },
  { re: /\.replace\s*\(/, msg: 'WXML 中禁止调用 replace()' }
];
for (const f of pageFiles) {
  const src = read(f);
  for (const rule of wxmlForbidden) {
    if (rule.re.test(src)) errors.push(`${rel(f)}: ${rule.msg}`);
    checks++;
  }
  // wx:for 必须有 wx:key
  for (const m of src.matchAll(/<[a-zA-Z-]+[^>]*wx:for=[^>]*>/g)) {
    if (!/wx:key=/.test(m[0])) warnings.push(`${rel(f)}: wx:for 缺少 wx:key (${m[0].slice(0, 60)}...)`);
    checks++;
  }
  // 事件绑定必须在 js 中定义
  const jsPath = f.replace(/\.wxml$/, '.js');
  const jsSrc = exists(jsPath) ? read(jsPath) : '';
  const handlers = new Set();
  for (const m of jsSrc.matchAll(/^\s+(?:async\s+)?([A-Za-z_$][\w$]*)\s*\(/gm)) handlers.add(m[1]);
  for (const m of jsSrc.matchAll(/([A-Za-z_$][\w$]*)\s*:\s*(?:async\s*)?function/g)) handlers.add(m[1]);
  for (const m of src.matchAll(/(?:bind|catch)[:a-z]*\s*=\s*"([A-Za-z_$][\w$]*)"/g)) {
    ok(handlers.has(m[1]), `${rel(f)} 绑定的事件 ${m[1]} 在 ${rel(jsPath)} 中不存在`);
  }
  // 组件标签（非内置）必须有对应 usingComponents
  const pageJsonPath = f.replace(/\.wxml$/, '.json');
  let pageJson = {};
  if (exists(pageJsonPath)) {
    try {
      pageJson = JSON.parse(read(pageJsonPath));
    } catch (e) {}
  }
  const usedComponents = new Set(Object.keys(pageJson.usingComponents || {}));
  const builtins = new Set([
    'view', 'text', 'image', 'button', 'input', 'textarea', 'picker', 'picker-view', 'picker-view-column',
    'scroll-view', 'swiper', 'swiper-item', 'block', 'slot', 'navigator', 'icon', 'rich-text', 'progress',
    'checkbox', 'checkbox-group', 'radio', 'radio-group', 'switch', 'slider', 'form', 'label', 'canvas',
    'video', 'map', 'cover-view', 'cover-image', 'movable-area', 'movable-view', 'camera', 'live-player',
    'web-view', 'ad', 'official-account', 'open-data', 'functional-page-navigator', 'audio', 'page-meta',
    'navigation-bar', 'match-media', 'page-container', 'share-element', 'root-portal', 'grid-view',
    'list-view', 'sticky-header', 'sticky-section'
  ]);
  const tags = new Set([...src.matchAll(/<([a-z][a-z0-9-]*)[\s/>]/g)].map((m) => m[1]));
  for (const tag of tags) {
    if (builtins.has(tag)) continue;
    ok(
      usedComponents.has(tag) || Object.prototype.hasOwnProperty.call(globalComponents, tag),
      `${rel(f)} 使用了未注册组件 <${tag}>`
    );
  }
  if (src.includes('localStorage') || src.includes('document.') || src.includes('window.')) {
    errors.push(`${rel(f)} 含浏览器 API`);
    checks++;
  }
}

// ---------- 文案禁忌 ----------
const bannedText = ['演示数据', '示例数据', '测试数据', '占位图', 'TODO', 'FIXME'];
for (const f of [...pageFiles, ...jsFiles]) {
  const src = read(f);
  for (const word of bannedText) {
    if (src.includes(word)) warnings.push(`${rel(f)} 出现禁用文案: ${word}`);
    checks++;
  }
}

// ---------- 包体积 ----------
function sizeOf(dir) {
  let total = 0;
  for (const f of walk(dir)) total += fs.statSync(f).size;
  return total;
}
const subRoots = subpackages.map((s) => path.join(MP, s.root));
let mainSize = 0;
for (const f of files) {
  if (subRoots.some((r) => f.startsWith(r))) continue;
  mainSize += fs.statSync(f).size;
}
ok(mainSize <= 2 * 1024 * 1024, `主包超过 2MB: ${(mainSize / 1024 / 1024).toFixed(2)}MB`);
for (const r of subRoots) {
  const size = sizeOf(r);
  ok(size <= 2 * 1024 * 1024, `分包 ${rel(r)} 超过 2MB: ${(size / 1024 / 1024).toFixed(2)}MB`);
}
const totalSize = files.reduce((sum, f) => sum + fs.statSync(f).size, 0);

// ---------- 输出 ----------
console.log(`\nRICH Millet 小程序静态检查`);
console.log(`页面 ${allPages.size} 个（分包 ${subpackages.length} 个），文件 ${files.length} 个`);
console.log(`主包 ${(mainSize / 1024).toFixed(0)} KB，总包 ${(totalSize / 1024).toFixed(0)} KB`);
console.log(`检查项 ${checks} 项：错误 ${errors.length}，警告 ${warnings.length}`);
if (warnings.length) {
  console.log('\n警告:');
  for (const w of warnings.slice(0, 60)) console.log('  ! ' + w);
  if (warnings.length > 60) console.log(`  ... 其余 ${warnings.length - 60} 条省略`);
}
if (errors.length) {
  console.log('\n错误:');
  for (const e of errors) console.log('  x ' + e);
  process.exit(1);
}
console.log('\n全部通过');
