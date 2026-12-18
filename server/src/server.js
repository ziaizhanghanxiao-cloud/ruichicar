import { loadConfig } from './config.js';
import { createApp } from './app.js';
import { closePool } from './db.js';

async function main() {
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    console.error(`[启动失败] ${err.message}`);
    process.exit(1);
  }

  let app;
  try {
    app = await createApp(config);
  } catch (err) {
    console.error(`[启动失败] 初始化数据库或默认数据失败：${err.message}`);
    process.exit(1);
  }

  const server = app.listen(config.port, config.host, () => {
    console.log(
      JSON.stringify({
        level: 'info',
        message: 'server started',
        host: config.host,
        port: config.port,
        env: config.nodeEnv,
        time: new Date().toISOString(),
      }),
    );
  });

  server.on('error', (err) => {
    console.error(`[启动失败] ${err.message}`);
    process.exit(1);
  });

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(JSON.stringify({ level: 'info', message: `received ${signal}, shutting down` }));
    server.close(async () => {
      try {
        await closePool(app.locals.pool);
      } catch (err) {
        console.error(`[关闭失败] ${err.message}`);
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 10_000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main();
