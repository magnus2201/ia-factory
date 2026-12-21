---
name: session-handoff
description: Use this skill when ending a session, wrapping up a task, handing off work for a new conversation, or updating the project continuity state.
---

# Session Handoff (Cierre Determinista y Continuidad de Sesiones v2.0)

Esta habilidad asegura que ninguna sesión o tarea cierre con código roto, secretos expuestos o documentación desactualizada, garantizando continuidad total entre sesiones.

## Procedimiento de 4 Pasos

### 1. Auditoría de Estado Real
- Revisar los archivos modificados, agregados (`untracked`) y commiteados respecto a la rama base.
- Contrastar lo implementado contra el 100% de los requisitos originales solicitados por el usuario.

### 2. Registro Estructurado en Memoria Persistente
- **Estado Vivo ([docs/STATE.md](file:///docs/STATE.md)):** Actualizar la línea `Última actualización:` con la fecha ISO actual (`YYYY-MM-DD`) y completar con contenido real las 3 secciones obligatorias:
  1. `## Estado Actual`
  2. `## Últimos Cambios` (qué se pidió y qué se modificó)
  3. `## Próximo Paso`
- **Decisiones ([docs/DECISIONS.md](file:///docs/DECISIONS.md)):** Asentar toda decisión arquitectónica o técnica confirmada en la sesión (`DEC-XXX`).
- **Lecciones ([docs/KNOWN_ISSUES.md](file:///docs/KNOWN_ISSUES.md)):** Asentar todo bug resuelto o corrección del usuario (`ISS-XXX`) con causa raíz y medida preventiva.
- **Componentes ([docs/COMPONENTS.md](file:///docs/COMPONENTS.md)):** Registrar cualquier nuevo componente, hook o módulo reutilizable creado.

### 3. Barrera Determinista ("Scripts decide done")
- Ejecutar el Gatekeeper (en modo estándar, o `--pr` si se prepara entrega/PR):
  ```powershell
  node "~\.gemini\config\scripts\verify-gate.cjs"
  ```
- Si el Gatekeeper devuelve código `1`, **está prohibido cerrar la sesión o crear PR**. Resolver la causa raíz y volver a ejecutar hasta obtener `VERDICT: GATE PASSED` (código `0`).

### 4. Síntesis de Entrega al Usuario
- Presentar el resumen de cierre:
  1. **Cambios efectuados y archivos tocados.**
  2. **Evidencia real de `verify-gate.cjs` (`GATE PASSED`) y del Auditor Independiente (si aplicó).**
  3. **Decisiones/Componentes registrados en `docs/`.**
  4. **Próximo paso recomendado.**
