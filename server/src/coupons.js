import crypto from 'node:crypto';
import { one, q } from './db.js';

const now = () => Date.now();

function normalizeLegacyText(value) {
  return String(value || '').trim().replace(/\s+/g, ' ');
}

/** 从旧优惠文案推断折扣类型；无法推断时保留为 text 卡券。 */
export function inferDiscount(text) {
  const value = normalizeLegacyText(text);
  const percent = /(\d+(?:\.\d+)?)\s*折/.exec(value);
  if (percent) {
    return { discountType: 'percent', discountValue: Math.round(Number(percent[1]) * 10) };
  }
  if (value.includes('免费')) return { discountType: 'free', discountValue: 0 };
  return { discountType: 'text', discountValue: 0 };
}

/** 商家工作台/迁移共用：给全部有效销售发放一张卡券。 */
export async function assignCouponToAllSales(pool, couponId, staffId = null) {
  await pool.query(
    `INSERT IGNORE INTO sales_coupons (sales_id, coupon_id, status, assigned_at, assigned_by_staff_id)
     SELECT id, ?, 'active', ?, ? FROM sales_accounts WHERE status = 'active'`,
    [couponId, now(), staffId],
  );
}

/** 新销售自动获得全部有效卡券，符合“默认全发”。 */
export async function assignAllCouponsToSales(pool, salesId) {
  await pool.query(
    `INSERT IGNORE INTO sales_coupons (sales_id, coupon_id, status, assigned_at, assigned_by_staff_id)
     SELECT ?, id, 'active', ?, NULL FROM coupons WHERE status = 'active'`,
    [salesId, now()],
  );
}

export async function writeOperationLog(pool, entry = {}) {
  const result = await pool.query(
    `INSERT INTO operation_logs
       (action, actor_staff_id, sales_id, invite_code, coupon_id,
        target_type, target_id, detail_json, remark, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      entry.action,
      entry.actorStaffId || null,
      entry.salesId || null,
      entry.inviteCode || null,
      entry.couponId || null,
      entry.targetType || null,
      entry.targetId || null,
      entry.detail ? JSON.stringify(entry.detail) : null,
      String(entry.remark || '').slice(0, 255),
      now(),
    ],
  );
  return Number(result[0].insertId);
}

/**
 * 历史 products.discounts 自动迁移：
 * - 相同优惠文案合并为一张卡券；
 * - 关联所有使用该文案的产品；
 * - 给现有有效销售默认发放；
 * - legacy_key 唯一保证可重复执行不重复创建。
 */
export async function migrateLegacyDiscounts(pool) {
  const rows = await q(
    pool,
    `SELECT id, discounts_json FROM products
      WHERE discounts_json IS NOT NULL AND discounts_json <> '' AND discounts_json <> '[]'`,
  );
  const groups = new Map();
  const migratedProductIds = new Set();
  for (const row of rows) {
    let values;
    try {
      values = JSON.parse(row.discounts_json);
    } catch {
      continue;
    }
    if (!Array.isArray(values)) continue;
    for (const raw of values) {
      const text = normalizeLegacyText(raw);
      if (!text) continue;
      if (!groups.has(text)) groups.set(text, new Set());
      groups.get(text).add(Number(row.id));
      migratedProductIds.add(Number(row.id));
    }
  }

  for (const [text, productIds] of groups) {
    const legacyKey = `legacy:${crypto.createHash('sha256').update(text).digest('hex').slice(0, 48)}`;
    const { discountType, discountValue } = inferDiscount(text);
    const productText = text.length > 64 ? text.slice(0, 64) : text;
    await pool.query(
      `INSERT INTO coupons
         (name, product_text, scope_type, discount_type, discount_value,
          description, status, legacy_key, created_by_staff_id, created_at, updated_at)
       VALUES (?, ?, 'product', ?, ?, '', 'active', ?, NULL, ?, ?)
       ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`,
      [productText, productText, discountType, discountValue, legacyKey, now(), now()],
    );
    const couponRow = await one(pool, 'SELECT id FROM coupons WHERE legacy_key = ?', [legacyKey]);
    if (!couponRow) continue;
    for (const productId of productIds) {
      await pool.query('INSERT IGNORE INTO coupon_products (coupon_id, product_id) VALUES (?, ?)', [
        couponRow.id,
        productId,
      ]);
    }
    await assignCouponToAllSales(pool, couponRow.id, null);
  }

  // 卡券已经成为唯一优惠来源，清理旧字段，避免卡券停用/取消发放后仍回退显示旧优惠
  if (migratedProductIds.size) {
    await pool.query(
      `UPDATE products SET discounts_json = '[]', updated_at = ? WHERE id IN (?)`,
      [now(), [...migratedProductIds]],
    );
  }
}

/** 产品详情价格计算 */
export function discountedPrice(priceCents, coupon) {
  const price = Number(priceCents) || 0;
  if (!coupon) return price;
  if (coupon.discount_type === 'percent') {
    return Math.max(0, Math.round((price * Number(coupon.discount_value)) / 100));
  }
  if (coupon.discount_type === 'amount') {
    return Math.max(0, price - Number(coupon.discount_value || 0));
  }
  if (coupon.discount_type === 'free') return 0;
  return price;
}
