---
name: oss-research-first
description: Protocolo obligatorio de triaje de complejidad y búsqueda en GitHub (vía MCP github o gh CLI) antes de implementar integraciones estándar (Nivel 2) o módulos algorítmicos/bajo nivel (Nivel 3).
---

# Protocolo Obligatorio: Triaje de Complejidad y Búsqueda OSS/GitHub

## 1. Clasificación Obligatoria Previa a Escribir Código
Antes de crear módulos de integración, servicios, parsers, motores o añadir dependencias:
- **Nivel 1 (UI / CRUD / lógica simple):** Consultar `docs/COMPONENTS.md` ➔ `~/.gemini/components/` ➔ implementar directo.
- **Nivel 2 (Integraciones y patrones estándar: pagos, auth, webhooks, PDF, Excel, colas, sync, seeds y escrituras masivas en Postgres/Supabase):**
  1. Si la tarea involucra Postgres/Supabase (`seeds`, `syncs`, migraciones o escrituras masivas), consultar también la skill `supabase-postgres-best-practices` antes de diseñar las queries.
  2. Verificar primero si ya existe solución blindada en `~/.gemini/components/`.
  3. Si no existe, buscar librerías oficiales y repositorios de referencia en GitHub usando el **MCP `github`** (o fallback `gh search repos` / `search_web`).
- **Nivel 3 (Algorítmico / bajo nivel: 3D/CSG, DWG/DXF, BLE/ESP-IDF, solvers, CRDT, canvas):**
  1. Investigar obligatoriamente repositorios mantenidos en GitHub (vía MCP `github` en subagente `research` para no saturar contexto).
  2. Extraer librería recomendada, algoritmo probado, fragmentos útiles y edge cases de issues/tests.

## 2. Filtro de Seguridad y Licencias
- **Licencias permitidas:** `MIT`, `Apache-2.0`, `BSD`, `ISC` (o `Propia`).
- **Licencias bloqueadas:** `GPL` / `AGPL` están prohibidas en proyectos comerciales salvo autorización explícita (`APROBADA-POR-USUARIO`).
- Adaptar siempre cualquier fragmento extraído a los **Design Tokens por rol** y **Leyes de Física de UI** del proyecto.

## 3. Evidencia Obligatoria para `verify-gate.cjs`
Registrar en `docs/DECISIONS.md` o `docs/STATE.md` el bloque:
```markdown
[TRIAJE-OSS]
- Nivel: 2
- Fuente: https://github.com/org/repo (o ~/.gemini/components/...)
- Licencia: MIT
- Decisión: Adoptado paquete oficial / fragmento adaptado para ...
```

### Caso sin resultados viables
- Si encontraste repos pero ninguno sirve, poné sus URLs en `Fuente:` indicando `(descartado: motivo)` y `Licencia: Propia`.
- Si la búsqueda devolvió literalmente 0 repos, usá:
  - `Fuente: Busqueda-sin-match ("<query exacta buscada>")`
  - `Licencia: Propia`
  - `Decisión: Implementación propia tras confirmar ausencia de repositorios viables.`

## 4. Ejecución Autónoma y Silenciosa
- El agente ejecuta el triaje, selecciona e integra de forma autónoma librerías o fragmentos con licencia permisiva (`MIT`, `Apache-2.0`, `BSD`, `ISC`), dejando la evidencia únicamente en `docs/DECISIONS.md` (`[TRIAJE-OSS]`).
- **No** agregar secciones de repositorios encontrados en las respuestas al usuario salvo que el usuario lo pida expresamente o que el único candidato viable tenga licencia `GPL`/`AGPL`.
