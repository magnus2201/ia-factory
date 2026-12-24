# Estado Vivo: ia-factory

Última actualización: 2026-12-24

## Estado Actual
IA Factory v5.3.0 (`feature/arch-scanner-demo-hardening`) — Deep Architecture Scanner + Cierre de Bypasses Demo + Anti-Duplicación Fase 2 por Nombre-Rol Determinista + Reglas Deterministas de Stack.

## Últimos Cambios
- **`scripts/ephemeral-state.cjs` [NEW]:** Fuente única de verdad para estado efímero de IA Factory (recibos `.verify-*-receipt.json`, `docs/GATE_*.lock`, `docs/GATE_AUDIT.log`, `.demo-local/`, `local-demo/`).
- **`scripts/init-project-memory.cjs`:** Merge idempotente en `.gitignore` existente usando `ephemeral-state.cjs`.
- **`scripts/pre-tool-guard.cjs`:** Bloquea `git worktree add` manual (`[CANONICAL-HELPER-REQUIRED]`) para forzar `worktree-helper.cjs start <slug>` (que enlaza `node_modules`).
- **`scripts/verify-gate.cjs`:** Bloquea `[EPHEMERAL-STATE-COMMITTED]` si algún recibo/lock/log efímero entra en staging o en un commit.
- **`rules/GEMINI.md`:** Principio único de autonomía/escalado + directiva de auto-reparación de la Factory (`ask_question` en el mismo turno si un fix toca hooks protegidos).
- **`scripts/scan-project-arch.cjs` [NEW]:** Escáner arquitectónico profundo (zero-LLM, `schemaVersion: 3`) que detecta runtimes (`aws-lambda`, `cloudflare-workers`, `vercel-serverless`, `spa-vite`, `nextjs`, `express-server`, `fastify-server`, `nestjs-server`, `react-native-expo`, `python-fastapi/django/flask`, `firmware-esp-idf/platformio`, `supabase`, `postgres`), deriva `runtimeConstraints` duras (`NO-PERSISTENT-SOCKETS`, `NO-NODE-FS-IN-WORKERS`, `CLIENT-ONLY-NO-NODE-BUILTIN`), indexa exports/rutas/stores/contexts/components (incluyendo `components/` en raíz) y activos `demo/` (`demoMountedInRouter`), audita `existingDuplicates` + genera `renamePlan` determinista `<Stem>-<rol>.ext` (priorizando scope real `admin`/`manager`/`dashboard`/`api-v1`/`shared`/`common`/`utils`/`data`), y valida/reemplaza documentación obsoleta (`docs/ARCHITECTURE.md`, `docs/FEATURE_MAP.md`, `docs/COMPONENTS.md`).
- **`scripts/init-project-memory.cjs`:** Integra `scan-project-arch.cjs` automáticamente en proyectos existentes (y con `--rescan`), instala hooks `pre-commit`, `pre-push`, `post-merge` y `post-checkout` (auto-rescan), documenta `docs/ARCHITECTURE.md` / `docs/ARCHITECTURE_INDEX.json` en `AGENTS.md` y advierte si `allowInMain=true` sin `/demo` montada en el router principal.
- **`scripts/session-brief.cjs`:** Auto-re-escanea cuando falta `docs/ARCHITECTURE_INDEX.json`, tiene schema viejo o cambió `git HEAD`, y muestra runtime, `runtimeConstraints`, layout, colisiones y estado/activos de demo (`mountedInRouter`).
- **`scripts/verify-gate.cjs`:** Auto-refresca `docs/ARCHITECTURE_INDEX.json` tras gate verde (`totalFailures === 0`, nunca antes del chequeo de duplicados), además de todas las reglas v5.3.0:
  - Cierra bypasses de `[DEMO_LEAK_BLOCKED]`: `isDemoModeActive`, `setDemoMode`, `enableDemoMode`, `DEMO-FILE-OUTSIDE-SANDBOX` (`src/lib/demo*.ts`), imports `@/lib/demo*` desde `src/`.
  - `verifyDemoCoevolutionCompliance` lee el layout real desde `docs/ARCHITECTURE_INDEX.json` (cubre `src/pages/`, `src/store/`, `src/lib/`, `src/context/`, además de `src/features/`, `src/services/`, `src/hooks/`).
  - Corrige excepción `datos-reales` en `verifyCustomHardRules` para incluir `isIsolatedDemoRouteFile` y `isDemoToggleComponentFile` cuando `allowInMain: true`.
  - Agrega Fase 2 `[DUPLICATE-FEATURE-RISK]` (FAIL inmediato en `standard` y `strict`) con algoritmo determinista de nombres `<Stem>-<rol>.ext` congruente con `scan-project-arch.cjs`, más bloqueo de árbol demo paralelo.
  - Agrega `[RUNTIME-CONSTRAINT-VIOLATION]` desde `docs/ARCHITECTURE_INDEX.json` (ej. sockets persistentes en serverless, `fs` en Vite SPA).
  - Agrega reglas deterministas de stack: `[RLS-MISSING]`, `[RLS-ESCALATION-RISK]`, `[PY-UNSAFE-CODE]`, `[THREE-GPU-LEAK]`, `[THREE-FRAME-SETSTATE]`, `[FW-ISR-BLOCKING]`.
  - Amplía `verifyRuleDeterminismAudit` para incluir `preferences/*.md` y límite `rules/GEMINI.md <= 6144` bytes (`[GEMINI-MD-TOO-LARGE]`).
  - Valida `duplicationChecked` y `existingAssetsConsulted` en `.verify-audit-receipt.json` en nivel `strict` cuando existe `docs/ARCHITECTURE_INDEX.json`.
- **`skills/independent-reviewer/SKILL.md`:** Añade Eje 5 (coherencia arquitectónica y no duplicación) y campos `duplicationChecked` / `existingAssetsConsulted`.
- **`rules/GEMINI.md`:** Referencia `docs/ARCHITECTURE_INDEX.json`, `docs/ARCHITECTURE.md` y convención `<Stem>-<rol>.ext`.
- **`user-rules-plugin/skills/datos-reales-only/SKILL.md`:** Añade excepción explícita para demo aislada cuando `demoMode.enabled: true`.
- **Kit de pagos reutilizable incluido (`components/payments/mercadopago/`):** `MercadoPagoAccountCard.tsx`, `mpCrypto.js`, `README.md` (sin secretos ni valores específicos de proyecto).
- **Bóveda y utilidades incluidas en v5.3.0:** `install.cjs`, `mcp/free-worker-mcp.cjs`, `examples/animations/mobile-animations-demo.html`, `examples/animations/web-animations-demo.html`, `scripts/android-ui-probe.cjs`, `scripts/checkpoint-manager.cjs`, `scripts/commit-msg-helper.cjs`, `scripts/pre-tool-guard.cjs`, `scripts/stop-gate-guard.cjs`, `scripts/ui-physics-probe.cjs`, `scripts/worktree-helper.cjs`, `skills/git-seguro/scripts/instalar.cjs`, `components/auth/AuthModal.tsx`, `components/auth/SupabaseAuthContext.tsx`, `components/auth/UserMenu.tsx`, `components/db/base_schema.sql`, `components/mobile/AppModal.tsx`, `components/motion/MotionPersistentButton.tsx`, `components/motion/MotionPersistentSurface.tsx`, `components/motion/MotionPresenceList.tsx`, `components/motion/MotionToastStack.tsx`, `components/services/fetchWithAuth.ts`, `components/services/indexedDbStorage.ts`, `components/services/supabaseClient.ts`, `components/ui/Avatar.tsx`, `components/ui/Badge.tsx`, `components/ui/Button.tsx`, `components/ui/Card.tsx`, `components/ui/DropdownMenu.tsx`, `components/ui/ImageCarousel.tsx`, `components/ui/Input.tsx`, `components/ui/Modal.tsx`, `components/ui/NumberInput.tsx`, `components/ui/SaveStatusButton.tsx`, `components/ui/Select.tsx`, `components/ui/Sheet.tsx`, `components/ui/SlideTabs.tsx`, `components/ui/Switch.tsx`, `components/ui/Table.tsx`, `components/ui/Tooltip.tsx`.
- **Versiones alineadas:** `version.json`, `package.json`, `README.md` → `5.3.0`.

## [DETERMINISM-AUDIT]
- Tipo-Posible: determinista-puro
- Implementación-Determinista: `scripts/scan-project-arch.cjs`, `scripts/verify-gate.cjs`, `scripts/init-project-memory.cjs`, `scripts/session-brief.cjs`
- Alcance: Escaneo arquitectónico profundo, aislamiento demo sin bypasses, anti-duplicación determinista por nombre-rol, restricciones de runtime, RLS Supabase, seguridad Python, memoria GPU 3D/WebGL, estabilidad ISR Firmware, límite de tamaño `GEMINI.md` y cobertura `preferences/*.md`.

## Próximo Paso
Instalado y verificado localmente en IA Factory v5.3.0 (`feature/arch-scanner-demo-hardening`). Pendiente de commit/PR si el usuario desea trackear los archivos del repo.

## Verificación v5.3.0
- `[RUNTIME-UNIT]` `scripts/test-arch-and-stack-gates.cjs`: **50 / 50 PASS** (Suites 1–8, incluyendo regresiones #1–#6 del Auditor).
- `[RUNTIME-UNIT]` `scripts/test-ia-factory-adversarial.cjs`: **14 / 14 PASS** (`ADV-01`–`ADV-14`).
- `[RUNTIME-UNIT]` `scripts/test-ia-factory.cjs`: **175 / 176 PASS** (`E1` y `E3.9` PASS; único fallo `A9` debido a archivos untracked preexistentes en el working tree — en repo limpio devuelve `allow`).
- **Independent Code Auditor** (`5edf0937-dafe-4443-951b-08694e8ac58c`, ciclo 2): **`APPROVED`** (recibo `.verify-audit-receipt.json`).
- **Independent QA Test Writer** (`430f2040-bd58-4b8a-a9a1-0ad9232f325b`, ciclo 2): **`PASS`** (recibo `.verify-qa-receipt.json`).
- `diffHash`: `feb7692071465a0e6e5e8f40cbe89f3415651508f10aabb876ded29f64f73461`.
- `rules/GEMINI.md`: 5,912 bytes (≤ 6,144 bytes).
