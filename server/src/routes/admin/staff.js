import express from 'express';
import { asyncHandler, badRequest, conflict, forbidden, notFound } from '../../util.js';
import { exec, one, q } from '../../db.js';
import { hashPassword } from '../../password.js';
import { writeOperationLog } from '../../coupons.js';
import {
  bodyObject,
  has,
  readInt,
  readNewStaffPassword,
  readPhone,
  readString,
} from '../../validate.js';
import { staffJson } from '../staff.js';

function ownerOnly(req, res, next) {
  if (!req.staff || req.staff.role !== 'owner') {
    next(forbidden('仅老板可以管理员工账号'));
    return;
  }
  next();
}

function staffId(req) {
  const id = readInt(req.params.id, '员工编号', { min: 1 });
  return id;
}

export function createAdminStaffRouter(deps) {
  const { pool } = deps;
  const router = express.Router();

  router.get(
    '/staff',
    ownerOnly,
    asyncHandler(async (req, res) => {
      const rows = await q(
        pool,
        `SELECT * FROM staff ORDER BY CASE role WHEN 'owner' THEN 0 ELSE 1 END, id ASC`,
      );
      res.json({
        ok: true,
        data: {
          items: rows.map((row) => ({
            ...staffJson(row),
            createdAt: row.created_at ? new Date(Number(row.created_at)).toISOString() : null,
            updatedAt: row.updated_at ? new Date(Number(row.updated_at)).toISOString() : null,
          })),
        },
      });
    }),
  );

  router.post(
    '/staff',
    ownerOnly,
    asyncHandler(async (req, res) => {
      const body = bodyObject(req);
      const name = readString(body.name, '姓名', { max: 32 });
      const phone = readPhone(body.phone, '手机号');
      const password = readNewStaffPassword(body.password);
      const exists = await one(pool, 'SELECT id FROM staff WHERE phone = ?', [phone]);
      if (exists) throw conflict('该手机号已经存在，不能重复添加');
      const hash = await hashPassword(password);
      const now = Date.now();
      const result = await pool.query(
        `INSERT INTO staff (phone, name, password_hash, role, status, token_version, created_at, updated_at)
         VALUES (?, ?, ?, 'manager', 'active', 0, ?, ?)`,
        [phone, name, hash, now, now],
      );
      const staffIdValue = Number(result[0].insertId);
      await writeOperationLog(pool, {
        action: 'staff_create',
        actorStaffId: req.staff.id,
        targetType: 'staff',
        targetId: staffIdValue,
        detail: { name, phone, role: 'manager' },
      });
      const row = await one(pool, 'SELECT * FROM staff WHERE id = ?', [staffIdValue]);
      res.json({ ok: true, data: { staff: staffJson(row) } });
    }),
  );

  router.patch(
    '/staff/:id',
    ownerOnly,
    asyncHandler(async (req, res) => {
      const id = staffId(req);
      const target = await one(pool, 'SELECT * FROM staff WHERE id = ?', [id]);
      if (!target) throw notFound('员工账号不存在');
      if (target.role === 'owner') throw badRequest('老板账号不能在员工管理中修改');
      if (id === req.staff.id) throw badRequest('请不要在这里修改自己的账号');
      const body = bodyObject(req);
      const updates = [];
      const params = [];
      const changed = [];
      if (has(body, 'name')) {
        const name = readString(body.name, '姓名', { max: 32 });
        updates.push('name = ?');
        params.push(name);
        changed.push('name');
      }
      if (has(body, 'status')) {
        if (!['active', 'disabled'].includes(body.status)) throw badRequest('账号状态不正确');
        updates.push('status = ?');
        params.push(body.status);
        changed.push('status');
      }
      const password = has(body, 'newPassword') ? readNewStaffPassword(body.newPassword) : '';
      if (password) {
        const hash = await hashPassword(password);
        updates.push('password_hash = ?', 'token_version = token_version + 1');
        params.push(hash);
        changed.push('password');
      }
      if (!updates.length) throw badRequest('没有需要保存的内容');
      updates.push('updated_at = ?');
      params.push(Date.now(), id);
      await pool.query(`UPDATE staff SET ${updates.join(', ')} WHERE id = ?`, params);
      await writeOperationLog(pool, {
        action: password ? 'staff_reset_password' : 'staff_update',
        actorStaffId: req.staff.id,
        targetType: 'staff',
        targetId: id,
        detail: { fields: changed },
      });
      const row = await one(pool, 'SELECT * FROM staff WHERE id = ?', [id]);
      res.json({ ok: true, data: { staff: staffJson(row) } });
    }),
  );

  router.delete(
    '/staff/:id',
    ownerOnly,
    asyncHandler(async (req, res) => {
      const id = staffId(req);
      const target = await one(pool, 'SELECT * FROM staff WHERE id = ?', [id]);
      if (!target) throw notFound('员工账号不存在');
      if (target.role === 'owner') throw badRequest('老板账号不能停用');
      if (id === req.staff.id) throw badRequest('不能停用自己的账号');
      await exec(
        pool,
        `UPDATE staff SET status = 'disabled', token_version = token_version + 1, updated_at = ? WHERE id = ?`,
        [Date.now(), id],
      );
      await writeOperationLog(pool, {
        action: 'staff_disable',
        actorStaffId: req.staff.id,
        targetType: 'staff',
        targetId: id,
      });
      res.json({ ok: true, data: {} });
    }),
  );

  return router;
}
