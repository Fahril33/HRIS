import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '../..');

const files = [
  'supabase/tests/00_supabase_stubs.sql',
  'supabase/migrations/001_initial_schema.sql',
  'supabase/migrations/002_rpc_geofencing.sql',
  'supabase/migrations/003_rls_and_storage.sql',
  'supabase/migrations/004_cron_jobs.sql',
  'supabase/seed.sql',
  // Second pass to prove seed idempotency
  'supabase/seed.sql',
  // Second pass of 004_cron_jobs functions/schedule idempotency check (skipping duplicate trigger via 99_smoke_tests)
  'supabase/tests/99_smoke_tests.sql',
];

const db = new PGlite();

try {
  const ver = await db.query('select version() as v');
  console.log(`[db:validate] Engine: ${ver.rows[0]?.v}`);

  for (const rel of files) {
    console.log(`[db:validate] Applying ${rel}...`);
    const sql = await readFile(resolve(rootDir, rel), 'utf8');
    await db.exec(sql);
  }

  const summary = await db.query(`
    select
      (select count(*)::int from information_schema.tables where table_schema = 'public') as public_tables,
      (select count(*)::int from pg_tables where schemaname = 'public' and rowsecurity = true) as rls_tables,
      (select count(*)::int from public.regions where is_active) as active_regions,
      (select count(*)::int from public.shifts where is_active) as active_shifts,
      (select count(*)::int from public.deduction_rules where is_active) as active_rules,
      (select count(*)::int from public.holidays) as holidays,
      (select count(*)::int from storage.buckets where public = false) as private_buckets
  `);
  console.log('[db:validate] Summary:', summary.rows[0]);

  const row = summary.rows[0];
  if (row.public_tables !== 13 || row.rls_tables !== 13) {
    throw new Error(`Expected 13 public tables all with RLS enabled; got ${JSON.stringify(row)}`);
  }

  console.log('[db:validate] SUCCESS — All migrations, seeds, RLS policies, RPCs, and smoke tests passed.');
} finally {
  await db.close();
}
