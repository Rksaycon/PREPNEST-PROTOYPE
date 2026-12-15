import 'dotenv/config';

const { assertConfig, config } = await import('./config.js');
assertConfig();
const [{ default: app }, { pool }] = await Promise.all([
  import('./app.js'),
  import('./db.js'),
]);

const server = app.listen(config.port, () => {
  console.log(JSON.stringify({ level: 'info', event: 'server.started', port: config.port, env: config.nodeEnv }));
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(JSON.stringify({ level: 'info', event: 'server.shutdown_started', signal }));
  const timeout = setTimeout(() => {
    console.error(JSON.stringify({ level: 'error', event: 'server.shutdown_timeout' }));
    process.exit(1);
  }, 10_000);
  timeout.unref();
  server.close(async () => {
    await pool.end();
    clearTimeout(timeout);
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
