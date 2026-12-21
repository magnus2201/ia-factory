import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Cliente Supabase Universal (IA Factory - Antigravity 2.0)
 * Lee credenciales exclusivamente desde variables de entorno.
 * Nunca hardcodear URLs, keys ni compartir proyectos entre aplicaciones distintas.
 */
const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};

const supabaseUrl = env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = env.VITE_SUPABASE_ANON_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY || '';

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
  supabaseAnonKey &&
  !supabaseUrl.includes('not-configured')
);

if (!isSupabaseConfigured) {
  console.warn(
    '[Supabase] Faltan VITE_SUPABASE_URL o VITE_SUPABASE_ANON_KEY en .env. La aplicación operará en modo local hasta configurar las credenciales.'
  );
}

export const supabase: SupabaseClient = createClient(
  isSupabaseConfigured ? supabaseUrl : 'https://not-configured.supabase.co',
  isSupabaseConfigured ? supabaseAnonKey : 'not-configured-anon-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'pkce'
    }
  }
);

export const googleLoginEnabled = env.VITE_GOOGLE_LOGIN !== 'false';
