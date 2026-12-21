---
name: independent-reviewer
description: Ejecuta Auditoría Independiente (read-only) y QA Test Writer obligatorios ante cualquier cambio de código, ligados al diffHash SHA-256 con ciclo automático de corrección hasta un máximo de 5 rondas.
---

# Independent Reviewer & QA Separation (Ciclo Determinista Máx. 5)

Ante **cualquier cambio en archivos de código fuente** (sin importar tamaño), el Builder nunca se auto-aprueba. Deben ejecutarse **siempre ambos roles independientes**:

1. **Independent Code Auditor (`TypeName: "research"`, solo lectura)**
2. **Independent QA Test Writer (separado del Builder)**

## Selección de Modelo (Ahorro de Tokens sin Perder Cobertura)
- **Diff ≤ 50 líneas y fuera de rutas críticas:** usar `Model: "flash"`.
- **Diff > 50 líneas o rutas críticas (`auth`, `rls`, `payments`, `billing`, `migrations`, `security`, `hooks`):** usar `Model: "inherit"`.

## Ejes de Auditoría del Subagente Read-Only
1. Cumplimiento exacto de requisitos del usuario.
2. Bugs lógicos, condiciones de carrera, manejo de errores y seguridad (secretos/RLS/inyección).
3. Regresiones y respeto estricto del alcance (`ACTIVE_SCOPE.json` si existe).
4. Calidad real de tests (prohibidos tests tautológicos que solo hacen `readFileSync` buscando substrings).
5. **Coherencia arquitectónica y no duplicación:** consultar `docs/ARCHITECTURE_INDEX.json`, `docs/ARCHITECTURE.md` y `docs/FEATURE_MAP.md` antes de aprobar; verificar que el diff no duplique rutas, stores, componentes ni árboles demo existentes, y que respete las `runtimeConstraints` del proyecto (ej. sin sockets persistentes en serverless). Si dos archivos comparten base pero cumplen funciones distintas, verificar nombres deterministas `<Stem>-<rol>.ext`.

## Ciclo Determinista de Corrección (Hasta 5 Ciclos)
1. Calcular el `diffHash` actual con `node "~/.gemini/config/scripts/verify-gate.cjs" --print-diff-hash --dir "<repo>"` (o dejar que los recibos incluyan el `diffHash` exacto reportado por `verify-gate.cjs`).
2. Lanzar **Independent Code Auditor** (`TypeName: "research"`, `Role: "Independent Code Auditor"`) y **Independent QA Test Writer**.
3. Si alguno devuelve `MUST_FIX` / `FAIL`:
   - El Builder corrige todos los hallazgos.
   - Al editar el código, el `diffHash` cambia e **invalida deterministamente** cualquier recibo previo.
   - Incrementar `cycle` (`1 → 2 → 3 → 4 → 5`) y volver a auditar/validar.
   - Si se llega a `cycle > 5` sin `APPROVED`/`PASS`, **detenerse y escalar al usuario** con los hallazgos pendientes.

## Formato Exacto de Recibos Validados por `verify-gate.cjs`
- **`.verify-audit-receipt.json`:**
  ```json
  {
    "auditor": "Independent Code Auditor",
    "conversationId": "<auditor-conv-id>",
    "builderConversationId": "<builder-conv-id>",
    "diffHash": "<sha256-del-diff-de-codigo>",
    "cycle": 1,
    "maxCycles": 5,
    "status": "APPROVED",
    "verifiedAt": "<ISO-8601>",
    "filesAudited": ["src/ejemplo.ts"],
    "duplicationChecked": true,
    "existingAssetsConsulted": ["docs/ARCHITECTURE_INDEX.json", "docs/FEATURE_MAP.md"]
  }
  ```
- **`.verify-qa-receipt.json`:**
  ```json
  {
    "qaWriter": "Independent QA Test Writer",
    "conversationId": "<qa-conv-id>",
    "builderConversationId": "<builder-conv-id>",
    "diffHash": "<sha256-del-diff-de-codigo>",
    "cycle": 1,
    "maxCycles": 5,
    "status": "PASS",
    "verifiedAt": "<ISO-8601>",
    "testsAddedOrVerified": ["tests/ejemplo.test.ts"]
  }
  ```
`verify-gate.cjs` valida deterministamente que `diffHash` coincida con el diff de código actual, `conversationId !== builderConversationId`, `conversationId` exista en `brain/`, `cycle <= 5` y `verifiedAt` sea posterior a la última edición.
