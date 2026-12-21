---
name: free-worker-offload
description: Delega tareas pesadas de bajo razonamiento (web scraping + extracción HTML->JSON, resumen de logs/docs largos, boilerplate i18n/seeds) al servidor MCP `free-worker` conectado a APIs gratuitas y al gateway `fcc-server` (61 proveedores).
---

# Free Worker Offload (IA Factory v5.2.0)

Esta skill define el protocolo de delegación hacia el servidor MCP nativo `free-worker` ([`free-worker-mcp.cjs`](file:///C:/Users/Admin/.gemini/config/mcp/free-worker-mcp.cjs)) para conservar cuota y ventana de contexto del modelo principal.

## 1. Cuándo Delegar a `free-worker`
- **`offload_scrape_extract`:** Descargar una URL, limpiar `<script>`/`<style>`/tags en Node.js (**0 tokens**) y extraer JSON o Markdown estructurado usando el tier gratuito + caché local (1h).
- **`offload_summarize_text`:** Resumir logs de build extensos, salidas largas o documentación técnica antes de incorporarla al contexto principal.
- **`offload_draft_task`:** Generar borradores mecánicos (`boilerplate`, `i18n`, `docs`, `research`, `sql_seed`) que luego revisa el agente principal.
- **`free_providers_status`:** Verificar qué proveedores gratuitos o gateways locales (`fcc-server` en `http://127.0.0.1:8082/v1`, Groq, Cerebras, Gemini, OpenRouter, Mistral, Ollama) están disponibles sin exponer keys.

## 2. Qué NUNCA Delegar a `free-worker`
- Arquitectura del sistema, decisiones de diseño o cambios multi-módulo críticos.
- Autenticación, RLS/SQL de seguridad, pagos/billing o manejo de credenciales.
- `QA Test Writer` ni auditoría independiente (`independent-reviewer`) ni verificación final (`verify-gate.cjs`).

## 3. Cómo Conectar los 61 Proveedores de `Alishahryar1/free-claude-code`
1. Iniciá `fcc-server` localmente (expone `http://127.0.0.1:8082/v1` compatible con OpenAI).
2. `free-worker` detecta automáticamente `http://127.0.0.1:8082/v1` como primer eslabón de la cascada (o podés configurar keys directas en `~/.gemini/config/.env.free-worker`).
