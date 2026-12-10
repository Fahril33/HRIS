import { serve } from '@hono/node-server';
import { createApp, SERVICE_NAME } from './app';
import { loadEnv } from './env';

const env = loadEnv();
const app = createApp(env);

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`[${SERVICE_NAME}] listening on http://localhost:${info.port} (${env.NODE_ENV})`);
});

const shutdown = (signal: string) => {
  console.log(`[${SERVICE_NAME}] ${signal} received, shutting down`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
};
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
