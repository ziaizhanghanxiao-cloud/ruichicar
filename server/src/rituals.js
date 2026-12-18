import express from 'express';
import { asyncHandler, badRequest, notFound, nowMs, toIso } from './util.js';
import { one } from './db.js';
import { fetchMediaMap, serializeMedia } from './media.js';
import {
  MEDIA_ID_RE,
  bodyObject,
  ensureMediaExists,
  has,
  readEnum,
  readString,
} from './validate.js';
import { parseJsonArray } from './serialize.js';

/**
 * 购车礼遇的三个固定套餐位。
 * 卡片内容由卡券/套餐数据统一提供，商家端只维护“详情页”的标题、正文和内容图片。
 */
export const RITUAL_PACKAGES = [
  {
    key: '01',
    sort: 1,
    rankLabel: '轻装之选',
    badge: '入门',
    name: '启程简护',
    subtitle: '先做核心三项，预算更轻',
    price: 658000,
    originalPrice: 984000,
    priceNote: '起',
    recommended: false,
    modules: [
      { label: '车衣', value: 'UPPF 威路 80 系列' },
      { label: '窗膜', value: '威固 VE 前挡 + 侧挡' },
      { label: '脚垫', value: '3W 单 TPE 脚垫' },
    ],
    gifts: ['洗车卡 5 次'],
    giftSummary: '赠 洗车卡 5 次',
    footnote: '适合第一次到店、希望先把核心项目配齐的车主。',
  },
  {
    key: '02',
    sort: 2,
    rankLabel: '均衡之选',
    badge: '推荐',
    name: '驭光优护',
    subtitle: '品牌与预算平衡，日常够用',
    price: 798000,
    originalPrice: 1087000,
    priceNote: '起',
    recommended: true,
    modules: [
      { label: '车衣', value: 'AX K 系列' },
      { label: '窗膜', value: '威固 VE 前挡 + 侧挡' },
      { label: '脚垫', value: '3W 脚垫 + 上层毯' },
    ],
    gifts: ['全车钢化膜', '全车硅胶保护配件', '香片', '洗车卡 5 次'],
    giftSummary: '赠 钢化膜 · 硅胶件 · 香片 · 洗车卡 5 次',
    footnote: '大多数车主的均衡选择，品牌、项目与预算更平衡。',
  },
  {
    key: '03',
    sort: 3,
    rankLabel: '旗舰之选',
    badge: '旗舰',
    name: '星冕臻护',
    subtitle: '一步到位，车衣窗膜脚垫一次配齐',
    price: 998000,
    originalPrice: 1298000,
    priceNote: '起',
    recommended: false,
    modules: [
      { label: '车衣', value: '威固 V1' },
      { label: '窗膜', value: '威固 VE 前挡 + 侧挡' },
      { label: '脚垫', value: '3W 全舱脚垫任选' },
    ],
    gifts: ['全车钢化膜', '全车硅胶保护配件', '3W 香薰', '车衣洗护', '洗车卡 5 次'],
    giftSummary: '赠 钢化膜 · 硅胶件 · 香薰 · 洗车卡 5 次',
    footnote: '旗舰配置，适合希望一次把车衣、窗膜和脚垫全部配齐的车主。',
  },
];

const PACKAGE_BY_KEY = new Map(RITUAL_PACKAGES.map((item) => [item.key, item]));
const BLOCK_TYPES = ['heading', 'paragraph', 'list', 'image', 'divider'];
const MAX_BLOCKS = 80;

const DEFAULT_DETAILS = {
  '01': {
    title: '启程简护',
    blocks: [
      {
        type: 'paragraph',
        text: '先把车衣、窗膜和脚垫三项核心项目做好，预算更轻，适合第一次到店了解套餐的车主。',
      },
      { type: 'heading', text: '套餐包含' },
      {
        type: 'list',
        items: ['车衣：UPPF 威路 80 系列', '窗膜：威固 VE 前挡 + 侧挡', '脚垫：3W 单 TPE 脚垫'],
      },
      { type: 'heading', text: '赠送' },
      { type: 'list', items: ['洗车卡 5 次'] },
    ],
  },
  '02': {
    title: '驭光优护',
    blocks: [
      {
        type: 'paragraph',
        text: '把车衣、窗膜和脚垫放在一起考虑，适合希望一次把核心项目配齐、但不想在单项上追求最高配置的车主。',
      },
      { type: 'heading', text: '套餐包含' },
      {
        type: 'list',
        items: ['车衣：AX K 系列', '窗膜：威固 VE 前挡 + 侧挡', '脚垫：3W 脚垫 + 上层毯'],
      },
      { type: 'heading', text: '赠送' },
      { type: 'list', items: ['全车钢化膜', '全车硅胶保护配件', '香片', '洗车卡 5 次'] },
    ],
  },
  '03': {
    title: '星冕臻护',
    blocks: [
      {
        type: 'paragraph',
        text: '车衣、窗膜和脚垫一次配齐，适合希望一步到位、减少后续重复施工的车主。',
      },
      { type: 'heading', text: '套餐包含' },
      {
        type: 'list',
        items: ['车衣：威固 V1', '窗膜：威固 VE 前挡 + 侧挡', '脚垫：3W 全舱脚垫任选'],
      },
      { type: 'heading', text: '赠送' },
      { type: 'list', items: ['全车钢化膜', '全车硅胶保护配件', '3W 香薰', '车衣洗护', '洗车卡 5 次'] },
    ],
  },
};

export function ritualPackageByKey(key) {
  return PACKAGE_BY_KEY.get(String(key || '')) || null;
}

export function ritualCardJson(item) {
  return {
    key: item.key,
    sort: item.sort,
    rankLabel: item.rankLabel,
    badge: item.badge,
    name: item.name,
    subtitle: item.subtitle,
    price: item.price,
    originalPrice: item.originalPrice,
    priceNote: item.priceNote,
    recommended: item.recommended,
    modules: item.modules,
    gifts: item.gifts,
    giftSummary: item.giftSummary,
    footnote: item.footnote,
  };
}

/** 启动时补齐三个套餐的默认详情；商家之后可覆盖。 */
export async function ensureRitualDefaults(pool) {
  const now = nowMs();
  for (const item of RITUAL_PACKAGES) {
    const detail = DEFAULT_DETAILS[item.key];
    await pool.query(
      `INSERT IGNORE INTO ritual_details
         (package_key, title, blocks_json, status, created_at, updated_at, published_at)
       VALUES (?, ?, ?, 'published', ?, ?, ?)`,
      [item.key, detail.title, JSON.stringify(detail.blocks), now, now, now],
    );
  }
}

function normalizeBlock(row) {
  if (!row || typeof row !== 'object') return null;
  if (row.type === 'heading') return { type: 'heading', text: String(row.text || '') };
  if (row.type === 'paragraph') return { type: 'paragraph', text: String(row.text || '') };
  if (row.type === 'list') {
    return {
      type: 'list',
      items: Array.isArray(row.items) ? row.items.map((item) => String(item || '')) : [],
    };
  }
  if (row.type === 'image') {
    return {
      type: 'image',
      mediaId: String(row.mediaId || ''),
      caption: String(row.caption || ''),
    };
  }
  if (row.type === 'divider') return { type: 'divider' };
  return null;
}

function blocksFromRow(row) {
  return parseJsonArray(row && row.blocks_json).map(normalizeBlock).filter(Boolean);
}

/** 校验并清洗商家提交的正文块。 */
export async function readRitualBlocks(pool, value) {
  if (!Array.isArray(value)) throw badRequest('正文内容格式不正确');
  if (value.length > MAX_BLOCKS) throw badRequest(`正文内容不能超过 ${MAX_BLOCKS} 个区块`);
  const blocks = [];
  const mediaIds = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw badRequest('正文内容格式不正确');
    }
    const type = readEnum(raw.type, '正文区块类型', BLOCK_TYPES, '正文区块类型不正确');
    if (type === 'heading') {
      blocks.push({ type, text: readString(raw.text, '小标题', { max: 80 }) });
    } else if (type === 'paragraph') {
      blocks.push({ type, text: readString(raw.text, '正文段落', { max: 5000 }) });
    } else if (type === 'list') {
      if (!Array.isArray(raw.items) || !raw.items.length) throw badRequest('列表内容不能为空');
      if (raw.items.length > 50) throw badRequest('列表项不能超过 50 条');
      blocks.push({
        type,
        items: raw.items.map((item) => readString(item, '列表内容', { max: 200 })),
      });
    } else if (type === 'image') {
      const mediaId = String(raw.mediaId || '').trim();
      if (!MEDIA_ID_RE.test(mediaId)) throw badRequest('正文图片不存在或已失效');
      mediaIds.push(mediaId);
      blocks.push({
        type,
        mediaId,
        caption: String(raw.caption || '').trim().slice(0, 80),
      });
    } else {
      blocks.push({ type });
    }
  }
  for (const mediaId of [...new Set(mediaIds)]) {
    await ensureMediaExists(pool, mediaId, '正文图片');
  }
  return blocks;
}

function readStatus(value, fallback) {
  if (value === undefined || value === null) return fallback;
  return readEnum(value, '发布状态', ['draft', 'published'], '发布状态不正确');
}

async function detailJson(ctx, row, req) {
  if (!row) return null;
  const blocks = blocksFromRow(row);
  const mediaIds = blocks.filter((block) => block.type === 'image').map((block) => block.mediaId);
  const mediaMap = await fetchMediaMap(ctx.pool, mediaIds);
  return {
    title: row.title || '',
    status: row.status || 'draft',
    blocks: blocks.map((block) => {
      if (block.type !== 'image') return block;
      return {
        ...block,
        media: serializeMedia(ctx.config, req, mediaMap.get(block.mediaId) || null),
      };
    }),
    updatedAt: row.updated_at ? toIso(row.updated_at) : null,
    publishedAt: row.published_at ? toIso(row.published_at) : null,
  };
}

async function loadDetailRow(pool, key) {
  return one(pool, 'SELECT * FROM ritual_details WHERE package_key = ?', [key]);
}

export function createRitualPublicRouter(deps) {
  const ctx = { pool: deps.pool, config: deps.config };
  const router = express.Router();

  router.get(
    '/rituals',
    asyncHandler(async (req, res) => {
      res.json({
        ok: true,
        data: { items: RITUAL_PACKAGES.map((item) => ritualCardJson(item)) },
      });
    }),
  );

  router.get(
    '/rituals/:key',
    asyncHandler(async (req, res) => {
      const pkg = ritualPackageByKey(req.params.key);
      if (!pkg) throw notFound('套餐不存在');
      const row = await loadDetailRow(deps.pool, pkg.key);
      const detail = row && row.status === 'published' ? await detailJson(ctx, row, req) : null;
      res.json({
        ok: true,
        data: { package: ritualCardJson(pkg), detail },
      });
    }),
  );

  return router;
}

export function createAdminRitualRouter(deps) {
  const ctx = { pool: deps.pool, config: deps.config };
  const router = express.Router();

  async function listJson(req) {
    const rows = await Promise.all(
      RITUAL_PACKAGES.map(async (pkg) => {
        const row = await loadDetailRow(deps.pool, pkg.key);
        return {
          package: ritualCardJson(pkg),
          detail: row ? await detailJson(ctx, row, req) : null,
        };
      }),
    );
    return rows;
  }

  router.get(
    '/rituals',
    asyncHandler(async (req, res) => {
      res.json({ ok: true, data: { items: await listJson(req) } });
    }),
  );

  router.get(
    '/rituals/:key',
    asyncHandler(async (req, res) => {
      const pkg = ritualPackageByKey(req.params.key);
      if (!pkg) throw notFound('套餐不存在');
      const row = await loadDetailRow(deps.pool, pkg.key);
      if (!row) throw notFound('套餐详情不存在');
      res.json({ ok: true, data: { package: ritualCardJson(pkg), detail: await detailJson(ctx, row, req) } });
    }),
  );

  router.put(
    '/rituals/:key',
    asyncHandler(async (req, res) => {
      const pkg = ritualPackageByKey(req.params.key);
      if (!pkg) throw notFound('套餐不存在');
      const body = bodyObject(req);
      const current = await loadDetailRow(deps.pool, pkg.key);
      if (!current) throw notFound('套餐详情不存在');
      const title = has(body, 'title')
        ? readString(body.title, '详情标题', { max: 120 })
        : current.title;
      const blocks = has(body, 'blocks')
        ? await readRitualBlocks(deps.pool, body.blocks)
        : blocksFromRow(current);
      const status = readStatus(body.status, current.status || 'draft');
      if (status === 'published' && !title) throw badRequest('发布前请填写详情标题');
      const now = nowMs();
      await deps.pool.query(
        `UPDATE ritual_details
            SET title = ?, blocks_json = ?, status = ?, updated_by_staff_id = ?,
                updated_at = ?, published_at = ?
          WHERE package_key = ?`,
        [
          title,
          JSON.stringify(blocks),
          status,
          req.staff ? req.staff.id : null,
          now,
          status === 'published' ? now : null,
          pkg.key,
        ],
      );
      const saved = await loadDetailRow(deps.pool, pkg.key);
      res.json({ ok: true, data: { package: ritualCardJson(pkg), detail: await detailJson(ctx, saved, req) } });
    }),
  );

  return router;
}
