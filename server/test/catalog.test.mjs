import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  del,
  get,
  loginStaff,
  patch,
  post,
  put,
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

function productPayload(catalog, overrides = {}) {
  return {
    name: '测试窗膜产品',
    serviceTypeId: catalog.serviceTypeId,
    brandId: catalog.productBrandId,
    price: 100000,
    priceNote: '起',
    recommend: '测试推荐语',
    description: '测试描述',
    tips: '测试提示',
    discounts: ['优惠一'],
    cases: [{ mediaId: catalog.caseMediaId, caption: '案例图' }],
    specs: [{ label: '品牌', value: '威固' }],
    detailBlocks: [{ type: 'text', text: '详情文字' }],
    relatedBlocks: [],
    sort: 0,
    status: 1,
    ...overrides,
  };
}

test('商家端接口未登录返回 401', async () => {
  for (const [method, path] of [
    ['GET', '/api/admin/vehicle-brands'],
    ['POST', '/api/admin/product-brands'],
  ]) {
    const unauth = await (method === 'GET' ? get(ctx, path) : post(ctx, path, {}));
    assert.equal(unauth.status, 401, path);
  }
});

test('车型品牌与车型 CRUD、每个车型必须带图片、公共接口过滤空品牌', async () => {
  const staff = await loginStaff(ctx);
  const token = staff.token;
  const empty = await post(ctx, '/api/admin/vehicle-brands', { name: '' }, { token });
  assert.equal(empty.status, 400);
  const tooLong = await post(ctx, '/api/admin/vehicle-brands', { name: 'x'.repeat(33) }, { token });
  assert.equal(tooLong.status, 400);

  const brand = await post(
    ctx,
    '/api/admin/vehicle-brands',
    { name: 'xiaomi', nameEn: 'XIAOMI', sort: 0 },
    { token },
  );
  assert.equal(brand.status, 200);
  assert.equal(brand.json.data.name, 'xiaomi');
  assert.equal(brand.json.data.nameEn, 'XIAOMI');
  assert.deepEqual(brand.json.data.models, []);

  const renamed = await patch(
    ctx,
    `/api/admin/vehicle-brands/${brand.json.data.id}`,
    { sort: 5, nameEn: 'XIAOMI EV' },
    { token },
  );
  assert.equal(renamed.status, 200);
  assert.equal(renamed.json.data.sort, 5);
  assert.equal(renamed.json.data.nameEn, 'XIAOMI EV');

  const upload = await post(
    ctx,
    '/api/admin/media',
    { data: (await import('./helpers.mjs')).pngBase64({ seed: 21 }), mime: 'image/png' },
    { token },
  );
  const noImage = await post(
    ctx,
    '/api/admin/vehicle-models',
    { brandId: brand.json.data.id, name: 'YU7' },
    { token },
  );
  assert.equal(noImage.status, 400);
  const badImage = await post(
    ctx,
    '/api/admin/vehicle-models',
    { brandId: brand.json.data.id, name: 'YU7', imageMediaId: 'a'.repeat(32) },
    { token },
  );
  assert.equal(badImage.status, 400);
  const longDesc = await post(
    ctx,
    '/api/admin/vehicle-models',
    { brandId: brand.json.data.id, name: 'YU7', description: 'x'.repeat(81), imageMediaId: upload.json.data.id },
    { token },
  );
  assert.equal(longDesc.status, 400);

  const model = await post(
    ctx,
    '/api/admin/vehicle-models',
    {
      brandId: brand.json.data.id,
      name: 'YU7',
      description: '御风而行',
      imageMediaId: upload.json.data.id,
      sort: 0,
    },
    { token },
  );
  assert.equal(model.status, 200);
  assert.match(model.json.data.image.url, /\/media\//);
  assert.equal(model.json.data.description, '御风而行');

  const emptyBrand = await post(
    ctx,
    '/api/admin/vehicle-brands',
    { name: 'emptyBrand', nameEn: 'EMPTY', sort: 9 },
    { token },
  );
  assert.equal(emptyBrand.status, 200);
  const publicBefore = await get(ctx, '/api/vehicle-brands');
  assert.equal(publicBefore.json.data.length, 1);
  assert.equal(publicBefore.json.data[0].models.length, 1);
  await post(
    ctx,
    '/api/admin/vehicle-models',
    { brandId: brand.json.data.id, name: 'SU7', imageMediaId: upload.json.data.id },
    { token },
  );
  const listed = await get(ctx, '/api/vehicle-brands');
  assert.equal(listed.json.data.length, 1);
  assert.equal(listed.json.data[0].models.length, 2);
  assert.equal(listed.json.data[0].nameEn, 'XIAOMI EV');

  const publicBootstrap = await get(ctx, '/api/bootstrap');
  assert.equal(publicBootstrap.json.data.vehicleBrands.length, 1);
  assert.equal(publicBootstrap.json.data.vehicleBrands[0].models.length, 2);

  const removedModel = await del(ctx, `/api/admin/vehicle-models/${model.json.data.id}`, { token });
  assert.equal(removedModel.status, 200);
  const removedBrand = await del(ctx, `/api/admin/vehicle-brands/${brand.json.data.id}`, { token });
  assert.equal(removedBrand.status, 200);
  const modelsLeft = (await ctx.pool.query('SELECT COUNT(*) AS n FROM vehicle_models'))[0][0];
  assert.equal(Number(modelsLeft.n), 0);
  assert.equal((await del(ctx, `/api/admin/vehicle-brands/${brand.json.data.id}`, { token })).status, 404);
});

test('产品品牌 CRUD：logo 必填、被引用时 409、productCount 正确', async () => {
  const staff = await loginStaff(ctx);
  const token = staff.token;
  const noLogo = await post(ctx, '/api/admin/product-brands', { name: '威固' }, { token });
  assert.equal(noLogo.status, 400);
  const logo = await post(
    ctx,
    '/api/admin/media',
    { data: (await import('./helpers.mjs')).pngBase64({ seed: 22 }), mime: 'image/png' },
    { token },
  );
  const brand = await post(
    ctx,
    '/api/admin/product-brands',
    { name: '威固', logoMediaId: logo.json.data.id, sort: 1 },
    { token },
  );
  assert.equal(brand.status, 200);
  assert.match(brand.json.data.logo.url, /\/media\//);
  assert.equal(brand.json.data.productCount, 0);
  assert.equal(
    (await post(ctx, '/api/admin/product-brands', { name: 'x'.repeat(25), logoMediaId: logo.json.data.id }, { token }))
      .status,
    400,
  );

  const catalog = await seedCatalog(ctx);
  const adminList = await get(ctx, '/api/admin/product-brands', { token });
  const wei = adminList.json.data.find((b) => b.name === '威固');
  assert.equal(wei.productCount, 1);
  const publicBrands = await get(ctx, '/api/product-brands');
  assert.equal(publicBrands.json.data.length, 1);
  assert.equal(publicBrands.json.data[0].productCount, 1);

  const blocked = await del(ctx, `/api/admin/product-brands/${wei.id}`, { token });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.json.error.message, '该品牌正在使用，无法删除');

  await del(ctx, `/api/admin/products/${catalog.productId}`, { token });
  await put(ctx, `/api/admin/service-types/${catalog.serviceTypeId}/brands`, { brands: [] }, { token });
  const removed = await del(ctx, `/api/admin/product-brands/${wei.id}`, { token });
  assert.equal(removed.status, 200);
});

test('服务类型 CRUD：slogan 去空白后必须 8 字、图片必填、品牌关系全量替换与校验', async () => {
  const staff = await loginStaff(ctx);
  const token = staff.token;
  const typeImage = await post(
    ctx,
    '/api/admin/media',
    { data: (await import('./helpers.mjs')).pngBase64({ seed: 23 }), mime: 'image/png' },
    { token },
  );
  const logo = await post(
    ctx,
    '/api/admin/media',
    { data: (await import('./helpers.mjs')).pngBase64({ seed: 24 }), mime: 'image/png' },
    { token },
  );
  const brand = await post(
    ctx,
    '/api/admin/product-brands',
    { name: '威固', logoMediaId: logo.json.data.id },
    { token },
  );
  const brand2 = await post(
    ctx,
    '/api/admin/product-brands',
    { name: '强生', logoMediaId: logo.json.data.id },
    { token },
  );

  const base = { name: '窗膜', intro: '隔热降温不闷车。', imageMediaId: typeImage.json.data.id, sort: 0 };
  const sevenChars = await post(ctx, '/api/admin/service-types', { ...base, slogan: '隔热防晒视野在' }, { token });
  assert.equal(sevenChars.status, 400);
  assert.equal(sevenChars.json.error.message, '标语需为 8 个字');
  const nineChars = await post(ctx, '/api/admin/service-types', { ...base, slogan: '一体铺装 清爽好打理' }, { token });
  assert.equal(nineChars.status, 400);
  const noImage = await post(
    ctx,
    '/api/admin/service-types',
    { name: '窗膜', slogan: '隔热防晒 视野在线', intro: '介绍' },
    { token },
  );
  assert.equal(noImage.status, 400);

  const type = await post(
    ctx,
    '/api/admin/service-types',
    { ...base, slogan: '隔热防晒 视野在线' },
    { token },
  );
  assert.equal(type.status, 200);
  assert.equal(type.json.data.slogan, '隔热防晒 视野在线');
  assert.equal(type.json.data.sort, 0);

  const notArray = await put(ctx, `/api/admin/service-types/${type.json.data.id}/brands`, { brands: 'x' }, { token });
  assert.equal(notArray.status, 400);
  const dup = await put(
    ctx,
    `/api/admin/service-types/${type.json.data.id}/brands`,
    { brands: [{ brandId: brand.json.data.id, recommend: '推荐' }, { brandId: brand.json.data.id, recommend: '推荐2' }] },
    { token },
  );
  assert.equal(dup.status, 400);
  const unknown = await put(
    ctx,
    `/api/admin/service-types/${type.json.data.id}/brands`,
    { brands: [{ brandId: 999999, recommend: '推荐' }] },
    { token },
  );
  assert.equal(unknown.status, 400);
  const emptyRecommend = await put(
    ctx,
    `/api/admin/service-types/${type.json.data.id}/brands`,
    { brands: [{ brandId: brand.json.data.id, recommend: '' }] },
    { token },
  );
  assert.equal(emptyRecommend.status, 400);

  const relations = await put(
    ctx,
    `/api/admin/service-types/${type.json.data.id}/brands`,
    {
      brands: [
        { brandId: brand.json.data.id, recommend: '高端窗膜代表', sort: 0 },
        { brandId: brand2.json.data.id, recommend: '美国老牌窗膜', sort: 1 },
      ],
    },
    { token },
  );
  assert.equal(relations.status, 200);
  assert.equal(relations.json.data.brands.length, 2);
  assert.equal(relations.json.data.brands[0].name, '威固');

  const publicTypes = await get(ctx, '/api/service-types');
  assert.equal(publicTypes.json.data.length, 1);
  assert.equal(publicTypes.json.data[0].brands.length, 2);
  const single = await get(ctx, `/api/service-types/${type.json.data.id}`);
  assert.equal(single.status, 200);
  assert.equal(single.json.data.name, '窗膜');
  assert.equal((await get(ctx, '/api/service-types/999999')).status, 404);

  const catalog = await seedCatalog(ctx);
  const blocked = await del(ctx, `/api/admin/service-types/${catalog.serviceTypeId}`, { token });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.json.error.message, '请先删除该服务类型下的产品');
  await del(ctx, `/api/admin/products/${catalog.productId}`, { token });
  const removed = await del(ctx, `/api/admin/service-types/${catalog.serviceTypeId}`, { token });
  assert.equal(removed.status, 200);
  const leftRelations = (
    await ctx.pool.query('SELECT COUNT(*) AS n FROM service_type_brands WHERE service_type_id = ?', [
      catalog.serviceTypeId,
    ])
  )[0][0];
  assert.equal(Number(leftRelations.n), 0);
});

test('门店信息读取与更新、经纬度成对与范围校验', async () => {
  const staff = await loginStaff(ctx);
  const token = staff.token;
  const store = await get(ctx, '/api/admin/store', { token });
  assert.equal(store.status, 200);
  assert.equal(store.json.data.name, '淮南瑞驰养车');
  assert.equal(store.json.data.openStatus, 1);
  assert.equal(store.json.data.statusText, '营业中');
  assert.equal(store.json.data.hoursText, '每天 08:00—18:30');
  assert.ok(store.json.data.latitude > 32);

  const bad = [
    { name: '' },
    { welcome: 'x'.repeat(81) },
    { openTime: '25:00' },
    { closeTime: '8:30' },
    { openStatus: 2 },
    { latitude: 32.6 },
    { latitude: 91, longitude: 116 },
    { latitude: 32, longitude: 181 },
    { addressName: '新地址', latitude: null, longitude: null },
    { addressDetail: 'x'.repeat(161) },
  ];
  for (const payload of bad) {
    const res = await patch(ctx, '/api/admin/store', payload, { token });
    assert.equal(res.status, 400, JSON.stringify(payload));
  }

  const icon = await post(
    ctx,
    '/api/admin/media',
    { data: (await import('./helpers.mjs')).pngBase64({ seed: 25 }), mime: 'image/png' },
    { token },
  );
  const updated = await patch(
    ctx,
    '/api/admin/store',
    {
      name: '淮南瑞驰养车旗舰店',
      welcome: '欢迎光临',
      iconMediaId: icon.json.data.id,
      openTime: '09:00',
      closeTime: '19:00',
      openStatus: 0,
      addressName: '瑞驰养车',
      addressDetail: '安徽省淮南市田家庵区',
      latitude: 32.6,
      longitude: 117.0,
    },
    { token },
  );
  assert.equal(updated.status, 200);
  assert.equal(updated.json.data.openStatus, 0);
  assert.equal(updated.json.data.statusText, '休息中');
  assert.equal(updated.json.data.hoursText, '每天 09:00—19:00');
  assert.equal(updated.json.data.icon.id, icon.json.data.id);
  assert.ok(updated.json.data.updatedAt);

  const publicStore = await get(ctx, '/api/store');
  assert.equal(publicStore.json.data.name, '淮南瑞驰养车旗舰店');
  assert.equal(publicStore.json.data.openStatus, 0);
  const bootstrap = await get(ctx, '/api/bootstrap');
  assert.equal(bootstrap.json.data.store.name, '淮南瑞驰养车旗舰店');

  const cleared = await patch(
    ctx,
    '/api/admin/store',
    { addressName: '', addressDetail: '', latitude: null, longitude: null },
    { token },
  );
  assert.equal(cleared.status, 200);
  assert.equal(cleared.json.data.latitude, null);
  assert.equal(cleared.json.data.longitude, null);
});

test('产品创建校验：字段范围、JSON 深度校验、媒体存在性', async () => {
  const staff = await loginStaff(ctx);
  const token = staff.token;
  const catalog = await seedCatalog(ctx);
  const bad = [
    { name: '' },
    { name: 'x'.repeat(61) },
    { serviceTypeId: 999999 },
    { brandId: 999999 },
    { price: -1 },
    { price: 10000001 },
    { recommend: '' },
    { recommend: 'x'.repeat(121) },
    { discounts: Array.from({ length: 21 }, (_, i) => `优惠${i}`) },
    { cases: [] },
    { cases: [{ mediaId: 'b'.repeat(32), caption: '' }] },
    { specs: Array.from({ length: 41 }, (_, i) => ({ label: `l${i}`, value: `v${i}` })) },
    { detailBlocks: [{ type: 'video' }] },
    { detailBlocks: [{ type: 'text', text: 'x'.repeat(2001) }] },
    { detailBlocks: [{ type: 'image', mediaId: 'c'.repeat(32) }] },
    { relatedBlocks: Array.from({ length: 61 }, () => ({ type: 'text', text: 'x' })) },
  ];
  for (const payload of bad) {
    const res = await post(ctx, '/api/admin/products', productPayload(catalog, payload), { token });
    assert.equal(res.status, 400, JSON.stringify(payload).slice(0, 80));
    assert.equal(res.json.error.code, 'VALIDATION');
  }

  const created = await post(ctx, '/api/admin/products', productPayload(catalog), { token });
  assert.equal(created.status, 200);
  const detail = created.json.data;
  assert.equal(detail.name, '测试窗膜产品');
  assert.equal(detail.price, 100000);
  assert.equal(detail.status, 1);
  assert.equal(detail.sort, 0);
  assert.equal(detail.serviceType.name, '窗膜');
  assert.equal(detail.brand.name, '威固');
  assert.equal(detail.cases.length, 1);
  assert.match(detail.cases[0].media.url, /\/media\//);
  assert.equal(detail.detailBlocks[0].type, 'text');
  assert.equal(detail.specs[0].label, '品牌');

  const patched = await patch(
    ctx,
    `/api/admin/products/${detail.id}`,
    { price: 200000, discounts: ['仅此一项'], cases: [{ mediaId: catalog.caseMediaId, caption: '新案例' }] },
    { token },
  );
  assert.equal(patched.status, 200);
  assert.equal(patched.json.data.price, 200000);
  assert.deepEqual(patched.json.data.discounts, ['仅此一项']);
  assert.equal(patched.json.data.cases[0].caption, '新案例');

  const statusOff = await patch(ctx, `/api/admin/products/${detail.id}/status`, { status: 0 }, { token });
  assert.equal(statusOff.status, 200);
  assert.equal(statusOff.json.data.status, 0);
  const publicList = await get(ctx, '/api/products');
  assert.equal(publicList.json.data.total, 1);
  assert.equal((await get(ctx, `/api/products/${detail.id}`)).status, 404);
  assert.equal((await get(ctx, '/api/product-brands')).json.data.length, 1);

  const statusOn = await patch(ctx, `/api/admin/products/${detail.id}/status`, { status: 1 }, { token });
  assert.equal(statusOn.json.data.status, 1);
  assert.equal((await get(ctx, '/api/product-brands')).json.data.length, 1);

  assert.equal((await del(ctx, `/api/admin/products/${detail.id}`, { token })).status, 200);
  assert.equal((await get(ctx, `/api/products/${detail.id}`)).status, 404);
  assert.equal((await get(ctx, '/api/products')).json.data.total, 1);
});

test('公共产品列表：品牌/服务类型/关键词筛选、分页与排序', async () => {
  const staff = await loginStaff(ctx);
  const token = staff.token;
  const catalog = await seedCatalog(ctx);

  for (const [index, name] of [
    [2, '第三条'],
    [0, '第一条'],
    [1, '第二条'],
  ]) {
    const res = await post(
      ctx,
      '/api/admin/products',
      productPayload(catalog, {
        name: `产品${name}`,
        recommend: `推荐${name}`,
        sort: index,
        price: 1000 + index,
      }),
      { token },
    );
    assert.equal(res.status, 200);
  }

  const all = await get(ctx, '/api/products?pageSize=50');
  assert.equal(all.status, 200);
  assert.equal(all.json.data.total, 4);
  assert.equal(all.json.data.items[0].name, '产品第一条');
  assert.equal(all.json.data.items[1].name, '产品第二条');
  assert.equal(all.json.data.items[2].name, '产品第三条');
  assert.equal(all.json.data.items[3].name, '威固汽车玻璃膜VK70前挡凌光侧后');

  const page = await get(ctx, '/api/products?page=2&pageSize=2');
  assert.equal(page.json.data.total, 4);
  assert.equal(page.json.data.items.length, 2);
  assert.equal(page.json.data.page, 2);
  assert.equal(page.json.data.pageSize, 2);

  const byBrand = await get(ctx, `/api/products?brandId=${catalog.productBrandId}`);
  assert.equal(byBrand.json.data.total, 4);
  const byOtherBrand = await get(ctx, '/api/products?brandId=999999');
  assert.equal(byOtherBrand.json.data.total, 0);
  const byType = await get(ctx, `/api/products?serviceTypeId=${catalog.serviceTypeId}`);
  assert.equal(byType.json.data.total, 4);
  const keyword = await get(ctx, '/api/products?keyword=' + encodeURIComponent('第二条'));
  assert.equal(keyword.json.data.total, 1);
  assert.equal(keyword.json.data.items[0].name, '产品第二条');
  const keywordNone = await get(ctx, '/api/products?keyword=' + encodeURIComponent('不存在的产品'));
  assert.equal(keywordNone.json.data.total, 0);
  assert.equal((await get(ctx, '/api/products?page=0')).status, 400);

  const detail = await get(ctx, `/api/products/${catalog.productId}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.json.data.cases.length, 1);
  assert.equal(detail.json.data.detailBlocks.length, 2);
  assert.equal(detail.json.data.detailBlocks[1].type, 'image');
  assert.match(detail.json.data.detailBlocks[1].media.url, /\/media\//);
  assert.equal(detail.json.data.tips.includes('门店专业人员'), true);
  assert.equal((await get(ctx, '/api/products/not-a-number')).status, 404);
});

test('管理端产品列表：状态/关键词/服务类型筛选与 updatedAt', async () => {
  const staff = await loginStaff(ctx);
  const token = staff.token;
  const catalog = await seedCatalog(ctx);
  await post(
    ctx,
    '/api/admin/products',
    productPayload(catalog, { name: '下架产品', status: 0 }),
    { token },
  );
  const all = await get(ctx, '/api/admin/products?pageSize=50&status=all', { token });
  assert.equal(all.json.data.total, 2);
  assert.ok(all.json.data.items[0].updatedAt);
  const active = await get(ctx, '/api/admin/products?status=1', { token });
  assert.equal(active.json.data.total, 1);
  const inactive = await get(ctx, '/api/admin/products?status=0', { token });
  assert.equal(inactive.json.data.total, 1);
  assert.equal(inactive.json.data.items[0].name, '下架产品');
  const byKeyword = await get(ctx, '/api/admin/products?keyword=' + encodeURIComponent('下架'), { token });
  assert.equal(byKeyword.json.data.total, 1);
  const byType = await get(ctx, `/api/admin/products?serviceTypeId=${catalog.serviceTypeId}`, { token });
  assert.equal(byType.json.data.total, 2);
  assert.equal((await get(ctx, '/api/admin/products?status=bad', { token })).status, 400);
});

test('bootstrap 与 store 接口结构完整', async () => {
  await seedCatalog(ctx);
  const res = await get(ctx, '/api/bootstrap');
  assert.equal(res.status, 200);
  const data = res.json.data;
  assert.equal(data.store.name, '淮南瑞驰养车');
  assert.equal(data.vehicleBrands.length, 1);
  assert.equal(data.vehicleBrands[0].models[0].description, '御风而行');
  assert.equal(data.serviceTypes.length, 1);
  assert.equal(data.serviceTypes[0].brands.length, 1);
  assert.match(data.serviceTypes[0].image.url, /\/media\//);
  assert.match(data.serviceTypes[0].brands[0].logo.url, /\/media\//);
  assert.equal((await get(ctx, '/api/bootstrap?v=0')).status, 200);
});

test('关键关联字段具备数据库外键约束', async () => {
  const [rows] = await ctx.pool.query(
    `SELECT COUNT(*) AS n FROM information_schema.table_constraints
      WHERE constraint_schema = DATABASE() AND constraint_type = 'FOREIGN KEY'`,
  );
  assert.ok(Number(rows[0].n) >= 15, 'expected at least 15 foreign keys');
});
