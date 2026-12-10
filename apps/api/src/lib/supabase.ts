import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@hris/shared';
import type { Env } from '../env';

export type TypedSupabaseClient = SupabaseClient<Database>;

const NO_SESSION_AUTH_OPTIONS = {
  persistSession: false,
  autoRefreshToken: false,
  detectSessionInUrl: false,
} as const;

/**
 * Privileged service-role client (bypasses RLS).
 * Use ONLY for auth.admin operations, get_login_email, signed storage URLs,
 * and unauthenticated public endpoints.
 */
export function createServiceClient(env: Env): TypedSupabaseClient {
  return createClient<Database>(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: NO_SESSION_AUTH_OPTIONS,
  });
}

/**
 * User-scoped client carrying the caller's Supabase access token.
 * All queries execute under PostgREST RLS and populate `auth.uid()` for audit triggers.
 */
export function createUserClient(env: Env, accessToken: string): TypedSupabaseClient {
  return createClient<Database>(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    auth: NO_SESSION_AUTH_OPTIONS,
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}

/** Anonymous client for auth sign-in / token refresh flows. */
export function createAnonClient(env: Env): TypedSupabaseClient {
  return createClient<Database>(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    auth: NO_SESSION_AUTH_OPTIONS,
  });
}

export interface SupabaseClients {
  createServiceClient: (env: Env) => TypedSupabaseClient;
  createUserClient: (env: Env, accessToken: string) => TypedSupabaseClient;
  createAnonClient: (env: Env) => TypedSupabaseClient;
}

export const defaultSupabaseClients: SupabaseClients = {
  createServiceClient,
  createUserClient,
  createAnonClient,
};
