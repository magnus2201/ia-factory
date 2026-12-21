# Decisiones Técnicas: ia-factory

## [TRIAJE-OSS] Módulos de plantilla en `components/services/`
- Nivel: 1 (plantillas reutilizables propias de IA Factory, sin lógica de negocio ni algoritmos externos propietarios)
- Módulos: `components/services/fetchWithAuth.ts`, `components/services/indexedDbStorage.ts`, `components/services/supabaseClient.ts`
- Fuente: Código propio de IA Factory (`~/.gemini/components/services/`)
- Licencia: MIT
- Decisión: Mantener como plantillas canónicas reutilizables para proyectos nuevos inicializados con IA Factory.

## [DETERMINISM-AUDIT] IA Factory v5.3.0
- Tipo-Posible: determinista-puro
- Implementación-Determinista: `scripts/scan-project-arch.cjs`, `scripts/verify-gate.cjs`, `scripts/init-project-memory.cjs`, `scripts/session-brief.cjs`
- Alcance: Escaneo arquitectónico profundo (`schemaVersion: 3`), auditoría de `existingDuplicates` + `renamePlan` determinista `<Stem>-<rol>.ext`, auto-rescan (`session-brief.cjs`, hooks `post-merge`/`post-checkout`, y post-gate verde en `verify-gate.cjs`), cierre de bypasses demo, restricciones de runtime, gates de stack (`RLS`, `Python`, `3D`, `Firmware`), límite `rules/GEMINI.md <= 6144` bytes y cobertura `preferences/*.md`.
