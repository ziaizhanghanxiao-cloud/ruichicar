import express from 'express';
import { asyncHandler, badRequest, forbidden, tooMany, unauthorized } from '../util.js';
import { exec, one } from '../db.js';
import { issueStaffToken, requireStaff } from '../auth.js';
import { hashPassword, verifyPassword } from '../password.js';
import {
  bodyObject,
  readNewStaffPassword,
  readPhone,
  readStaffPassword,
} from '../validate.js';

const LOGIN_FAILED_MESSAGE = '手机号或密码不正确';
const LOCKED_MESSAGE = '尝试次数过多，请 10 分钟后再试';
const MAX_FAILURES = 5;

export function staffJson(row) {
  return {
    id: Number(row.id),
    name: row.name || '',
    phone: row.phone,
    role: row.role,
    status: row.status || 'active',
  };
}

export function createStaffRouter(deps) {
  const { pool, config, loginLimiter } = deps;
  const router = express.Router();

  router.post(
    '/staff/login',
    asyncHandler(async (req, res) => {
      const body = bodyObject(req);
      const phone = readPhone(body.phone, '手机号');
      const password = readStaffPassword(body.password, '密码', { min: 1, max: 64 });
      const limiterKey = `${req.ip || 'unknown'}|${phone}`;

      if (loginLimiter.isBlocked(limiterKey)) throw tooMany(LOCKED_MESSAGE);

      const staff = await one(pool, 'SELECT * FROM staff WHERE phone = ?', [phone]);
      const passwordOk = staff ? await verifyPassword(password, staff.password_hash) : false;
      if (!staff || !passwordOk || staff.status !== 'active') {
        const failures = loginLimiter.recordFailure(limiterKey);
        if (failures >= MAX_FAILURES) throw tooMany(LOCKED_MESSAGE);
        throw unauthorized(LOGIN_FAILED_MESSAGE);
      }
      if (staff.role !== 'owner' && staff.role !== 'manager') {
        throw forbidden('无权访问商家工作台');
      }

      loginLimiter.reset(limiterKey);
      const now = Date.now();
      await exec(pool, 'UPDATE staff SET updated_at = ? WHERE id = ?', [now, staff.id]);
      res.json({
        ok: true,
        data: { token: issueStaffToken(config, staff), staff: staffJson(staff) },
      });
    }),
  );

  router.get(
    '/staff/me',
    requireStaff(pool, config),
    asyncHandler(async (req, res) => {
      res.json({ ok: true, data: { staff: staffJson(req.staff) } });
    }),
  );

  router.post(
    '/staff/logout',
    requireStaff(pool, config),
    asyncHandler(async (req, res) => {
      await exec(
        pool,
        'UPDATE staff SET token_version = token_version + 1, updated_at = ? WHERE id = ?',
        [Date.now(), req.staff.id],
      );
      res.json({ ok: true, data: {} });
    }),
  );

  router.post(
    '/staff/password',
    requireStaff(pool, config),
    asyncHandler(async (req, res) => {
      const body = bodyObject(req);
      const oldPassword = readStaffPassword(body.oldPassword, '原密码', { min: 1, max: 64 });
      const newPassword = readNewStaffPassword(body.newPassword);
      if (!(await verifyPassword(oldPassword, req.staff.password_hash))) {
        throw badRequest('原密码不正确');
      }
      const hash = await hashPassword(newPassword);
      const now = Date.now();
      await exec(
        pool,
        'UPDATE staff SET password_hash = ?, token_version = token_version + 1, updated_at = ? WHERE id = ?',
        [hash, now, req.staff.id],
      );
      const staff = await one(pool, 'SELECT * FROM staff WHERE id = ?', [req.staff.id]);
      res.json({
        ok: true,
        data: { token: issueStaffToken(config, staff), staff: staffJson(staff) },
      });
    }),
  );

  return router;
}
