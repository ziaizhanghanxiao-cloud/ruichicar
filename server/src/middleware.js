import { HttpError, newRequestId } from './util.js';
import { writeOperationLog } from './coupons.js';

/** 每个响应带 X-Request-Id（12 位 hex），并挂到 req.id */
export function requestIdMiddleware(req, res, next) {
  const id = newRequestId();
  req.id = id;
  res.setHeader('X-Request-Id', id);
  next();
}

/** 默认访问日志：一行 JSON；/media 静态图片与测试环境不写 */
export function accessLogMiddleware(req, res, next) {
  if (req.path.startsWith('/media/')) return next();
  if (req.app && req.app.locals && req.app.locals.config && req.app.locals.config.isTest) {
    return next();
  }
  const startedAt = Date.now();
  res.on('finish', () => {
    console.log(
      JSON.stringify({
        level: 'info',
        method: req.method,
        path: req.originalUrl,
        status: res.statusCode,
        ms: Date.now() - startedAt,
        requestId: req.id,
      }),
    );
  });
  next();
}

export function notFoundMiddleware(req, res) {
  res.status(404).json({
    ok: false,
    error: { code: 'NOT_FOUND', message: '接口不存在' },
  });
}

/**
 * 商家内容变更自动写入操作记录（邀请码/卡券已有更细的业务日志，跳过避免重复）。
 * 不记录请求体，避免把图片 base64 写进日志。
 */
export function adminAuditMiddleware(pool) {
  return (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') return next();
    const path = req.path || '';
    if (
      path.startsWith('/media') ||
      path.startsWith('/coupons') ||
      path.startsWith('/sales') ||
      path.startsWith('/staff') ||
      path.startsWith('/invite-codes')
    ) {
      return next();
    }
    res.on('finish', () => {
      if (res.statusCode < 200 || res.statusCode >= 300) return;
      writeOperationLog(pool, {
        action: 'content_change',
        actorStaffId: req.staff && req.staff.id,
        targetType: path.split('/').filter(Boolean)[0] || 'admin',
        targetId: null,
        detail: { method: req.method, path },
      }).catch(() => {});
    });
    next();
  };
}

function parseErrorStatusMessage(err) {
  if (err && err.type === 'entity.too.large') {
    return { status: 413, code: 'VALIDATION', message: '图片过大，请压缩后重试' };
  }
  if (err && (err.type === 'entity.parse.failed' || err.type === 'charset.unsupported' || err.type === 'encoding.unsupported')) {
    return { status: 400, code: 'VALIDATION', message: '请求格式不正确' };
  }
  return null;
}

/** 兜底错误处理：不泄漏堆栈 */
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  if (err instanceof HttpError) {
    res.status(err.status).json({ ok: false, error: { code: err.code, message: err.message } });
    return;
  }

  const parsed = parseErrorStatusMessage(err);
  if (parsed) {
    res.status(parsed.status).json({ ok: false, error: { code: parsed.code, message: parsed.message } });
    return;
  }

  if (err && (err.code === 'ER_DUP_ENTRY' || err.errno === 1062)) {
    res.status(409).json({ ok: false, error: { code: 'CONFLICT', message: '数据已存在，请勿重复提交' } });
    return;
  }

  console.error(
    JSON.stringify({
      level: 'error',
      message: err && err.message ? String(err.message) : 'unknown error',
      stack: err && err.stack ? String(err.stack) : undefined,
      method: req.method,
      path: req.originalUrl,
      requestId: req.id,
    }),
  );
  res.status(500).json({
    ok: false,
    error: { code: 'INTERNAL', message: '服务开小差了，请稍后再试' },
  });
}
