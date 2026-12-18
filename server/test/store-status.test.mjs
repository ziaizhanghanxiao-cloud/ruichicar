import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { get, startTestServer } from './helpers.mjs';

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

function shanghaiMinutes() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const hour = Number(parts.find((part) => part.type === 'hour')?.value || 0) % 24;
  const minute = Number(parts.find((part) => part.type === 'minute')?.value || 0);
  return hour * 60 + minute;
}

function hm(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

async function setStoreHours(openTime, closeTime, openStatus) {
  await ctx.pool.query(
    'UPDATE store SET open_time = ?, close_time = ?, open_status = ? WHERE id = 1',
    [openTime, closeTime, openStatus],
  );
}

test('门店状态会按当前营业时间自动显示休息中', async () => {
  const now = shanghaiMinutes();
  let open = 0;
  let close = 1;
  if (now < 1) {
    open = 2;
    close = 3;
  }
  await setStoreHours(hm(open), hm(close), 1);
  const res = await get(ctx, '/api/store');
  assert.equal(res.status, 200);
  assert.equal(res.json.data.openStatus, 0);
  assert.equal(res.json.data.statusText, '休息中');
  assert.equal(res.json.data.hoursText, `每天 ${hm(open)}—${hm(close)}`);
});

test('营业时间内手动开关仍然生效', async () => {
  const now = shanghaiMinutes();
  if (now >= 1438) {
    await setStoreHours('00:00', '23:59', 1);
    const closedRes = await get(ctx, '/api/store');
    assert.equal(closedRes.json.data.openStatus, 0);
    assert.equal(closedRes.json.data.statusText, '休息中');
    return;
  }
  const open = Math.max(0, now - 30);
  const close = Math.min(1438, now + 30);
  await setStoreHours(hm(open), hm(close), 1);
  const openRes = await get(ctx, '/api/store');
  assert.equal(openRes.json.data.openStatus, 1);
  assert.equal(openRes.json.data.statusText, '营业中');

  await setStoreHours(hm(open), hm(close), 0);
  const closedRes = await get(ctx, '/api/store');
  assert.equal(closedRes.json.data.openStatus, 0);
  assert.equal(closedRes.json.data.statusText, '休息中');
});
