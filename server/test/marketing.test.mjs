import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  get,
  loginStaff,
  patch,
  post,
  seedCatalog,
  startTestServer,
} from './helpers.mjs';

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

async function loginSales(code = 'sales-test-openid-001') {
  const res = await post(ctx, '/api/auth/sales-wx', {}, { headers: { 'x-wx-openid': code } });
  assert.equal(res.status, 200, res.text);
  return res.json.data;
}

test('销售首次微信登录自动创建账号并生成唯一8位邀请码', async () => {
  const first = await loginSales('sales-openid-a');
  const second = await loginSales('sales-openid-b');
  assert.match(first.user.inviteCode, /^\d{8}$/);
  assert.match(second.user.inviteCode, /^\d{8}$/);
  assert.notEqual(first.user.inviteCode, second.user.inviteCode);
  const again = await loginSales('sales-openid-a');
  assert.equal(again.user.id, first.user.id);
  assert.equal(again.user.inviteCode, first.user.inviteCode);
});

test('门店名称首次可填，30天内第二次修改被拒绝', async () => {
  const { token, user } = await loginSales('sales-store-openid');
  const first = await patch(ctx, '/api/sales/store', { storeName: '小米汽车爱情海购物中心' }, { token });
  assert.equal(first.status, 200, first.text);
  assert.equal(first.json.data.user.storeName, '小米汽车爱情海购物中心');
  assert.ok(first.json.data.user.storeNameNextChangeAt);
  const second = await patch(ctx, '/api/sales/store', { storeName: '另一个门店' }, { token });
  assert.equal(second.status, 400);
  const me = await get(ctx, '/api/sales/me', { token });
  assert.equal(me.json.data.user.id, user.id);
});

test('卡券默认发放给已有销售和新销售，且产品详情可查专属优惠', async () => {
  const staff = await loginStaff(ctx);
  const sales = await loginSales('sales-coupon-openid');
  const catalog = await seedCatalog(ctx);
  const created = await post(
    ctx,
    '/api/admin/coupons',
    {
      name: '威固指定产品尊享9折优惠',
      productText: '尊享9折优惠',
      scopeType: 'product',
      discountType: 'percent',
      discountValue: 90,
      productIds: [catalog.productId],
    },
    { token: staff.token },
  );
  assert.equal(created.status, 200, created.text);
  const couponId = created.json.data.id;

  const list = await get(ctx, '/api/sales/coupons', { token: sales.token });
  assert.equal(list.status, 200);
  const coupon = list.json.data.items.find((item) => Number(item.id) === Number(couponId));
  assert.ok(coupon);
  assert.equal(coupon.products[0].id, catalog.productId);

  const applicable = await get(ctx, '/api/sales/coupons/applicable?productId=' + catalog.productId, {
    token: sales.token,
  });
  assert.equal(applicable.status, 200);
  assert.equal(applicable.json.data.items[0].discountType, 'percent');
  assert.equal(applicable.json.data.items[0].discountedPrice, Math.round(387500 * 0.9));

  const another = await loginSales('sales-coupon-new-openid');
  const newList = await get(ctx, '/api/sales/coupons', { token: another.token });
  assert.ok(newList.json.data.items.some((item) => Number(item.id) === Number(couponId)));
});

test('邀请码核销返回销售与全部可用卡券，并写入操作记录', async () => {  const staff = await loginStaff(ctx);
  const sales = await loginSales('sales-verify-openid');
  const catalog = await seedCatalog(ctx);
  await post(
    ctx,
    '/api/admin/coupons',
    {
      name: '免费洗车券',
      productText: '免费洗车',
      scopeType: 'general',
      discountType: 'free',
      discountValue: 0,
      productIds: [],
    },
    { token: staff.token },
  );
  const verify = await post(
    ctx,
    '/api/admin/invite-codes/verify',
    { inviteCode: sales.user.inviteCode, remark: '客户王先生，免费洗车' },
    { token: staff.token },
  );
  assert.equal(verify.status, 200, verify.text);
  assert.equal(verify.json.data.sales.id, sales.user.id);
  assert.ok(verify.json.data.coupons.length >= 1);
  assert.equal(verify.json.data.sales.storeName || '', '');

  const logs = await get(ctx, '/api/admin/operation-logs', { token: staff.token });
  assert.equal(logs.status, 200);
  assert.ok(
    logs.json.data.items.some(
      (item) => item.action === 'invite_verify' && item.inviteCode === sales.user.inviteCode,
    ),
  );
});

test('卡券合并、销售注销和销售 token 失效', async () => {
  const staff = await loginStaff(ctx);
  const sales = await loginSales('sales-merge-openid');
  const catalog = await seedCatalog(ctx);
  const a = await post(
    ctx,
    '/api/admin/coupons',
    {
      name: '合并目标券',
      productText: '尊享优惠',
      scopeType: 'product',
      discountType: 'percent',
      discountValue: 90,
      productIds: [catalog.productId],
    },
    { token: staff.token },
  );
  const b = await post(
    ctx,
    '/api/admin/coupons',
    {
      name: '待合并券',
      productText: '尊享优惠',
      scopeType: 'product',
      discountType: 'percent',
      discountValue: 90,
      productIds: [catalog.productId],
    },
    { token: staff.token },
  );
  assert.equal(a.status, 200, a.text);
  assert.equal(b.status, 200, b.text);
  const merged = await post(
    ctx,
    '/api/admin/coupons/merge',
    { targetId: a.json.data.id, sourceIds: [b.json.data.id] },
    { token: staff.token },
  );
  assert.equal(merged.status, 200, merged.text);
  const logs = await get(ctx, '/api/admin/operation-logs?action=coupon_merge', { token: staff.token });
  assert.ok(logs.json.data.items.length >= 1);

  const logout = await post(ctx, '/api/sales/logout', {}, { token: sales.token });
  assert.equal(logout.status, 200);
  assert.equal((await get(ctx, '/api/sales/me', { token: sales.token })).status, 401);
  const fresh = await loginSales('sales-merge-openid');
  assert.equal(fresh.user.id, sales.user.id);
  const deleted = await post(ctx, '/api/sales/delete', {}, { token: fresh.token });
  assert.equal(deleted.status, 200);
  const blocked = await post(ctx, '/api/auth/sales-wx', {}, { headers: { 'x-wx-openid': 'sales-merge-openid' } });
  assert.equal(blocked.status, 403);
});

test('产品车型适用性过滤与品牌关键词搜索', async () => {
  const staff = await loginStaff(ctx);
  const catalog = await seedCatalog(ctx);
  const created = await post(
    ctx,
    '/api/admin/products',
    {
      name: '仅YU7适用产品',
      serviceTypeId: catalog.serviceTypeId,
      brandId: catalog.productBrandId,
      price: 1000,
      recommend: '御风而行 专车专用',
      description: '仅适用于 YU7',
      tips: '',
      discounts: [],
      cases: [{ mediaId: catalog.caseMediaId }],
      specs: [],
      detailBlocks: [],
      relatedBlocks: [],
      applicableVehicleModelIds: [catalog.vehicleModelId],
      sort: 0,
      status: 1,
    },
    { token: staff.token },
  );
  assert.equal(created.status, 200, created.text);
  assert.deepEqual(created.json.data.applicableVehicleModelIds, [catalog.vehicleModelId]);

  const matched = await get(
    ctx,
    `/api/products?vehicleModelId=${catalog.vehicleModelId}&keyword=${encodeURIComponent('威固')}`,
  );
  assert.equal(matched.status, 200);
  assert.equal(matched.json.data.total, 2);
  const filteredOut = await get(ctx, '/api/products?vehicleModelId=999999&keyword=' + encodeURIComponent('威固'));
  assert.equal(filteredOut.status, 200);
  assert.equal(filteredOut.json.data.total, 1);
  const byRecommend = await get(ctx, '/api/products?keyword=' + encodeURIComponent('御风而行'));
  assert.equal(byRecommend.status, 200);
  assert.equal(byRecommend.json.data.total, 1);
});
