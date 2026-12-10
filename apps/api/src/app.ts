import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { logger } from 'hono/logger';
import type { ApiError, HealthResponse } from '@hris/shared';
import type { Env } from './env';
import { defaultSupabaseClients, type SupabaseClients } from './lib/supabase';
import { createAttendanceRoutes } from './routes/attendance';
import { createAuditRoutes } from './routes/audit';
import { createAuthRoutes } from './routes/auth';
import { createDeductionRoutes } from './routes/deductions';
import { createEmployeeRoutes } from './routes/employees';
import { createEssRoutes } from './routes/ess';
import {
  createEmployeeShiftRoutes,
  createHolidayRoutes,
  createRegionRoutes,
  createShiftRoutes,
  createWorkLocationRoutes,
} from './routes/master';
import { createRecruitmentRoutes } from './routes/recruitment';
import { createStorageRoutes } from './routes/storage';
import type { AppBindings } from './types/hono';

export const SERVICE_NAME = 'hris-api';
export const SERVICE_VERSION = process.env.npm_package_version ?? '0.1.0';
const startedAt = Date.now();

export function createApp(env: Env, clients: SupabaseClients = defaultSupabaseClients) {
  const app = new Hono<AppBindings>();

  app.use('*', secureHeaders());
  if (env.NODE_ENV !== 'test') app.use('*', logger());
  app.use(
    '/api/*',
    cors({
      origin: env.CORS_ORIGINS,
      allowHeaders: [
        'Authorization',
        'Content-Type',
        'Idempotency-Key',
        'X-Idempotency-Key',
        'X-Request-Locale',
        'X-Request-Timezone',
      ],
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      maxAge: 600,
    }),
  );

  app.use('/api/*', async (c, next) => {
    c.set('env', env);
    c.set('clients', clients);
    await next();
  });

  const health = (): HealthResponse => ({
    status: 'ok',
    service: SERVICE_NAME,
    version: SERVICE_VERSION,
    time: new Date().toISOString(),
    uptime_s: Math.round((Date.now() - startedAt) / 1000),
  });

  // Exposed both at root (container probes) and under /api (frontend heartbeat).
  app.get('/health', (c) => c.json(health()));
  app.get('/api/health', (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json(health());
  });

  app.route('/api/auth', createAuthRoutes());
  app.route('/api/employees', createEmployeeRoutes());
  app.route('/api/storage', createStorageRoutes());
  app.route('/api/regions', createRegionRoutes());
  app.route('/api/work-locations', createWorkLocationRoutes());
  app.route('/api/holidays', createHolidayRoutes());
  app.route('/api/shifts', createShiftRoutes());
  app.route('/api/employee-shifts', createEmployeeShiftRoutes());
  app.route('/api/attendances', createAttendanceRoutes());
  app.route('/api/ess', createEssRoutes());
  app.route('/api/deductions', createDeductionRoutes());
  app.route('/api/recruitment', createRecruitmentRoutes());
  app.route('/api/audit-logs', createAuditRoutes());

  app.notFound((c) =>
    c.json<ApiError>(
      { success: false, error: { code: 'NOT_FOUND', message: 'Endpoint tidak ditemukan' } },
      404,
    ),
  );

  app.onError((err, c) => {
    console.error('[api] unhandled error', err);
    return c.json<ApiError>(
      { success: false, error: { code: 'INTERNAL_ERROR', message: 'Terjadi kesalahan pada server' } },
      500,
    );
  });

  return app;
}

export type App = ReturnType<typeof createApp>;
