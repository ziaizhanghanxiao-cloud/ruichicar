import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { get, post, startTestServer } from './helpers.mjs';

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

test('销售登录后可读取 4 页信件，未登录不可读取', async () => {
  const unauth = await get(ctx, '/api/sales/notice');
  assert.equal(unauth.status, 401);

  const { token } = await loginSales('notice-sales-openid-a');
  const notice = await get(ctx, '/api/sales/notice', { token });
  assert.equal(notice.status, 200, notice.text);
  assert.equal(notice.json.data.pages.length, 4);
  assert.equal(notice.json.data.dismissed, false);
  assert.match(notice.json.data.pages[0].blocks[0].segments[0].text, /小米车主/);
  assert.match(
    notice.json.data.pages[3].blocks[1].segments.map((s) => s.text).join(''),
    /本方案价格对外一致/,
  );
});

test('不再提醒按销售账号保存，另一销售仍会收到', async () => {
  const a = await loginSales('notice-sales-openid-b');
  const b = await loginSales('notice-sales-openid-c');

  const dismissed = await post(ctx, '/api/sales/notice/dismiss', {}, { token: a.token });
  assert.equal(dismissed.status, 200, dismissed.text);

  const againA = await get(ctx, '/api/sales/notice', { token: a.token });
  assert.equal(againA.json.data.dismissed, true);

  const againB = await get(ctx, '/api/sales/notice', { token: b.token });
  assert.equal(againB.json.data.dismissed, false);
  assert.equal(againB.json.data.pages.length, 4);
});
