# IA Factory v5.3.0 — Lean Deterministic Core + Deep Arch Scan

Infraestructura determinista, liviana y económica en tokens para desarrollar proyectos con Antigravity 2.0.

## Cambios Clave en v5.3.0
1. **`GEMINI.md` 80% más liviano (~850 tokens) + Preferencias por Stack bajo demanda (`~/.gemini/preferences/`):**
   - Reglas de Web/UI, Supabase, 3D/WebGL, Python y Firmware solo se cargan cuando el proyecto usa ese stack.
   - Sin bloque `prefok` repetitivo en cada respuesta.
2. **Inicializador Inteligente (`scripts/init-project-memory.cjs`):**
   - Detecta automáticamente si el proyecto es Web o no: solo crea `docs/FEATURE_MAP.md`, `docs/tokens.css` y `docs/COMPONENTS.md` en proyectos web.
   - Inicializa Git (`main` + `dev`) y crea automáticamente un repositorio **privado** en GitHub (`gh repo create --private`) si no tiene remoto (usar `--local-only` para omitir).
3. **Verificación Determinista sin Quíntuple Ejecución (`verify-gate.cjs` + `stop-gate-guard.cjs`):**
   - Caché por hash de diff (TTL 5 min) para evitar re-correr el gate 5 veces sobre el mismo estado.
   - `stop-gate-guard.cjs` hace fast-exit `<50ms` en turnos de solo lectura sin cambios pendientes.
   - Niveles reales (`basic`/`standard`/`strict`) y política única de **auto-merge a `dev` salvo conflictos con la rama base**.
   - **Auditor Independiente + QA Test Writer SIEMPRE en cambios de código**, ligados al `diffHash` SHA-256 con ciclo determinista de hasta **5 rondas** (`cycle <= 5`) y bloqueo de auto-aprobación.
4. **Herramientas rápidas y seguras:**
   - `session-brief.cjs`: resume rama, estado, commits, scripts y `docs/STATE.md` en una sola salida compacta.
   - `checkpoint-manager.cjs`: excluye `node_modules`/`.venv`/`dist` y añade `prune`.
   - `toggle-factory-hooks.ps1` + `disable-scope-guard.ps1` (UTF-8 sin BOM).
   - `hooks.json` cubre también `call_mcp_tool` (`free-worker`) y herramientas de búsqueda (`grep_search`, `find_by_name`, `list_dir`).

## Bóveda de Componentes y Kit Mercado Pago (`components/`)
- **`components/ui/`, `components/motion/`, `components/auth/`, `components/services/`, `components/db/`**: Primitivas UI/Motion, autenticación Supabase y almacenamiento IndexedDB reutilizables con Design Tokens.
- **`components/payments/mercadopago/`**: Kit genérico libre de secretos para integrar **Mercado Pago** (OAuth, `MercadoPagoAccountCard.tsx`, cifrado AES-256-GCM y firma HMAC-SHA256 `x-signature` en `mpCrypto.js`, más guía paso a paso en `README.md`).

## Instalación
```bash
node install.cjs
```
