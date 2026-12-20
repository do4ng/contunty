import { createClient, type SupabaseClient } from '@supabase/supabase-js';

declare global {
  var __CONTUNTY_SUPABASE__: SupabaseClient | undefined;
}

function readSupabaseConfig(): { url: string; key: string } {
  const env = (import.meta as { env?: ImportMetaEnv }).env;
  const url = env?.VITE_SUPABASE_URL?.trim() ?? '';
  const key =
    env?.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    env?.VITE_SUPABASE_ANON_KEY?.trim() ||
    '';
  return { url, key };
}

export function isSupabaseConfigured(): boolean {
  const { url, key } = readSupabaseConfig();
  return Boolean(url && key);
}

export function getSupabaseClient(): SupabaseClient {
  if (globalThis.__CONTUNTY_SUPABASE__) {
    return globalThis.__CONTUNTY_SUPABASE__;
  }

  const { url, key } = readSupabaseConfig();

  if (!url || !key) {
    throw new Error(
      'Supabase environment variables are missing. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local.',
    );
  }

  const client = createClient(url, key, {
    auth: {
      persistSession: typeof window !== 'undefined',
      autoRefreshToken: typeof window !== 'undefined',
      detectSessionInUrl: false,
    },
  });

  if (typeof window !== 'undefined') {
    globalThis.__CONTUNTY_SUPABASE__ = client;
  }

  return client;
}
