import { toIso } from './util.js';
import { serializeMedia } from './media.js';

export function numOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function intNum(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function parseJsonArray(text) {
  if (typeof text !== 'string' || text.trim() === '' || text === 'null') return [];
  try {
    const value = JSON.parse(text);
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

/* ---------------- store ---------------- */

function shanghaiMinutesOfDay(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const hour = Number(parts.find((part) => part.type === 'hour')?.value || 0);
  const minute = Number(parts.find((part) => part.type === 'minute')?.value || 0);
  return (hour % 24) * 60 + minute;
}

function hmToMinutes(value) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value || ''));
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function storeJson(ctx, row, iconRow) {
  const manualOpen = Number(row.open_status) === 1;
  const nowMinutes = shanghaiMinutesOfDay();
  const openMinutes = hmToMinutes(row.open_time);
  const closeMinutes = hmToMinutes(row.close_time);
  // 到店状态以营业时间为准，同时保留商家手动“休息”开关；未到时间/已过时间都显示休息中
  const inBusinessHours =
    openMinutes === null || closeMinutes === null
      ? true
      : nowMinutes >= openMinutes && nowMinutes < closeMinutes;
  const openStatus = manualOpen && inBusinessHours ? 1 : 0;
  return {
    name: row.name,
    welcome: row.welcome || '',
    icon: serializeMedia(ctx.config, ctx.req, iconRow),
    openTime: row.open_time,
    closeTime: row.close_time,
    openStatus,
    statusText: openStatus === 1 ? '营业中' : '休息中',
    hoursText: `每天 ${row.open_time}—${row.close_time}`,
    addressName: row.address_name || '',
    addressDetail: row.address_detail || '',
    latitude: numOrNull(row.latitude),
    longitude: numOrNull(row.longitude),
  };
}

export function adminStoreJson(ctx, row, iconRow) {
  const store = storeJson(ctx, row, iconRow);
  return {
    id: Number(row.id),
    ...store,
    // 管理端表单使用手动开关的值，避免“当前已过营业时间”把开关自动改成休息
    openStatus: Number(row.open_status) === 1 ? 1 : 0,
    statusText: Number(row.open_status) === 1 ? '营业中' : '休息中',
    effectiveOpenStatus: store.openStatus,
    effectiveStatusText: store.statusText,
    updatedAt: toIso(row.updated_at),
  };
}

/* ---------------- products ---------------- */

export function productCases(rawCases) {
  return rawCases.map((item) => ({
    mediaId: typeof item.mediaId === 'string' ? item.mediaId : '',
    caption: typeof item.caption === 'string' ? item.caption : '',
  }));
}

export function productBlocks(rawBlocks) {
  return rawBlocks.map((item) => {
    if (item.type === 'text') return { type: 'text', text: item.text || '' };
    return {
      type: 'image',
      mediaId: typeof item.mediaId === 'string' ? item.mediaId : '',
      caption: typeof item.caption === 'string' ? item.caption : '',
    };
  });
}

/** 产品列表 / 详情共用的基础字段 */
export function productBaseJson(ctx, row, mediaMap) {
  const cases = productCases(parseJsonArray(row.cases_json));
  const logo = mediaMap.get(row.brand_logo_media_id) || null;
  const coverRow = cases.length > 0 ? mediaMap.get(cases[0].mediaId) : null;
  const cover = coverRow
    ? { ...serializeMedia(ctx.config, ctx.req, coverRow), caption: cases[0].caption }
    : null;
  return {
    id: Number(row.id),
    name: row.name,
    price: intNum(row.price),
    priceNote: row.price_note || '',
    recommend: row.recommend || '',
    description: row.description || '',
    serviceTypeId: Number(row.service_type_id),
    serviceTypeName: row.service_type_name || '',
    brandId: Number(row.brand_id),
    brandName: row.brand_name || '',
    brandLogo: serializeMedia(ctx.config, ctx.req, logo),
    cover,
    caseCount: cases.length,
    sort: intNum(row.sort),
  };
}

export function productMediaIds(row) {
  const ids = [];
  if (row.brand_logo_media_id) ids.push(row.brand_logo_media_id);
  for (const item of productCases(parseJsonArray(row.cases_json))) ids.push(item.mediaId);
  for (const item of productBlocks(parseJsonArray(row.detail_json))) {
    if (item.type === 'image' && item.mediaId) ids.push(item.mediaId);
  }
  for (const item of productBlocks(parseJsonArray(row.related_json))) {
    if (item.type === 'image' && item.mediaId) ids.push(item.mediaId);
  }
  return ids;
}

export function productDetailJson(ctx, row, mediaMap) {
  const base = productBaseJson(ctx, row, mediaMap);
  const cases = productCases(parseJsonArray(row.cases_json));
  const specs = parseJsonArray(row.specs_json)
    .filter((s) => s && typeof s.label === 'string' && typeof s.value === 'string')
    .map((s) => ({ label: s.label, value: s.value }));
  const blocksToJson = (blocks) =>
    blocks.map((block) => {
      if (block.type === 'text') {
        return { type: 'text', text: block.text || '' };
      }
      return {
        type: 'image',
        media: serializeMedia(ctx.config, ctx.req, mediaMap.get(block.mediaId) || null),
        caption: block.caption || '',
      };
    });
  const detailBlocks = blocksToJson(productBlocks(parseJsonArray(row.detail_json)));
  const relatedBlocks = blocksToJson(productBlocks(parseJsonArray(row.related_json)));
  return {
    ...base,
    tips: row.tips || '',
    discounts: parseJsonArray(row.discounts_json)
      .filter((d) => typeof d === 'string')
      .map((d) => d),
    cases: cases.map((item) => ({
      media: serializeMedia(ctx.config, ctx.req, mediaMap.get(item.mediaId) || null),
      caption: item.caption,
    })),
    specs,
    detailBlocks,
    relatedBlocks,
  };
}

/** 管理端产品详情：完整产品 + status/sort/serviceType/brand */
export function adminProductDetailJson(ctx, row, mediaMap) {
  const detail = productDetailJson(ctx, row, mediaMap);
  return {
    ...detail,
    status: Number(row.status),
    sort: intNum(row.sort),
    serviceType: { id: Number(row.service_type_id), name: row.service_type_name || '' },
    brand: {
      id: Number(row.brand_id),
      name: row.brand_name || '',
      logo: serializeMedia(ctx.config, ctx.req, mediaMap.get(row.brand_logo_media_id) || null),
    },
  };
}
