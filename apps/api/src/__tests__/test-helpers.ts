import { SignJWT } from 'jose';
import type { Env } from '../env';
import type { SupabaseClients, TypedSupabaseClient } from '../lib/supabase';

export const TEST_JWT_SECRET = 'test-super-secret-jwt-key-at-least-32-chars';

export const TEST_ENV: Env = {
  PORT: 8787,
  NODE_ENV: 'test',
  CORS_ORIGINS: ['http://localhost:5173'],
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'test-anon-key',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
  SUPABASE_JWT_SECRET: TEST_JWT_SECRET,
  EMPLOYEE_EMAIL_DOMAIN: 'karyawan.hris.local',
  SIGNED_URL_EXPIRES_SECONDS: 300,
};

export const UUIDS = {
  superAdmin: '11111111-1111-4111-8111-111111111111',
  branchAdmin: '22222222-2222-4222-8222-222222222222',
  employee: '33333333-3333-4333-8333-333333333333',
  otherEmployee: '44444444-4444-4444-8444-444444444444',
  regionA: 'aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  regionB: 'bbbbbbb2-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
  locA: 'ccccccc1-cccc-4ccc-8ccc-ccccccccccc1',
  jobA: 'ddddddd1-dddd-4ddd-8ddd-ddddddddddd1',
  essA: 'eeeeeee1-eeee-4eee-8eee-eeeeeeeeeee1',
} as const;

export async function signTestJwt(
  sub: string,
  options: { secret?: string; expiresIn?: string } = {},
): Promise<string> {
  const key = new TextEncoder().encode(options.secret ?? TEST_JWT_SECRET);
  return new SignJWT({ role: 'authenticated', sub })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime(options.expiresIn ?? '1h')
    .sign(key);
}

export interface MockProfileRow {
  id: string;
  employee_code: string;
  full_name: string;
  email: string | null;
  role: 'super_admin' | 'branch_admin' | 'employee';
  region_id: string | null;
  work_location_id: string | null;
  is_active: boolean;
}

export const PROFILES: Record<string, MockProfileRow> = {
  [UUIDS.superAdmin]: {
    id: UUIDS.superAdmin,
    employee_code: 'SA001',
    full_name: 'Super Admin',
    email: 'super@hris.local',
    role: 'super_admin',
    region_id: null,
    work_location_id: null,
    is_active: true,
  },
  [UUIDS.branchAdmin]: {
    id: UUIDS.branchAdmin,
    employee_code: 'BA001',
    full_name: 'Admin Wilayah A',
    email: 'admin.a@hris.local',
    role: 'branch_admin',
    region_id: UUIDS.regionA,
    work_location_id: null,
    is_active: true,
  },
  [UUIDS.employee]: {
    id: UUIDS.employee,
    employee_code: 'EMP001',
    full_name: 'Budi Karyawan',
    email: null,
    role: 'employee',
    region_id: UUIDS.regionA,
    work_location_id: UUIDS.locA,
    is_active: true,
  },
  [UUIDS.otherEmployee]: {
    id: UUIDS.otherEmployee,
    employee_code: 'EMP002',
    full_name: 'Siti Wilayah B',
    email: null,
    role: 'employee',
    region_id: UUIDS.regionB,
    work_location_id: null,
    is_active: true,
  },
};

type QueryResult = { data: unknown; error: { message: string; code?: string } | null; count?: number };

export interface MockClientConfig {
  profiles?: Record<string, MockProfileRow>;
  onQuery?: (
    table: string,
    state: { op: string; filters: Record<string, unknown>; orFilters: string[]; payload?: unknown },
  ) => QueryResult;
  onRpc?: (fn: string, args: Record<string, unknown>) => QueryResult;
  onSignInWithPassword?: (creds: { email: string; password: string }) => Promise<{
    data: { session: unknown; user: unknown };
    error: { message: string } | null;
  }>;
  onAdminCreateUser?: (opts: { email: string; password: string }) => Promise<{
    data: { user: { id: string } | null };
    error: { message: string } | null;
  }>;
  onCreateSignedUrl?: (bucket: string, path: string, expiresIn: number) => Promise<{
    data: { signedUrl: string } | null;
    error: { message: string } | null;
  }>;
  onCreateSignedUploadUrl?: (bucket: string, path: string) => Promise<{
    data: { signedUrl: string; token: string } | null;
    error: { message: string } | null;
  }>;
}

export function createMockClients(config: MockClientConfig = {}): SupabaseClients {
  const profileStore = config.profiles ?? PROFILES;

  function makeBuilder(table: string) {
    const state: {
      op: string;
      filters: Record<string, unknown>;
      orFilters: string[];
      payload?: unknown;
    } = {
      op: 'select',
      filters: {},
      orFilters: [],
    };

    const resolve = (): QueryResult => {
      if (config.onQuery) {
        return config.onQuery(table, state);
      }
      if (table === 'users_profile' && state.op === 'select') {
        const id = state.filters.id as string | undefined;
        if (id) {
          return { data: profileStore[id] ?? null, error: null, count: profileStore[id] ? 1 : 0 };
        }
        const all = Object.values(profileStore);
        return { data: all, error: null, count: all.length };
      }
      return { data: [], error: null, count: 0 };
    };

    const builder: Record<string, unknown> = {
      select: () => builder,
      insert: (payload: unknown) => {
        state.op = 'insert';
        state.payload = payload;
        return builder;
      },
      update: (payload: unknown) => {
        state.op = 'update';
        state.payload = payload;
        return builder;
      },
      upsert: (payload: unknown) => {
        state.op = 'upsert';
        state.payload = payload;
        return builder;
      },
      delete: () => {
        state.op = 'delete';
        return builder;
      },
      eq: (col: string, val: unknown) => {
        state.filters[col] = val;
        return builder;
      },
      in: (col: string, val: unknown) => {
        state.filters[`in:${col}`] = val;
        return builder;
      },
      gte: () => builder,
      lte: () => builder,
      not: () => builder,
      is: () => builder,
      or: (expr: string) => {
        state.orFilters.push(expr);
        return builder;
      },
      order: () => builder,
      range: () => builder,
      limit: () => builder,
      maybeSingle: async () => {
        const res = resolve();
        return {
          data: Array.isArray(res.data) ? (res.data[0] ?? null) : res.data,
          error: res.error,
        };
      },
      single: async () => {
        const res = resolve();
        const item = Array.isArray(res.data) ? (res.data[0] ?? null) : res.data;
        if (!item && !res.error) {
          return { data: null, error: { message: 'Row not found', code: 'PGRST116' } };
        }
        return { data: item, error: res.error };
      },
      then: (onFulfilled: (v: QueryResult) => unknown, onRejected?: (e: unknown) => unknown) =>
        Promise.resolve(resolve()).then(onFulfilled, onRejected),
    };

    return builder;
  }

  const makeClient = (): TypedSupabaseClient =>
    ({
      from: (table: string) => makeBuilder(table),
      rpc: async (fn: string, args: Record<string, unknown> = {}) => {
        if (config.onRpc) return config.onRpc(fn, args);
        return { data: null, error: null };
      },
      auth: {
        signInWithPassword: async (creds: { email: string; password: string }) => {
          if (config.onSignInWithPassword) return config.onSignInWithPassword(creds);
          return { data: { session: null, user: null }, error: { message: 'Invalid credentials' } };
        },
        refreshSession: async () => ({
          data: { session: null, user: null },
          error: { message: 'Invalid refresh token' },
        }),
        admin: {
          createUser: async (opts: { email: string; password: string }) => {
            if (config.onAdminCreateUser) return config.onAdminCreateUser(opts);
            return { data: { user: { id: UUIDS.otherEmployee } }, error: null };
          },
          updateUserById: async () => ({ data: { user: null }, error: null }),
          deleteUser: async () => ({ data: { user: null }, error: null }),
        },
      },
      storage: {
        from: (bucket: string) => ({
          createSignedUrl: async (path: string, expiresIn: number) => {
            if (config.onCreateSignedUrl) return config.onCreateSignedUrl(bucket, path, expiresIn);
            return {
              data: { signedUrl: `https://example.supabase.co/storage/v1/object/sign/${bucket}/${path}?token=abc` },
              error: null,
            };
          },
          createSignedUploadUrl: async (path: string) => {
            if (config.onCreateSignedUploadUrl) return config.onCreateSignedUploadUrl(bucket, path);
            return {
              data: {
                signedUrl: `https://example.supabase.co/storage/v1/upload/sign/${bucket}/${path}?token=up`,
                token: 'up-token',
              },
              error: null,
            };
          },
        }),
      },
    }) as unknown as TypedSupabaseClient;

  return {
    createServiceClient: () => makeClient(),
    createUserClient: () => makeClient(),
    createAnonClient: () => makeClient(),
  };
}
