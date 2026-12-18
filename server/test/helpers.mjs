import zlib from 'node:zlib';
import { loadConfig } from '../src/config.js';
import { createApp } from '../src/app.js';
import { closePool, ensureDefaults, truncateAll } from '../src/db.js';

export const TEST_DB = {
  host: '127.0.0.1',
  port: 3307,
  name: process.env.TEST_DB_NAME || 'rich_millet_test',
  user: 'root',
  password: '',
};

export const STAFF = { phone: '13800000000', password: 'Owner1234' };

export async function startTestServer(overrides = {}, deps = {}) {
  const config = loadConfig({
    NODE_ENV: 'test',
    HOST: '127.0.0.1',
    PORT: '0',
    DB_HOST: TEST_DB.host,
    DB_PORT: String(TEST_DB.port),
    DB_NAME: TEST_DB.name,
    DB_USER: TEST_DB.user,
    DB_PASSWORD: TEST_DB.password,
    AUTH_SECRET: 'test-auth-secret-0123456789abcdef0123456789abcdef',
    STAFF_PHONE: STAFF.phone,
    STAFF_PASSWORD: STAFF.password,
    PUBLIC_BASE_URL: '',
    ...overrides,
  });
  const app = await createApp(config, deps);
  const pool = app.locals.pool;
  await truncateAll(pool);
  await ensureDefaults(pool, config);
  const server = await new Promise((resolve, reject) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
    s.on('error', reject);
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = {
    app,
    config,
    pool,
    server,
    base,
    async reset() {
      await truncateAll(pool);
      await ensureDefaults(pool, config);
      app.locals.loginLimiter.clear();
    },
    async close() {
      await new Promise((resolve) => server.close(resolve));
      await closePool(pool);
    },
  };
  return ctx;
}

export async function request(ctx, method, path, { token, body, headers = {}, rawBody } = {}) {
  const finalHeaders = { ...headers };
  if (token) finalHeaders.authorization = `Bearer ${token}`;
  let payload;
  if (rawBody !== undefined) {
    payload = rawBody;
  } else if (body !== undefined) {
    finalHeaders['content-type'] = finalHeaders['content-type'] || 'application/json';
    payload = JSON.stringify(body);
  }
  const response = await fetch(`${ctx.base}${path}`, {
    method,
    headers: finalHeaders,
    body: payload,
  });
  const buffer = Buffer.from(await response.arrayBuffer());
  const text = buffer.toString('utf8');
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: response.status, headers: response.headers, json, text, buffer };
}

export const get = (ctx, path, opts) => request(ctx, 'GET', path, opts);
export const post = (ctx, path, body, opts = {}) => request(ctx, 'POST', path, { ...opts, body });
export const patch = (ctx, path, body, opts = {}) => request(ctx, 'PATCH', path, { ...opts, body });
export const put = (ctx, path, body, opts = {}) => request(ctx, 'PUT', path, { ...opts, body });
export const del = (ctx, path, opts) => request(ctx, 'DELETE', path, opts);

export async function loginStaff(ctx, password = STAFF.password) {
  const res = await post(ctx, '/api/staff/login', { phone: STAFF.phone, password });
  if (res.status !== 200) throw new Error(`员工登录失败: ${res.status} ${res.text}`);
  return res.json.data;
}


const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([length, typeBuf, data, crc]);
}

export function pngBuffer({ width = 2, height = 2, seed = 0 } = {}) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < width; x += 1) {
      const offset = rowStart + 1 + x * 4;
      raw[offset] = (seed * 37 + x * 11) % 256;
      raw[offset + 1] = (seed * 53 + y * 17) % 256;
      raw[offset + 2] = (seed * 79 + x + y) % 256;
      raw[offset + 3] = 255;
    }
  }
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

export function pngBase64(opts) {
  return pngBuffer(opts).toString('base64');
}

export async function uploadTestImage(ctx, token, { seed = 0, width = 2, height = 2 } = {}) {
  const res = await post(
    ctx,
    '/api/admin/media',
    { data: pngBase64({ seed, width, height }), mime: 'image/png', width, height },
    { token },
  );
  if (res.status !== 200) throw new Error(`上传测试图片失败: ${res.status} ${res.text}`);
  return res.json.data;
}

export async function seedCatalog(ctx) {
  const staff = await loginStaff(ctx);
  const token = staff.token;

  const vehicleBrand = await post(
    ctx,
    '/api/admin/vehicle-brands',
    { name: 'xiaomi', nameEn: 'XIAOMI', sort: 0 },
    { token },
  );
  const modelImage = await uploadTestImage(ctx, token, { seed: 1, width: 20, height: 10 });
  const vehicleModel = await post(
    ctx,
    '/api/admin/vehicle-models',
    { brandId: vehicleBrand.json.data.id, name: 'YU7', description: '御风而行', imageMediaId: modelImage.id, sort: 0 },
    { token },
  );

  const brandLogo = await uploadTestImage(ctx, token, { seed: 2 });
  const productBrand = await post(
    ctx,
    '/api/admin/product-brands',
    { name: '威固', logoMediaId: brandLogo.id, sort: 0 },
    { token },
  );

  const typeImage = await uploadTestImage(ctx, token, { seed: 3 });
  const serviceType = await post(
    ctx,
    '/api/admin/service-types',
    {
      name: '窗膜',
      slogan: '隔热防晒 视野在线',
      intro: '隔热降温不闷车，雨夜行车视野依旧清晰。',
      imageMediaId: typeImage.id,
      sort: 0,
    },
    { token },
  );
  await put(
    ctx,
    `/api/admin/service-types/${serviceType.json.data.id}/brands`,
    { brands: [{ brandId: productBrand.json.data.id, recommend: '高端窗膜代表，隔热性能强悍。', sort: 0 }] },
    { token },
  );

  const caseMedia = await uploadTestImage(ctx, token, { seed: 4, width: 30, height: 20 });
  const detailMedia = await uploadTestImage(ctx, token, { seed: 5 });
  const product = await post(
    ctx,
    '/api/admin/products',
    {
      name: '威固汽车玻璃膜VK70前挡凌光侧后',
      serviceTypeId: serviceType.json.data.id,
      brandId: productBrand.json.data.id,
      price: 387500,
      priceNote: '',
      recommend: '隔热和防晒效果突出，贴膜后车内温度明显下降。',
      description: '威固 VK70 前挡搭配凌光侧后挡，隔热与清晰视野兼顾。',
      tips: '由于部分车型玻璃尺寸较大，请开车到店联系门店专业人员。',
      discounts: ['尊享9折优惠价', '免费洗车及24项全车检查'],
      cases: [{ mediaId: caseMedia.id, caption: '专业施工，细节处处到位' }],
      specs: [{ label: '品牌', value: '威固（V-KOOL）' }],
      detailBlocks: [
        { type: 'text', text: '产品详情段落。' },
        { type: 'image', mediaId: detailMedia.id, caption: '' },
      ],
      relatedBlocks: [],
      sort: 0,
      status: 1,
    },
    { token },
  );
  if (product.status !== 200) throw new Error(`创建测试产品失败: ${product.text}`);

  return {
    staff,
    token,
    vehicleBrandId: vehicleBrand.json.data.id,
    vehicleModelId: vehicleModel.json.data.id,
    productBrandId: productBrand.json.data.id,
    serviceTypeId: serviceType.json.data.id,
    productId: product.json.data.id,
    caseMediaId: caseMedia.id,
    detailMediaId: detailMedia.id,
    brandLogoId: brandLogo.id,
    typeImageId: typeImage.id,
    modelImageId: modelImage.id,
  };
}

