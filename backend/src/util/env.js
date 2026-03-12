import { z } from 'zod';

const EnvSchema = z.object({
  PORT: z.coerce.number().default(4000),
  NODE_ENV: z.string().default('development'),

  // Optional at boot; endpoints that require Supabase will validate at runtime.
  SUPABASE_URL: z.string().optional().default(''),
  SUPABASE_ANON_KEY: z.string().optional().default(''),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional().default(''),

  SUPABASE_DATASETS_BUCKET: z.string().default('datasets'),
  SUPABASE_SYNTHETIC_BUCKET: z.string().default('synthetic-datasets'),
  SUPABASE_REPORTS_BUCKET: z.string().default('reports'),

  AI_ENGINE_URL: z.string().url().default('http://localhost:8000'),
  WEB_ORIGIN: z.string().default('http://localhost:5173'),
  FIREBASE_SERVICE_ACCOUNT_JSON: z.string().optional(),
});

export const env = EnvSchema.parse(process.env);

export function isSupabaseConfigured() {
  return Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);
}

