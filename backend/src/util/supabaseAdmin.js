import { createClient } from '@supabase/supabase-js';
import { env, isSupabaseConfigured } from './env.js';

export function getSupabaseAdmin() {
  if (!isSupabaseConfigured()) {
    const err = new Error(
      'Supabase is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in backend/.env',
    );
    err.statusCode = 503;
    throw err;
  }

  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

