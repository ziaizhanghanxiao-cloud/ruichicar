import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  del,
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

async function loginSales(openid = 'workbench-sales-openid') {
  const res = await post(ctx, '/api/auth/sales-wx', {}, { headers: { 'x-wx-openid': openid } });
  assert.equal(res.status, 200, res.text);
  return res.json.data;
}

test('旧优惠迁移后清空产品 discounts_json，避免停用卡券后仍显示旧优惠', async () => {
  const staff = await loginStaff(ctx);
  const catalog = await seedCatalog(ctx);
  const migrated = await post(ctx, '/api/admin/coupons/migrate-legacy', {}, { token: staff.token });
  assert.equal(migrated.status, 200, migrated.text);
  const [rows] = await ctx.pool.query('SELECT discounts_json FROM products WHERE id = ?', [catalog.productId]);
  assert.equal(rows[0].discounts_json, '[]');
  const coupons = await get(ctx, '/api/admin/coupons', { token: staff.token });
  assert.ok(coupons.json.data.items.length >= 1);
});

test('老板可新增、重置、停用店长，店长不能管理员工', async () => {
  const owner = await loginStaff(ctx);
  const phone = '13900000001';
  const created = await post(
    ctx,
    '/api/admin/staff',
    { name: '测试店长', phone, password: 'Manager123' },
    { token: owner.token },
  );
  assert.equal(created.status, 200, created.text);
  const managerId = created.json.data.staff.id;
  assert.equal(created.json.data.staff.role, 'manager');

  const managerLogin = await post(ctx, '/api/staff/login', { phone, password: 'Manager123' });
  assert.equal(managerLogin.status, 200, managerLogin.text);
  const managerToken = managerLogin.json.data.token;

  const managerList = await get(ctx, '/api/admin/staff', { token: managerToken });
  assert.equal(managerList.status, 403);

  const reset = await patch(
    ctx,
    `/api/admin/staff/${managerId}`,
    { newPassword: 'Manager456' },
    { token: owner.token },
  );
  assert.equal(reset.status, 200, reset.text);
  assert.equal((await get(ctx, '/api/staff/me', { token: managerToken })).status, 401);
  assert.equal((await post(ctx, '/api/staff/login', { phone, password: 'Manager123' })).status, 401);
  assert.equal((await post(ctx, '/api/staff/login', { phone, password: 'Manager456' })).status, 200);

  const disabled = await del(ctx, `/api/admin/staff/${managerId}`, { token: owner.token });
  assert.equal(disabled.status, 200, disabled.text);
  assert.equal((await post(ctx, '/api/staff/login', { phone, password: 'Manager456' })).status, 401);
});

test('商家退出登录会立即让旧员工 token 失效', async () => {
  const owner = await loginStaff(ctx);
  const logout = await post(ctx, '/api/staff/logout', {}, { token: owner.token });
  assert.equal(logout.status, 200, logout.text);
  assert.equal((await get(ctx, '/api/staff/me', { token: owner.token })).status, 401);
  assert.equal((await post(ctx, '/api/staff/login', { phone: '13800000000', password: 'Owner1234' })).status, 200);
});

test('工作台概览返回卡券数、今日核销和最近记录，不返回销售数量', async () => {
  const owner = await loginStaff(ctx);
  const sales = await loginSales('workbench-sales-openid');
  const catalog = await seedCatalog(ctx);
  const coupon = await post(
    ctx,
    '/api/admin/coupons',
    {
      name: '工作台测试券',
      productText: '测试优惠',
      scopeType: 'product',
      discountType: 'percent',
      discountValue: 90,
      productIds: [catalog.productId],
    },
    { token: owner.token },
  );
  assert.equal(coupon.status, 200, coupon.text);
  const verify = await post(
    ctx,
    '/api/admin/invite-codes/verify',
    { inviteCode: sales.user.inviteCode, remark: '工作台测试' },
    { token: owner.token },
  );
  assert.equal(verify.status, 200, verify.text);
  assert.ok(verify.json.data.logId);
  assert.ok(verify.json.data.coupons[0].products[0].originalPrice > 0);
  assert.ok(verify.json.data.coupons[0].products[0].discountedPrice > 0);

  const workbench = await get(ctx, '/api/admin/workbench', { token: owner.token });
  assert.equal(workbench.status, 200, workbench.text);
  assert.ok(workbench.json.data.couponCount >= 1);
  assert.ok(workbench.json.data.verifyToday >= 1);
  assert.ok(workbench.json.data.recent.length >= 1);
  assert.equal(Object.prototype.hasOwnProperty.call(workbench.json.data, 'salesCount'), false);
});

test('销售列表不返回已注销账号，核销记录仍保留', async () => {
  const owner = await loginStaff(ctx);
  const sales = await loginSales('deleted-sales-list-openid');
  const deleted = await post(ctx, '/api/sales/delete', {}, { token: sales.token });
  assert.equal(deleted.status, 200, deleted.text);
  const list = await get(ctx, '/api/admin/sales', { token: owner.token });
  assert.equal(list.status, 200, list.text);
  assert.equal(list.json.data.items.some((item) => item.id === sales.user.id), false);
  const logs = await get(ctx, '/api/admin/operation-logs', { token: owner.token });
  assert.ok(logs.json.data.items.some((item) => item.action === 'sales_delete'));
});
