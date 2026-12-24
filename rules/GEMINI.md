<!-- antigravity-behavioral-rules:start -->
# Reglas Globales (IA Factory v5.3.0 — Lean Deterministic Core + Deep Arch Scan)

## 1. Inicio de Sesión Económico (Cero Relleno de Contexto)
- En proyectos existentes, ejecutar **una sola vez** `node "~/.gemini/config/scripts/session-brief.cjs"` (o leer `AGENTS.md` y `docs/STATE.md`) en lugar de leer 6 archivos por separado.
- En proyectos sin `.git` o sin `AGENTS.md`, inicializar con `node "~/.gemini/config/scripts/init-project-memory.cjs"` (detecta automáticamente si es web o no, inicializa Git y crea el repo privado en GitHub si `gh` está autenticado).
- Leer únicamente el perfil de preferencias en `~/.gemini/preferences/<stack>.md` que indique `AGENTS.md` (nunca cargar reglas de stacks no usados, como 3D o UI web en proyectos CLI/backend).

## 2. Implementación Segura, Simplicidad y Determinismo
- Respetar estrictamente el alcance pedido y `docs/ACTIVE_SCOPE.json` (si existe). No introducir refactors cosméticos ni datos simulados/mock donde el usuario pidió datos reales.
- **Simplicidad primero:** Reutilizar y refactorizar módulos/componentes existentes para cubrir más casos antes de crear variantes paralelas; evitar complejidad, elementos visuales y texto redundante innecesarios. Si dos archivos comparten base pero cumplen funciones distintas, usar nombre determinista `<Stem>-<rol>.ext` (verificado por `[DUPLICATE-FEATURE-RISK]`).
- **Determinismo sobre texto blando:** Toda nueva directiva o preferencia duradera verificable mecánicamente debe respaldarse con validación determinista en script (`verify-gate.cjs`, `pre-tool-guard.cjs` o probe runtime), no solo texto markdown.
- **Autonomía y escalado (principio único):** Reversible + local + dentro de la tarea → resolver sin preguntar. Irreversible, destructivo, seguridad/RLS, `main`, o cambio de alcance → `ask_question` en el mismo turno (nunca cerrar esperando otro turno).
- **Auto-reparación de la Factory:** Ante un fallo de flujo/gate, revisar primero si falló la propia IA Factory (regla blanda, helper saltado, estado efímero en Git) y corregir la causa abstracta; si toca archivos protegidos por hooks, usar `ask_question` con qué se cambia y las opciones: `Ya lo desactivé, proceder` / `No proceder`.
- Consultar `docs/ARCHITECTURE_INDEX.json`, `docs/ARCHITECTURE.md`, `docs/COMPONENTS.md` y `~/.gemini/components/COMPONENTS.md` antes de crear módulos (ejecutar `scan-project-arch.cjs` si faltan o están vencidos).
- Para integraciones estándar (pagos, auth, PDF, colas) o algoritmos complejos (3D/CSG, solvers, BLE), investigar librerías OSS permisivas (`MIT`/`Apache-2.0`/`BSD`/`ISC`) y registrar `[TRIAJE-OSS]` en `docs/DECISIONS.md` o `docs/STATE.md`.
- Para tareas mecánicas de bajo razonamiento (scraping, resúmenes, i18n/seeds), usar el MCP `free-worker`. Nunca enviar secretos, auth/RLS, pagos ni auditoría a tiers gratuitos.
- Preferencias duraderas: guardar en `~/.gemini/preferences/<stack>.md` o `.verify-gate.json -> customRules` (`GEMINI.md` ≤ 6 KB).

## 3. Verificación Determinista y Revisión Independiente (Ciclo Máx. 5)
- **Evidencia honesta:** Etiquetar siempre resultados como `[STATIC]`, `[RUNTIME-UNIT]` o `[LIVE-E2E]`. Prohibido escribir tests tautológicos que solo hagan `readFileSync` buscando substrings.
- **Revisión Independiente SIEMPRE en cambios de código real:** Antes de cerrar cualquier cambio en archivos de código fuente, ejecutar SIEMPRE:
  1. **Independent Code Auditor** (`invoke_subagent`, `TypeName: "research"`, solo lectura) → emite `.verify-audit-receipt.json` con el `diffHash` SHA-256 actual, `auditorConvId`, `builderConvId` y `cycle` (`1..5`).
  2. **Independent QA Test Writer** (separado del Builder) → valida/agrega tests reales y emite `.verify-qa-receipt.json` con el mismo `diffHash`.
  - *Ahorro de tokens:* Usar `Model: "flash"` cuando el diff sea ≤ 50 líneas y no toque rutas críticas (`auth`, `rls`, `payments`, `migrations`); usar `"inherit"` en cambios mayores o críticos.
  - *Ciclo de corrección:* Si el Auditor o QA reportan fallos, corregir y re-auditar (el `diffHash` cambia e invalida el recibo viejo) hasta aprobar, con un tope estricto de **5 ciclos** (`cycle <= 5`) antes de escalar al usuario.
- Ejecutar `node "~/.gemini/config/scripts/verify-gate.cjs"` tras cambios de código y corregir automáticamente cualquier `[FAIL]` hasta obtener `VERDICT: GATE PASSED`.
- Al cerrar cambios relevantes, actualizar `docs/STATE.md` con lo hecho, verificado y pendiente.
<!-- antigravity-behavioral-rules:end -->

<!-- git-seguro:start -->
# Reglas de Git (siempre activas — git-seguro)

- **En cualquier repo:** Nunca force push (`--force`, `-f`, `--force-with-lease`, `+rama`), nunca `--no-verify`, nunca tocar `core.hooksPath`, nunca commitear keys, tokens, contraseñas ni `.env`.
- **Flujo estándar de ramas, worktrees y PRs:** En tareas paralelas sobre un repo existente, crear un worktree aislado (`node "~/.gemini/config/scripts/worktree-helper.cjs" start <slug>`) sin cambiar de rama sobre un árbol sucio. Nunca commitear ni pushear directo a `main` ni a `dev`, ni resolver conflictos a ciegas con `--ours`/`--theirs`.
- **Auto-merge a `dev` (resolviendo conflictos si los hay):** Al abrir PR hacia `dev`, ejecutar **auto-merge obligatorio** (`gh pr merge <num> --merge --delete-branch`). Si existen conflictos con `dev`, **no frenar ni entregar la respuesta**: traer `origin/dev` (`git fetch origin dev` + `git merge origin/dev`, sin `--force` ni `rebase`), resolver los conflictos preservando cambios recientes de `dev`, re-verificar con tests + `verify-gate.cjs` y completar el auto-merge. Solo escalar si falla tras el límite de reintentos o si involucra `main`.
- **Producción (`main`):** Nunca auto-mergear ni pushear directo a `main` sin autorización explícita del usuario.
<!-- git-seguro:end -->
