import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, get, request } from './helpers.mjs';

let ctx;
before(async () => {
  ctx = await startTestServer();
});
after(async () => {
  await ctx.close();
});

test('健康检查返回 ok/db/time 与统一信封', async () => {
  const res = await get(ctx, '/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.data.status, 'ok');
  assert.equal(res.json.data.db, 'ok');
  assert.ok(!Number.isNaN(Date.parse(res.json.data.time)));
  assert.equal(res.headers.get('content-type').includes('application/json'), true);
});

test('每个响应带 12 位 hex 的 X-Request-Id 且各不相同', async () => {
  const first = await get(ctx, '/api/health');
  const second = await get(ctx, '/api/health');
  const idA = first.headers.get('x-request-id');
  const idB = second.headers.get('x-request-id');
  assert.match(idA, /^[0-9a-f]{12}$/);
  assert.match(idB, /^[0-9a-f]{12}$/);
  assert.notEqual(idA, idB);
});

test('未知路由返回 404 接口不存在', async () => {
  const res = await get(ctx, '/api/not-exists');
  assert.equal(res.status, 404);
  assert.equal(res.json.ok, false);
  assert.equal(res.json.error.code, 'NOT_FOUND');
  assert.equal(res.json.error.message, '接口不存在');
});

test('根路径未知路由同样 404', async () => {
  const res = await get(ctx, '/definitely-missing');
  assert.equal(res.status, 404);
  assert.equal(res.json.error.code, 'NOT_FOUND');
});

test('非法 JSON 请求体返回 400 请求格式不正确', async () => {
  const res = await request(ctx, 'POST', '/api/staff/login', {
    rawBody: '{"phone": "138',
    headers: { 'content-type': 'application/json' },
  });
  assert.equal(res.status, 400);
  assert.equal(res.json.ok, false);
  assert.equal(res.json.error.code, 'VALIDATION');
  assert.equal(res.json.error.message, '请求格式不正确');
});

test('健康检查不泄漏技术细节且无需 token', async () => {
  const res = await request(ctx, 'GET', '/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-powered-by'), null);
});

test('媒体路径不存在返回中文 404', async () => {
  const res = await get(ctx, '/media/0123456789abcdef0123456789abcdef');
  assert.equal(res.status, 404);
  assert.equal(res.json.error.code, 'NOT_FOUND');
});
