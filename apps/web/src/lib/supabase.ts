import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@hris/shared';
import { env } from '@/env';

const hasSupabaseConfig = Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_ANON_KEY);

export const supabase: SupabaseClient<Database> | null = hasSupabaseConfig
  ? createClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL!, env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    })
  : null;

/**
 * Returns the configured Supabase browser client or throws a clear Indonesian error
 * when NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY are missing.
 */
export function requireSupabase(): SupabaseClient<Database> {
  if (!supabase) {
    throw new Error(
      'Konfigurasi Supabase belum lengkap. Pastikan NEXT_PUBLIC_SUPABASE_URL dan NEXT_PUBLIC_SUPABASE_ANON_KEY sudah diatur.',
    );
  }
  return supabase;
}

/**
 * Syncs backend-issued JWT tokens into the browser Supabase client so direct
 * RLS queries or Storage signed uploads work seamlessly.
 */
export async function syncSupabaseSession(accessToken: string, refreshToken: string): Promise<void> {
  if (!supabase) return;
  try {
    await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
  } catch (err) {
    console.warn('[Supabase] Gagal menyinkronkan sesi:', err);
  }
}

export async function clearSupabaseSession(): Promise<void> {
  if (!supabase) return;
  try {
    await supabase.auth.signOut();
  } catch (err) {
    console.warn('[Supabase] Gagal menghapus sesi:', err);
  }
}
