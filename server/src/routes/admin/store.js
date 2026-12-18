import express from 'express';
import { asyncHandler, badRequest, notFound } from '../../util.js';
import { exec, one } from '../../db.js';
import { fetchMediaMap } from '../../media.js';
import { adminStoreJson } from '../../serialize.js';
import {
  bodyObject,
  ensureMediaExists,
  has,
  readBooleanInt,
  readCoordinate,
  readHmTime,
  readInt,
  readMediaIdOrNull,
  readString,
} from '../../validate.js';

async function loadStoreRow(pool) {
  const row = await one(pool, 'SELECT * FROM store WHERE id = 1');
  if (!row) throw notFound('门店信息不存在');
  return row;
}

function coordValue(value) {
  if (value === null || value === undefined || value === '') return null;
  return value;
}

export function createAdminStoreRouter(deps) {
  const { pool, config } = deps;
  const router = express.Router();
  const ctxOf = (req) => ({ pool, config, req });

  router.get(
    '/store',
    asyncHandler(async (req, res) => {
      const row = await loadStoreRow(pool);
      const mediaMap = await fetchMediaMap(pool, [row.icon_media_id]);
      res.json({ ok: true, data: adminStoreJson(ctxOf(req), row, mediaMap.get(row.icon_media_id) || null) });
    }),
  );

  router.patch(
    '/store',
    asyncHandler(async (req, res) => {
      const row = await loadStoreRow(pool);
      const body = bodyObject(req);
      const updates = {};

      if (has(body, 'name')) updates.name = readString(body.name, '门店名称', { max: 32 });
      if (has(body, 'welcome')) updates.welcome = readString(body.welcome, '欢迎语', { max: 80 });
      if (has(body, 'openTime')) updates.open_time = readHmTime(body.openTime, '营业开始时间');
      if (has(body, 'closeTime')) updates.close_time = readHmTime(body.closeTime, '营业结束时间');
      if (has(body, 'openStatus')) updates.open_status = readBooleanInt(body.openStatus, '营业状态');
      if (has(body, 'addressName')) {
        updates.address_name = readString(body.addressName, '地址名称', { min: 0, max: 64 });
      }
      if (has(body, 'addressDetail')) {
        updates.address_detail = readString(body.addressDetail, '详细地址', { min: 0, max: 160 });
      }

      if (has(body, 'iconMediaId')) {
        const mediaId = readMediaIdOrNull(body.iconMediaId, '门店图标');
        if (mediaId !== null) await ensureMediaExists(pool, mediaId, '门店图标');
        updates.icon_media_id = mediaId;
      }

      const hasLat = has(body, 'latitude');
      const hasLng = has(body, 'longitude');
      if (hasLat || hasLng) {
        if (!hasLat || !hasLng) throw badRequest('经纬度必须同时填写或同时留空');
        const latRaw = coordValue(body.latitude);
        const lngRaw = coordValue(body.longitude);
        if ((latRaw === null) !== (lngRaw === null)) {
          throw badRequest('经纬度必须同时填写或同时留空');
        }
        if (latRaw === null) {
          updates.latitude = null;
          updates.longitude = null;
        } else {
          updates.latitude = readCoordinate(latRaw, '纬度', [-90, 90]);
          updates.longitude = readCoordinate(lngRaw, '经度', [-180, 180]);
        }
      }

      const nextOpen = has(body, 'openTime') ? updates.open_time : row.open_time;
      const nextClose = has(body, 'closeTime') ? updates.close_time : row.close_time;
      if (nextOpen >= nextClose) {
        throw badRequest('营业结束时间必须晚于开始时间');
      }

      const nextAddressName = has(body, 'addressName') ? updates.address_name : row.address_name || '';
      const nextAddressDetail = has(body, 'addressDetail') ? updates.address_detail : row.address_detail || '';
      const addressChanged =
        (has(body, 'addressName') && updates.address_name !== (row.address_name || '')) ||
        (has(body, 'addressDetail') && updates.address_detail !== (row.address_detail || ''));
      if (addressChanged && !hasLat && !hasLng) {
        throw badRequest('修改门店地址后，请重新通过地图选择门店位置');
      }
      const nextLat = hasLat
        ? updates.latitude === undefined
          ? null
          : updates.latitude
        : row.latitude === null || row.latitude === undefined
          ? null
          : Number(row.latitude);
      const nextLng = hasLng
        ? updates.longitude === undefined
          ? null
          : updates.longitude
        : row.longitude === null || row.longitude === undefined
          ? null
          : Number(row.longitude);
      if ((nextAddressName || nextAddressDetail) && (nextLat === null || nextLng === null)) {
        throw badRequest('填写门店地址后，请通过地图选择门店位置');
      }
      if ((nextLat !== null || nextLng !== null) && !nextAddressName) {
        throw badRequest('请填写门店地址名称');
      }

      if (Object.keys(updates).length > 0) {
        updates.updated_at = Date.now();
        await exec(
          pool,
          `UPDATE store SET ${Object.keys(updates).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`,
          [...Object.values(updates), row.id],
        );
      }
      const fresh = await loadStoreRow(pool);
      const mediaMap = await fetchMediaMap(pool, [fresh.icon_media_id]);
      res.json({
        ok: true,
        data: adminStoreJson(ctxOf(req), fresh, mediaMap.get(fresh.icon_media_id) || null),
      });
    }),
  );

  return router;
}
