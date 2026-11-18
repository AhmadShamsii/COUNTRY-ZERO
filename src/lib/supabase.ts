import { createClient } from '@supabase/supabase-js';
import { env } from './env';

// Only the public anon/publishable key is ever used in the browser.
export const supabase = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'cz.auth' },
});
