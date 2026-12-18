import express from 'express';
import { asyncHandler } from './util.js';
import { closePool, ensureDatabase, ensureDefaults, ensureSchema, openPool } from './db.js';
import { migrateLegacyDiscounts } from './coupons.js';
import { requireStaff, requireSales } from './auth.js';
import { FailureLimiter } from './rateLimit.js';
import { createPublicRouter } from './routes/public.js';
import { createSalesRouter } from './routes/sales.js';
import { createStaffRouter } from './routes/staff.js';
import {
  createAdminRitualRouter,
  createRitualPublicRouter,
  ensureRitualDefaults,
} from './rituals.js';
import { createAdminVehiclesRouter } from './routes/admin/vehicles.js';
import { createAdminStoreRouter } from './routes/admin/store.js';
import { createAdminServiceTypesRouter } from './routes/admin/serviceTypes.js';
import { createAdminProductsRouter } from './routes/admin/products.js';
import { createAdminMarketingRouter } from './routes/admin/marketing.js';
import { createAdminStaffRouter } from './routes/admin/staff.js';
import { createMediaRouter, containerMediaHandler, mediaCloudFileHandler, uploadHandler, uploadRawHandler, uploadFromUrlHandler } from './media.js';
import {
  accessLogMiddleware,
  adminAuditMiddleware,
  errorHandler,
  notFoundMiddleware,
  requestIdMiddleware,
} from './middleware.js';

/**
 * 创建 express app（导出给测试）。完成建库、schema、默认门店/店长初始化。
 * @param {object} config loadConfig() 结果
 * @param {object} deps 可选依赖覆盖（测试用）
 */
async function removeLegacyExperienceTables(pool) {
  await pool.query('DROP TABLE IF EXISTS experience_card_sections');
  await pool.query('DROP TABLE IF EXISTS experience_cards');
}

export async function createApp(config, deps = {}) {
  await ensureDatabase(config);
  const pool = openPool(config);
  try {
    await ensureSchema(pool);
    await ensureDefaults(pool, config);
    await ensureRitualDefaults(pool);
    await removeLegacyExperienceTables(pool);
    await migrateLegacyDiscounts(pool);
  } catch (err) {
    await closePool(pool);
    throw err;
  }

  const loginLimiter = new FailureLimiter({ maxFailures: 5, windowMs: 10 * 60 * 1000 });
  const appDeps = {
    pool,
    config,
    loginLimiter,
  };

  const app = express();
  app.set('trust proxy', true);
  app.set('etag', false);
  app.disable('x-powered-by');
  app.locals.config = config;
  app.locals.pool = pool;
  app.locals.loginLimiter = loginLimiter;

  app.use(requestIdMiddleware);
  app.use(accessLogMiddleware);

  // 静态图片读取（/media/:id，不加 /api 前缀，public）
  app.use('/media', createMediaRouter(appDeps));

  // JSON 请求体：上限 12MB，超过由错误中间件转 413
  app.use(express.json({ limit: config.jsonBodyLimit }));

  // 健康检查
  app.get(
    '/api/health',
    asyncHandler(async (req, res) => {
      try {
        await pool.query('SELECT 1');
      } catch (err) {
        console.error(
          JSON.stringify({
            level: 'error',
            message: 'health check db failed',
            detail: err && err.message,
            requestId: req.id,
          }),
        );
        res.status(503).json({
          ok: false,
          error: { code: 'INTERNAL', message: '服务开小差了，请稍后再试' },
        });
        return;
      }
      res.json({
        ok: true,
        data: { status: 'ok', db: 'ok', time: new Date().toISOString() },
      });
    }),
  );

  // 公共读接口
  app.use('/api', createPublicRouter(appDeps));
  app.use('/api', createRitualPublicRouter(appDeps));

  // 销售登录与个人中心（微信 callContainer openid）
  app.use('/api', createSalesRouter(appDeps));
  // 图片上传：JSON base64 兼容旧客户端；raw 二进制用于 callContainer（文本 100KiB 限制）
  const rawImageParser = express.raw({
    type: ['image/jpeg', 'image/png', 'image/webp'],
    limit: '24mb',
  });
  app.post('/api/sales/media/raw', requireSales(pool, config), rawImageParser, uploadRawHandler(appDeps));
  app.post('/api/sales/media/from-url', requireSales(pool, config), uploadFromUrlHandler(appDeps));
  app.post('/api/sales/media', requireSales(pool, config), uploadHandler(appDeps));

  // 开发者内容管理上传
  app.post('/api/admin/media/raw', requireStaff(pool, config), rawImageParser, uploadRawHandler(appDeps));
  app.post('/api/admin/media/from-url', requireStaff(pool, config), uploadFromUrlHandler(appDeps));
  app.post('/api/admin/media', requireStaff(pool, config), uploadHandler(appDeps));
  // 云托管 callContainer 图片读取（JSON + base64，不需要 downloadFile 合法域名）
  // POST 版本把 offset/limit 放请求体，避免个别真机对 GET query 透传不稳定。
  app.get('/api/media/:id/base64', containerMediaHandler(appDeps));
  app.post('/api/media/:id/base64', containerMediaHandler(appDeps));
  app.get('/api/media/:id/cloud-file', mediaCloudFileHandler(appDeps));

  // 商家端登录与账号
  app.use('/api', createStaffRouter(appDeps));

  // 内容管理接口（仅开发者/店长）
  const staffAuth = requireStaff(pool, config);
  app.use('/api/admin', staffAuth, adminAuditMiddleware(pool));
  app.use('/api/admin', createAdminVehiclesRouter(appDeps));
  app.use('/api/admin', createAdminStoreRouter(appDeps));
  app.use('/api/admin', createAdminServiceTypesRouter(appDeps));
  app.use('/api/admin', createAdminProductsRouter(appDeps));
  app.use('/api/admin', createAdminMarketingRouter(appDeps));
  app.use('/api/admin', createAdminRitualRouter(appDeps));
  app.use('/api/admin', createAdminStaffRouter(appDeps));

  // 404 与统一错误处理
  app.use('/api', notFoundMiddleware);
  app.use(notFoundMiddleware);
  app.use(errorHandler);

  return app;
}
