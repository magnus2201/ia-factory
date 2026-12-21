---
name: commit-message
description: Genera y valida mensajes de commit en inglés con formato `[Action](Component): Description` priorizando extracción determinista por script (`commit-msg-helper.cjs`) antes de usar tokens de IA.
---

# Commit Message (Deterministic-First Hybrid)

1. **Extracción determinista (0 tokens de formato):**
   Ejecutá `node ~/.gemini/config/scripts/commit-msg-helper.cjs suggest` para obtener `suggestedAction`, `suggestedComponent`, `files` y `template`.
2. **Aporte mínimo de IA:**
   Completá únicamente la descripción corta en inglés con verbo imperativo (sin punto final, total `<= 72` caracteres).
3. **Validación determinista:**
   Validá el resultado con `node ~/.gemini/config/scripts/commit-msg-helper.cjs validate "<mensaje>"` y entregalo en un bloque de código.
   *(El hook `pre-tool-guard.cjs` rechaza `git commit -m` que no cumpla este formato).*
