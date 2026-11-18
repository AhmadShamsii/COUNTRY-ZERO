import { z } from 'zod';

const schema = z.object({
  VITE_SUPABASE_URL: z.string().url(),
  VITE_SUPABASE_ANON_KEY: z.string().min(20),
});

const parsed = schema.safeParse(import.meta.env);
export const envOk = parsed.success;
export const env = parsed.success ? parsed.data : { VITE_SUPABASE_URL: 'http://invalid.local', VITE_SUPABASE_ANON_KEY: 'missing-key-missing-key' };
