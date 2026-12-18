import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { get, seedCatalog, startTestServer } from './helpers.mjs';

let ctx;
before(async () => {
  ctx = await startTestServer();
});
beforeEach(async () => {
  await ctx.reset();
});
after(async () => {
  await ctx.close();
});

test('合作品牌馆只返回有产品的品牌', async () => {
  const empty = await get(ctx, '/api/brand-hall');
  assert.equal(empty.status, 200, empty.text);
  assert.deepEqual(empty.json.data.items, []);

  const seed = await seedCatalog(ctx);
  const res = await get(ctx, '/api/brand-hall');
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.data.items.length, 1);
  const item = res.json.data.items[0];
  assert.equal(item.id, seed.productBrandId);
  assert.equal(item.name, '威固');
  assert.equal(item.logo.id, seed.brandLogoId);
  assert.equal(item.productCount, 1);
  assert.equal(item.serviceCount, 1);
});

test('品牌服务类型返回服务图片、品牌推荐语和产品数量', async () => {
  const seed = await seedCatalog(ctx);
  const res = await get(ctx, `/api/brands/${seed.productBrandId}/services`);
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.data.brand.name, '威固');
  assert.equal(res.json.data.items.length, 1);
  const item = res.json.data.items[0];
  assert.equal(item.id, seed.serviceTypeId);
  assert.equal(item.name, '窗膜');
  assert.equal(item.recommend, '高端窗膜代表，隔热性能强悍。');
  assert.equal(item.productCount, 1);
  assert.equal(item.image.id, seed.typeImageId);
});

test('产品页品牌列表支持按车型过滤', async () => {
  const seed = await seedCatalog(ctx);
  const res = await get(ctx, `/api/product-brands?vehicleModelId=${seed.vehicleModelId}`);
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.data.length, 1);
  assert.equal(res.json.data[0].id, seed.productBrandId);
});

test('不存在的品牌返回 404', async () => {
  const res = await get(ctx, '/api/brands/999999/services');
  assert.equal(res.status, 404);
});
