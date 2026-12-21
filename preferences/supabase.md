# Preferencias de Stack: Supabase & Postgres (Cargado solo en proyectos con Supabase/SQL)

- **Aislamiento de proyecto:** Cada app usa su propio proyecto Supabase. Leer siempre `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` (o equivalentes) desde variables de entorno; prohibido hardcodear URLs, anon keys o service role keys.
- **Reutilización global:** Reutilizar `~/.gemini/components/services/supabaseClient.ts`, `auth/SupabaseAuthContext.tsx`, `auth/AuthModal.tsx` y `db/base_schema.sql`.
- **RLS obligatorio y anti-escalación:** Toda tabla en `public` debe tener `ENABLE ROW LEVEL SECURITY`. Las políticas `UPDATE`/`INSERT` de perfiles/usuarios NUNCA deben permitir modificar `role` o `plan` desde el cliente.
- **Rendimiento SQL:** Evitar queries dentro de bucles (`for`/`map` con `await supabase.from(...)` o `pool.query(...)` — usar `.in(...)`, `JOIN` o RPC/batch).
