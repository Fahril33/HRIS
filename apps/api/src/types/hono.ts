import type { RequestMeta, UserRole } from '@hris/shared';
import type { Env } from '../env';
import type { SupabaseClients, TypedSupabaseClient } from '../lib/supabase';

export interface AuthProfile {
  id: string;
  employee_code: string;
  full_name: string;
  email: string | null;
  role: UserRole;
  region_id: string | null;
  work_location_id: string | null;
  is_active: boolean;
}

export interface AuthContext {
  userId: string;
  accessToken: string;
  profile: AuthProfile;
  requestMeta: RequestMeta;
}

export interface AppBindings {
  Variables: {
    env: Env;
    clients: SupabaseClients;
    auth: AuthContext;
    supabaseUser: TypedSupabaseClient;
    supabaseService: TypedSupabaseClient;
  };
}
