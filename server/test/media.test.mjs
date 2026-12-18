import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  get,
  loginStaff,
  pngBase64,
  pngBuffer,
  post,
  request,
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

test('内容管理上传 PNG：返回 32 位 id 与绝对 URL，宽高正确', async () => {
  const { token } = await loginStaff(ctx);
  const res = await post(
    ctx,
    '/api/admin/media',
    { data: pngBase64({ seed: 1, width: 12, height: 8 }), mime: 'image/png', width: 12, height: 8 },
    { token },
  );
  assert.equal(res.status, 200);
  const data = res.json.data;
  assert.match(data.id, /^[0-9a-f]{32}$/);
  assert.match(data.url, new RegExp(`^http://127\\.0\\.0\\.1:\\d+/media/${data.id}\\.png$`));
  assert.equal(data.width, 12);
  assert.equal(data.height, 8);
});

test('GET /media/:id 返回 200、正确 Content-Type、immutable 缓存与 ETag', async () => {
  const { token } = await loginStaff(ctx);
  const upload = await post(
    ctx,
    '/api/admin/media',
    { data: pngBase64({ seed: 3 }), mime: 'image/png' },
    { token },
  );
  const { id } = upload.json.data;
  const res = await get(ctx, `/media/${id}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  assert.equal(res.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.match(res.headers.get('etag'), /^"[0-9a-f]{64}"$/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.buffer.length, pngBuffer({ seed: 3 }).length);
});

test('GET /api/media/:id/base64 返回 callContainer 可用的 base64 JSON', async () => {
  const { token } = await loginStaff(ctx);
  const upload = await post(
    ctx,
    '/api/admin/media',
    { data: pngBase64({ seed: 31, width: 7, height: 5 }), mime: 'image/png', width: 7, height: 5 },
    { token },
  );
  const { id } = upload.json.data;
  const res = await get(ctx, `/api/media/${id}/base64`);
  assert.equal(res.status, 200);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.data.mime, 'image/png');
  assert.equal(res.json.data.width, 7);
  assert.equal(res.json.data.height, 5);
  assert.equal(
    Buffer.from(res.json.data.data, 'base64').equals(pngBuffer({ seed: 31, width: 7, height: 5 })),
    true,
  );
});

test('base64 媒体接口支持 offset/limit 分块，拼接后与原图完全一致', async () => {
  const { token } = await loginStaff(ctx);
  const buffer = pngBuffer({ seed: 41, width: 7, height: 5 });
  const upload = await post(
    ctx,
    '/api/admin/media',
    { data: buffer.toString('base64'), mime: 'image/png', width: 7, height: 5 },
    { token },
  );
  assert.equal(upload.status, 200, upload.text);
  const { id } = upload.json.data;

  const first = await get(ctx, `/api/media/${id}/base64?offset=0&limit=15`);
  assert.equal(first.status, 200, first.text);
  assert.equal(first.json.data.size, buffer.length);
  assert.equal(first.json.data.offset, 0);
  assert.equal(first.json.data.nextOffset, 15);
  assert.deepEqual(Buffer.from(first.json.data.data, 'base64'), buffer.subarray(0, 15));

  const parts = [first.json.data.data];
  let offset = first.json.data.nextOffset;
  while (offset < buffer.length) {
    const res = await get(ctx, `/api/media/${id}/base64?offset=${offset}&limit=15`);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.json.data.offset, offset);
    parts.push(res.json.data.data);
    offset = res.json.data.nextOffset;
  }
  assert.deepEqual(Buffer.from(parts.join(''), 'base64'), buffer);

  const viaPost = await post(
    ctx,
    `/api/media/${id}/base64`,
    { offset: 0, limit: 15 },
    {},
  );
  assert.equal(viaPost.status, 200, viaPost.text);
  assert.equal(viaPost.json.data.offset, 0);
  assert.equal(viaPost.json.data.nextOffset, 15);
  assert.deepEqual(Buffer.from(viaPost.json.data.data, 'base64'), buffer.subarray(0, 15));
});

test('云文件信息接口返回 fileID，旧图返回空字符串', async () => {
  const { token } = await loginStaff(ctx);
  const upload = await post(
    ctx,
    '/api/admin/media',
    { data: pngBase64({ seed: 61 }), mime: 'image/png' },
    { token },
  );
  assert.equal(upload.status, 200, upload.text);
  const { id } = upload.json.data;

  const empty = await get(ctx, `/api/media/${id}/cloud-file`);
  assert.equal(empty.status, 200, empty.text);
  assert.equal(empty.json.data.cloudFileId, '');

  await ctx.pool.query('UPDATE media SET cloud_file_id = ? WHERE id = ?', [
    'cloud://test-env.bucket/rich-millet/test.png',
    id,
  ]);
  const filled = await get(ctx, `/api/media/${id}/cloud-file`);
  assert.equal(filled.status, 200, filled.text);
  assert.equal(filled.json.data.cloudFileId, 'cloud://test-env.bucket/rich-millet/test.png');
});

test('/media/:id.png 与 /media/:id.jpg 扩展名兼容且忽略扩展名', async () => {
  const { token } = await loginStaff(ctx);
  const upload = await post(
    ctx,
    '/api/admin/media',
    { data: pngBase64({ seed: 4 }), mime: 'image/png' },
    { token },
  );
  const { id } = upload.json.data;
  for (const ext of ['png', 'jpg', 'jpeg', 'webp']) {
    const res = await get(ctx, `/media/${id}.${ext}`);
    assert.equal(res.status, 200, ext);
    assert.equal(res.headers.get('content-type'), 'image/png');
  }
});

test('If-None-Match 命中返回 304 且无响应体', async () => {
  const { token } = await loginStaff(ctx);
  const upload = await post(
    ctx,
    '/api/admin/media',
    { data: pngBase64({ seed: 5 }), mime: 'image/png' },
    { token },
  );
  const { id } = upload.json.data;
  const first = await get(ctx, `/media/${id}`);
  const etag = first.headers.get('etag');
  const second = await get(ctx, `/media/${id}`, { headers: { 'if-none-match': etag } });
  assert.equal(second.status, 304);
  assert.equal(second.text, '');
});

test('同一内容重复上传按 sha256 去重返回相同 id', async () => {
  const { token } = await loginStaff(ctx);
  const payload = { data: pngBase64({ seed: 7 }), mime: 'image/png' };
  const first = await post(ctx, '/api/admin/media', payload, { token });
  const second = await post(ctx, '/api/admin/media', payload, { token });
  assert.equal(first.json.data.id, second.json.data.id);
  const count = (await ctx.pool.query('SELECT COUNT(*) AS n FROM media'))[0][0];
  assert.equal(Number(count.n), 1);
});

test('员工 token 也可以上传媒体', async () => {
  const staff = await loginStaff(ctx);
  const res = await post(
    ctx,
    '/api/admin/media',
    { data: pngBase64({ seed: 8 }), mime: 'image/png', width: 3, height: 3 },
    { token: staff.token },
  );
  assert.equal(res.status, 200);
  assert.equal(res.json.data.width, 3);
  assert.equal((await get(ctx, `/media/${res.json.data.id}`)).status, 200);
});

test('mime 与真实内容不一致返回 400', async () => {
  const { token } = await loginStaff(ctx);
  const res = await post(
    ctx,
    '/api/admin/media',
    { data: pngBase64({ seed: 9 }), mime: 'image/jpeg' },
    { token },
  );
  assert.equal(res.status, 400);
  assert.equal(res.json.error.message, '图片格式与文件内容不一致');
});

test('不支持的 mime 返回 400', async () => {
  const { token } = await loginStaff(ctx);
  const res = await post(
    ctx,
    '/api/admin/media',
    { data: pngBase64({ seed: 10 }), mime: 'image/gif' },
    { token },
  );
  assert.equal(res.status, 400);
  assert.equal(res.json.error.message, '仅支持 JPG、PNG、WEBP 格式的图片');
});

test('非法 base64 返回 400', async () => {
  const { token } = await loginStaff(ctx);
  for (const data of ['', 'not-base64!!', 'aGVsbG8']) {
    const res = await post(ctx, '/api/admin/media', { data, mime: 'image/png' }, { token });
    assert.equal(res.status, 400);
    assert.equal(res.json.error.code, 'VALIDATION');
  }
});

test('超过 20MB 返回 400 图片过大', async () => {
  const { token } = await loginStaff(ctx);
  const big = Buffer.alloc(20 * 1024 * 1024 + 8);
  big[0] = 0x89;
  big[1] = 0x50;
  big[2] = 0x4e;
  big[3] = 0x47;
  big[4] = 0x0d;
  big[5] = 0x0a;
  big[6] = 0x1a;
  big[7] = 0x0a;
  const res = await post(
    ctx,
    '/api/admin/media',
    { data: big.toString('base64'), mime: 'image/png' },
    { token },
  );
  assert.equal(res.status, 400);
  assert.equal(res.json.error.message, '图片超过 20MB，请选择更小的原图');
});

test('宽高非法返回 400', async () => {
  const { token } = await loginStaff(ctx);
  for (const width of [0, -1, 99999, 'abc']) {
    const res = await post(
      ctx,
      '/api/admin/media',
      { data: pngBase64({ seed: 11 }), mime: 'image/png', width },
      { token },
    );
    assert.equal(res.status, 400, String(width));
  }
});

test('未登录上传返回 401', async () => {
  const res = await post(ctx, '/api/admin/media', { data: pngBase64({ seed: 12 }), mime: 'image/png' });
  assert.equal(res.status, 401);
});

test('媒体 id 不存在或格式非法返回 404', async () => {
  for (const path of [
    '/media/00000000000000000000000000000000',
    '/media/nothex',
    '/media/zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz',
  ]) {
    const res = await get(ctx, path);
    assert.equal(res.status, 404, path);
    assert.equal(res.json.error.message, '图片不存在');
  }
});

test('上传 JPEG 魔数被正确识别（Content-Type 与存储一致）', async () => {
  const { token } = await loginStaff(ctx);
  const jpeg = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x03, 0x00, 0x04, 0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9]),
  ]);
  const res = await post(
    ctx,
    '/api/admin/media',
    { data: jpeg.toString('base64'), mime: 'image/jpeg', width: 4, height: 3 },
    { token },
  );
  assert.equal(res.status, 200);
  const media = await get(ctx, `/media/${res.json.data.id}.jpg`);
  assert.equal(media.status, 200);
  assert.equal(media.headers.get('content-type'), 'image/jpeg');
});

test('媒体行记录 created_by 与 size/sha256', async () => {
  const { token } = await loginStaff(ctx);
  const buffer = pngBuffer({ seed: 15, width: 5, height: 4 });
  const upload = await post(
    ctx,
    '/api/admin/media',
    { data: buffer.toString('base64'), mime: 'image/png', width: 5, height: 4 },
    { token },
  );
  const row = (
    await ctx.pool.query('SELECT created_by, size, width, height, sha256 FROM media WHERE id = ?', [
      upload.json.data.id,
    ])
  )[0][0];
  assert.match(row.created_by, /^staff:\d+$/);
  assert.equal(row.size, buffer.length);
  assert.equal(row.width, 5);
  assert.equal(row.height, 4);
  assert.match(row.sha256, /^[0-9a-f]{64}$/);
});

test('二进制 raw 接口可上传图片，避开 callContainer 文本 100KiB 限制', async () => {
  const { token } = await loginStaff(ctx);
  const buffer = pngBuffer({ seed: 88, width: 7, height: 6 });
  const upload = await request(
    ctx,
    'POST',
    '/api/admin/media/raw?mime=image/png&width=7&height=6',
    {
      token,
      headers: { 'content-type': 'image/png' },
      rawBody: buffer,
    },
  );
  assert.equal(upload.status, 200, upload.text);
  assert.equal(upload.json.data.width, 7);
  assert.equal(upload.json.data.height, 6);
  const read = await get(ctx, `/media/${upload.json.data.id}.png`);
  assert.equal(read.status, 200);
  assert.equal(read.headers.get('content-type'), 'image/png');
  assert.equal(read.buffer.length, buffer.length);
});

test('对象存储地址上传只允许受信任的云存储域名', async () => {
  const { token } = await loginStaff(ctx);
  const bad = await post(
    ctx,
    '/api/admin/media/from-url',
    { url: 'https://example.com/a.jpg', mime: 'image/jpeg' },
    { token },
  );
  assert.equal(bad.status, 400);
  assert.match(bad.json.error.message, /图片地址不正确/);
});
