import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { get, loginStaff, post, seedCatalog, startTestServer } from './helpers.mjs';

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

async function loginSales(openid) {
  const res = await post(ctx, '/api/auth/sales-wx', {}, { headers: { 'x-wx-openid': openid } });
  assert.equal(res.status, 200, res.text);
  return res.json.data;
}

async function createCoupon(staffToken, catalog, overrides = {}) {
  const res = await post(
    ctx,
    '/api/admin/coupons',
    Object.assign(
      {
        name: '500元代金券',
        productText: '车衣专属优惠',
        scopeType: 'product',
        discountType: 'amount',
        discountValue: 50000,
        productIds: [catalog.productId],
      },
      overrides,
    ),
    { token: staffToken },
  );
  assert.equal(res.status, 200, res.text);
  return res.json.data;
}

test('首页尊享优惠返回优惠、力度、适用数量和产品首图', async () => {
  const staff = await loginStaff(ctx);
  const catalog = await seedCatalog(ctx);
  const sales = await loginSales('benefit-sales-openid');
  const coupon = await createCoupon(staff.token, catalog);

  const res = await get(ctx, '/api/sales/benefits', { token: sales.token });
  assert.equal(res.status, 200, res.text);
  const item = res.json.data.items.find((row) => Number(row.id) === Number(coupon.id));
  assert.ok(item);
  assert.equal(item.name, '500元代金券');
  assert.equal(item.discountType, 'amount');
  assert.equal(item.discountLabel, '立减 ¥500');
  assert.equal(item.scopeLabel, '指定产品');
  assert.equal(item.productCount, 1);
  assert.equal(item.products.length, 1);
  assert.equal(item.products[0].id, catalog.productId);
  assert.ok(item.products[0].cover && item.products[0].cover.url);
});

test('通用优惠包含全部在售产品，并支持适用产品分页', async () => {
  const staff = await loginStaff(ctx);
  const catalog = await seedCatalog(ctx);
  const sales = await loginSales('benefit-general-sales-openid');
  const coupon = await createCoupon(staff.token, catalog, {
    name: '全店通用优惠',
    productText: '全店可享',
    scopeType: 'general',
    discountType: 'percent',
    discountValue: 90,
    productIds: [],
  });

  const summary = await get(ctx, '/api/sales/benefits', { token: sales.token });
  const item = summary.json.data.items.find((row) => Number(row.id) === Number(coupon.id));
  assert.ok(item);
  assert.equal(item.scopeLabel, '通用优惠');
  assert.equal(item.discountLabel, '9折');
  assert.equal(item.productCount, 1);

  const list = await get(
    ctx,
    `/api/sales/benefits/${coupon.id}/products?page=1&pageSize=20`,
    { token: sales.token },
  );
  assert.equal(list.status, 200, list.text);
  assert.equal(list.json.data.coupon.id, coupon.id);
  assert.equal(list.json.data.total, 1);
  assert.equal(list.json.data.items.length, 1);
  assert.equal(list.json.data.items[0].discountedPrice, Math.round(387500 * 0.9));
});

test('尊享优惠需销售登录，不存在的优惠返回 404', async () => {
  const unauth = await get(ctx, '/api/sales/benefits');
  assert.equal(unauth.status, 401);

  const sales = await loginSales('benefit-empty-sales-openid');
  const res = await get(ctx, '/api/sales/benefits/999999/products', { token: sales.token });
  assert.equal(res.status, 404);
});
