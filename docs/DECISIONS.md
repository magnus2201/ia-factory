# Decisiones Técnicas: ia-factory

## [TRIAJE-OSS] Módulos de plantilla en `components/services/`
- Nivel: 1 (plantillas reutilizables propias de IA Factory, sin lógica de negocio ni algoritmos externos propietarios)
- Módulos: `components/services/fetchWithAuth.ts`, `components/services/indexedDbStorage.ts`, `components/services/supabaseClient.ts`
- Fuente: Código propio de IA Factory (`~/.gemini/components/services/`)
- Licencia: MIT
- Decisión: Mantener como plantillas canónicas reutilizables para proyectos nuevos inicializados con IA Factory.

## [DETERMINISM-AUDIT] IA Factory v5.3.0
- Tipo-Posible: determinista-puro
- Implementación-Determinista: `scripts/ephemeral-state.cjs`, `scripts/init-project-memory.cjs`, `scripts/pre-tool-guard.cjs`, `scripts/verify-gate.cjs`, `scripts/scan-project-arch.cjs`, `scripts/session-brief.cjs`
- Alcance: Fuente única de estado efímero (`[EPHEMERAL-STATE-COMMITTED]` + merge idempotente en `.gitignore`), bloqueo de `git worktree add` manual (`[CANONICAL-HELPER-REQUIRED]` -> `worktree-helper.cjs`), principio único de autonomía/escalado y directiva de auto-reparación con `ask_question` en `rules/GEMINI.md` (5,909 B ≤ 6,144 B), escaneo arquitectónico profundo (`schemaVersion: 3`), colisiones/renombres deterministas `<Stem>-<rol>.ext`, cierre de bypasses demo, restricciones de runtime y gates de stack (`RLS`, `Python`, `3D`, `Firmware`).
