import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { get, loginStaff, put, startTestServer, uploadTestImage } from './helpers.mjs';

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

test('购车礼遇返回三个固定套餐，价格从低到高且推荐 02', async () => {
  const res = await get(ctx, '/api/rituals');
  assert.equal(res.status, 200, res.text);
  const items = res.json.data.items;
  assert.equal(items.length, 3);
  assert.deepEqual(
    items.map((item) => item.key),
    ['01', '02', '03'],
  );
  assert.deepEqual(
    items.map((item) => item.price),
    [658000, 798000, 998000],
  );
  assert.deepEqual(
    items.map((item) => item.originalPrice),
    [984000, 1087000, 1298000],
  );
  assert.equal(items.filter((item) => item.recommended).length, 1);
  assert.equal(items.find((item) => item.recommended).key, '02');
  assert.equal(items[0].modules.length, 3);
  assert.ok(items[0].giftSummary);
});

test('套餐详情返回已发布的商家内容，未知套餐返回 404', async () => {
  const res = await get(ctx, '/api/rituals/02');
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.data.package.key, '02');
  assert.equal(res.json.data.detail.status, 'published');
  assert.ok(res.json.data.detail.title);
  assert.ok(Array.isArray(res.json.data.detail.blocks));
  assert.ok(res.json.data.detail.blocks.length > 0);

  const missing = await get(ctx, '/api/rituals/99');
  assert.equal(missing.status, 404);
});

test('商家可保存草稿、发布详情，公开接口只返回已发布内容', async () => {
  const staff = await loginStaff(ctx);
  const unauth = await get(ctx, '/api/admin/rituals');
  assert.equal(unauth.status, 401);

  const list = await get(ctx, '/api/admin/rituals', { token: staff.token });
  assert.equal(list.status, 200, list.text);
  assert.equal(list.json.data.items.length, 3);
  const item = list.json.data.items.find((row) => row.package.key === '02');
  assert.equal(item.detail.status, 'published');

  const draft = await put(
    ctx,
    '/api/admin/rituals/02',
    {
      title: '驭光优护详情草稿',
      blocks: [
        { type: 'heading', text: '套餐包含' },
        { type: 'paragraph', text: '这里是一段商家补充的正文。' },
      ],
      status: 'draft',
    },
    { token: staff.token },
  );
  assert.equal(draft.status, 200, draft.text);
  assert.equal(draft.json.data.detail.status, 'draft');

  const hidden = await get(ctx, '/api/rituals/02');
  assert.equal(hidden.status, 200, hidden.text);
  assert.equal(hidden.json.data.detail, null);

  const published = await put(
    ctx,
    '/api/admin/rituals/02',
    {
      title: '驭光优护完整介绍',
      blocks: [
        { type: 'heading', text: '套餐包含' },
        { type: 'paragraph', text: '商家维护的正文内容。' },
        { type: 'list', items: ['车衣：AX K 系列', '窗膜：威固 VE 前挡 + 侧挡'] },
      ],
      status: 'published',
    },
    { token: staff.token },
  );
  assert.equal(published.status, 200, published.text);
  assert.equal(published.json.data.detail.title, '驭光优护完整介绍');

  const detail = await get(ctx, '/api/rituals/02');
  assert.equal(detail.status, 200, detail.text);
  assert.equal(detail.json.data.detail.title, '驭光优护完整介绍');
  assert.equal(detail.json.data.detail.blocks.length, 3);
});

test('详情正文校验非法区块和空列表', async () => {
  const staff = await loginStaff(ctx);
  const badType = await put(
    ctx,
    '/api/admin/rituals/01',
    { title: '测试', blocks: [{ type: 'video', text: 'x' }], status: 'draft' },
    { token: staff.token },
  );
  assert.equal(badType.status, 400);
  assert.equal(badType.json.error.code, 'VALIDATION');

  const emptyList = await put(
    ctx,
    '/api/admin/rituals/01',
    { title: '测试', blocks: [{ type: 'list', items: [] }], status: 'draft' },
    { token: staff.token },
  );
  assert.equal(emptyList.status, 400);

  const emptyTitle = await put(
    ctx,
    '/api/admin/rituals/01',
    { title: '   ', blocks: [{ type: 'paragraph', text: '正文' }], status: 'draft' },
    { token: staff.token },
  );
  assert.equal(emptyTitle.status, 400);
});

test('商家可上传正文图片并在公开详情中返回', async () => {
  const staff = await loginStaff(ctx);
  const image = await uploadTestImage(ctx, staff.token, { seed: 41, width: 16, height: 9 });
  const res = await put(
    ctx,
    '/api/admin/rituals/02',
    {
      title: '带图片的驭光优护',
      blocks: [
        { type: 'paragraph', text: '图片插入在正文中。' },
        { type: 'image', mediaId: image.id, caption: '施工细节' },
      ],
      status: 'published',
    },
    { token: staff.token },
  );
  assert.equal(res.status, 200, res.text);
  const detail = await get(ctx, '/api/rituals/02');
  assert.equal(detail.status, 200, detail.text);
  const imageBlock = detail.json.data.detail.blocks.find((block) => block.type === 'image');
  assert.ok(imageBlock);
  assert.equal(imageBlock.media.id, image.id);
  assert.match(imageBlock.media.url, /\/media\/[0-9a-f]{32}\.(png|jpg|webp)$/);
  assert.equal(imageBlock.caption, '施工细节');
});
