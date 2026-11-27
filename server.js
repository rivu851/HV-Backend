import { createServer } from 'node:http';
import { connectDB, closeDB } from './config/db.js';
import { loadEnv } from './config/env.js';

let server;
let shuttingDown = false;

async function shutdown(exitCode) {
  if (shuttingDown) {
    if (exitCode) process.exitCode = exitCode;
    return;
  }
  shuttingDown = true;
  process.exitCode = exitCode;
  const deadline = setTimeout(() => {
    console.error('Server shutdown timed out');
    process.exit(1);
  }, 10000);
  deadline.unref();

  try {
    if (server?.listening) {
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  } catch {
    console.error('HTTP server shutdown failed');
    process.exitCode = 1;
  }

  try {
    await closeDB();
  } catch {
    console.error('MongoDB shutdown failed');
    process.exitCode = 1;
  } finally {
    clearTimeout(deadline);
  }
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => void shutdown(0));
}

for (const event of ['uncaughtException', 'unhandledRejection']) {
  process.on(event, () => {
    console.error(`Fatal process error (${event})`);
    void shutdown(1);
  });
}

async function start() {
  let config;
  try {
    config = loadEnv();
  } catch (error) {
    console.error(error.message);
    await shutdown(1);
    return;
  }

  try {
    await connectDB(config.MONGODB_URI);
    if (shuttingDown) return;

    const { default: createApp } = await import('./app.js');
    if (shuttingDown) return;

    server = createServer(createApp(config));
    server.on('error', () => {
      console.error('HTTP server failed');
      void shutdown(1);
    });
    server.listen(config.PORT, '0.0.0.0', () => {
      console.info(
        `HTTP server listening on port ${config.PORT} (${config.NODE_ENV})`,
      );
    });
  } catch {
    if (shuttingDown) return;
    console.error(
      'Server startup failed while connecting to MongoDB or initializing HTTP',
    );
    await shutdown(1);
  }
}

await start();
