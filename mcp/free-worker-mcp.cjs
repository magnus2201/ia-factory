#!/usr/bin/env node
/**
 * free-worker-mcp.cjs - Native Node.js MCP Server for IA Factory v5.1.0
 *
 * Offloads heavy, low-reasoning tasks (web scraping extraction, large log/doc summarization,
 * mechanical boilerplate drafts) to free LLM APIs or Alishahryar1/free-claude-code's local
 * gateway (http://127.0.0.1:8082/v1) without external npm dependencies or Bash wrappers.
 *
 * Security:
 *  - Zero hardcoded secrets: reads keys only from process.env or ~/.gemini/config/.env.free-worker.
 *  - Never echoes API keys or Authorization headers in tool outputs or logs.
 *  - Validates http/https URLs strictly and enforces request timeouts.
 */

const { spawn } = require("child_process");
const crypto = require("crypto");
const dns = require("dns").promises;
const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");
const readline = require("readline");

const SERVER_NAME = "free-worker-mcp";
const SERVER_VERSION = "5.1.1";
const PROTOCOL_VERSION = "2024-11-05";
const DEFAULT_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

function loadLocalEnvFile() {
  const envFile =
    process.env.FREE_WORKER_ENV_FILE ||
    path.join(os.homedir(), ".gemini", "config", ".env.free-worker");
  if (!fs.existsSync(envFile)) return;
  try {
    const raw = fs.readFileSync(envFile, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && !(key in process.env)) {
        process.env[key] = val;
      }
    }
  } catch (_) {}
}

loadLocalEnvFile();

/**
 * Strip scripts, styles, comments, and HTML tags locally (0 LLM tokens spent).
 */
function cleanHtmlToText(rawHtml, maxChars = 24000) {
  if (typeof rawHtml !== "string") return "";
  let text = rawHtml;
  text = text.replace(/<!--[\s\S]*?-->/g, " ");
  text = text.replace(/<(script|style|noscript|svg|canvas|iframe)[^>]*>[\s\S]*?<\/\1>/gi, " ");
  text = text.replace(/<\/(p|div|li|tr|h[1-6]|section|article|br|hr)>/gi, "\n");
  text = text.replace(/<[^>]+>/g, " ");
  text = text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
  text = text
    .split(/\r?\n/)
    .map((l) => l.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");

  const limit = Math.max(500, Math.min(Number(maxChars) || 24000, 120000));
  if (text.length > limit) {
    text = text.slice(0, limit) + "\n...[TRUNCATED_BY_FREE_WORKER]";
  }
  return text;
}

function getCacheDir() {
  return (
    process.env.FREE_WORKER_CACHE_DIR ||
    path.join(os.homedir(), ".gemini", "cache", "free-worker")
  );
}

function readCache(cacheKey) {
  if (process.env.FREE_WORKER_CACHE_ENABLED === "0") return null;
  try {
    const filePath = path.join(getCacheDir(), `${cacheKey}.json`);
    if (!fs.existsSync(filePath)) return null;
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (!parsed || !parsed.timestamp) return null;
    if (Date.now() - parsed.timestamp > DEFAULT_CACHE_TTL_MS) return null;
    return parsed.data;
  } catch (_) {
    return null;
  }
}

function writeCache(cacheKey, data) {
  if (process.env.FREE_WORKER_CACHE_ENABLED === "0") return;
  try {
    const dir = getCacheDir();
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, `${cacheKey}.json`),
      JSON.stringify({ timestamp: Date.now(), data }),
      "utf8"
    );
  } catch (_) {}
}

function computeCacheKey(parts) {
  return crypto.createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

function getProviderConfigs() {
  const fccBase = (process.env.FCC_BASE_URL || "http://127.0.0.1:8082/v1").replace(/\/+$/, "");
  const ollamaBase = (process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434").replace(/\/+$/, "");

  return [
    {
      id: "fcc",
      name: "Free Claude Code Gateway (61 providers)",
      type: "openai",
      baseUrl: fccBase,
      apiKey: process.env.FCC_API_KEY || "",
      model: process.env.FCC_MODEL || "auto",
      configured: process.env.FCC_ENABLED !== "0",
      isLocalGateway: true
    },
    {
      id: "groq",
      name: "Groq Free Tier",
      type: "openai",
      baseUrl: "https://api.groq.com/openai/v1",
      apiKey: process.env.GROQ_API_KEY || "",
      model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
      configured: Boolean(process.env.GROQ_API_KEY)
    },
    {
      id: "cerebras",
      name: "Cerebras Free Tier",
      type: "openai",
      baseUrl: "https://api.cerebras.ai/v1",
      apiKey: process.env.CEREBRAS_API_KEY || "",
      model: process.env.CEREBRAS_MODEL || "llama-3.3-70b",
      configured: Boolean(process.env.CEREBRAS_API_KEY)
    },
    {
      id: "gemini",
      name: "Google Gemini Free Tier",
      type: "gemini",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta",
      apiKey: process.env.GEMINI_API_KEY || "",
      model: process.env.GEMINI_MODEL || "gemini-2.0-flash",
      configured: Boolean(process.env.GEMINI_API_KEY)
    },
    {
      id: "openrouter",
      name: "OpenRouter Free Models",
      type: "openai",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: process.env.OPENROUTER_API_KEY || "",
      model: process.env.OPENROUTER_MODEL || "openrouter/free",
      configured: Boolean(process.env.OPENROUTER_API_KEY)
    },
    {
      id: "mistral",
      name: "Mistral Free Tier",
      type: "openai",
      baseUrl: "https://api.mistral.ai/v1",
      apiKey: process.env.MISTRAL_API_KEY || "",
      model: process.env.MISTRAL_MODEL || "mistral-small-latest",
      configured: Boolean(process.env.MISTRAL_API_KEY)
    },
    {
      id: "ollama",
      name: "Ollama Local",
      type: "ollama",
      baseUrl: ollamaBase,
      apiKey: "",
      model: process.env.OLLAMA_MODEL || "llama3.1",
      configured: process.env.OLLAMA_ENABLED !== "0",
      isLocalGateway: true
    }
  ];
}

async function probeLocalGateway(provider) {
  const probeUrl =
    provider.type === "ollama"
      ? `${provider.baseUrl}/api/tags`
      : `${provider.baseUrl}/models`;
  try {
    const headers = {};
    if (provider.apiKey) headers["Authorization"] = `Bearer ${provider.apiKey}`;
    const res = await fetch(probeUrl, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(900)
    });
    if (!res.ok) return { reachable: false, models: [] };
    const json = await res.json().catch(() => ({}));
    const models = Array.isArray(json.data)
      ? json.data.map((m) => m.id).filter(Boolean)
      : Array.isArray(json.models)
      ? json.models.map((m) => m.name).filter(Boolean)
      : [];
    return { reachable: true, models };
  } catch (_) {
    return { reachable: false, models: [] };
  }
}

let fccChildProcess = null;
let fccStartPromise = null;

function cleanupFccChild() {
  if (fccChildProcess && !fccChildProcess.killed) {
    try {
      fccChildProcess.kill();
    } catch (_) {}
  }
  fccChildProcess = null;
}

function isLocalhostUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const h = u.hostname.toLowerCase();
    return h === "127.0.0.1" || h === "localhost" || h === "::1" || h === "[::1]";
  } catch (_) {
    return false;
  }
}

async function ensureFccStarted(provider) {
  const initialProbe = await probeLocalGateway(provider);
  if (initialProbe.reachable) return initialProbe;
  if (process.env.FCC_AUTO_START === "0" || !isLocalhostUrl(provider.baseUrl)) {
    return initialProbe;
  }
  if (fccStartPromise) return fccStartPromise;

  fccStartPromise = (async () => {
    const startCmd = (process.env.FCC_START_CMD || "fcc-server").trim();
    const parts = startCmd.split(/\s+/).filter(Boolean);
    const bin = parts[0];
    const cmdArgs = parts.slice(1);

    try {
      fccChildProcess = spawn(bin, cmdArgs, {
        detached: false,
        stdio: "ignore",
        windowsHide: true,
        shell: process.platform === "win32",
        env: {
          ...process.env,
          OPEN_ADMIN_BROWSER: "false",
          FCC_OPEN_ADMIN_BROWSER: "false"
        }
      });
      fccChildProcess.on("exit", () => {
        fccChildProcess = null;
      });
    } catch (_) {
      fccStartPromise = null;
      return { reachable: false, models: [] };
    }

    const deadline = Date.now() + (Number(process.env.FCC_AUTO_START_TIMEOUT_MS) || 8000);
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 300));
      const probe = await probeLocalGateway(provider);
      if (probe.reachable) {
        fccStartPromise = null;
        return probe;
      }
    }
    fccStartPromise = null;
    return { reachable: false, models: [] };
  })();

  return fccStartPromise;
}

async function callOpenAiCompatible(provider, systemPrompt, userPrompt, maxTokens = 2048) {
  let modelToUse = provider.model;
  if (provider.isLocalGateway && (!modelToUse || modelToUse === "auto")) {
    const probe =
      provider.id === "fcc"
        ? await ensureFccStarted(provider)
        : await probeLocalGateway(provider);
    if (!probe.reachable) {
      throw new Error(`Local gateway ${provider.baseUrl} is not reachable`);
    }
    if (probe.models.length > 0) {
      modelToUse = probe.models[0];
    }
  }

  const headers = { "Content-Type": "application/json" };
  if (provider.apiKey) {
    headers["Authorization"] = `Bearer ${provider.apiKey}`;
  }

  const res = await fetch(`${provider.baseUrl}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: modelToUse,
      temperature: 0.1,
      max_tokens: maxTokens,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ]
    }),
    signal: AbortSignal.timeout(45000)
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => "");
    throw new Error(`HTTP ${res.status} from ${provider.id}: ${errBody.slice(0, 220)}`);
  }

  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new Error(`Empty completion from ${provider.id}`);
  }
  return { text: content.trim(), model: data.model || modelToUse };
}

async function callGemini(provider, systemPrompt, userPrompt, maxTokens = 2048) {
  const endpoint = `${provider.baseUrl}/models/${encodeURIComponent(provider.model)}:generateContent?key=${encodeURIComponent(provider.apiKey)}`;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: "user", parts: [{ text: userPrompt }] }],
      generationConfig: { temperature: 0.1, maxOutputTokens: maxTokens }
    }),
    signal: AbortSignal.timeout(45000)
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => "");
    throw new Error(`HTTP ${res.status} from gemini: ${errBody.slice(0, 220)}`);
  }

  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
  if (!text.trim()) {
    throw new Error("Empty completion from gemini");
  }
  return { text: text.trim(), model: provider.model };
}

async function callOllama(provider, systemPrompt, userPrompt) {
  const probe = await probeLocalGateway(provider);
  if (!probe.reachable) {
    throw new Error(`Ollama not reachable at ${provider.baseUrl}`);
  }
  const modelToUse =
    probe.models.includes(provider.model) || probe.models.length === 0
      ? provider.model
      : probe.models[0];

  const res = await fetch(`${provider.baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: modelToUse,
      stream: false,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ]
    }),
    signal: AbortSignal.timeout(60000)
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ollama`);
  }
  const data = await res.json();
  const content = data?.message?.content || "";
  if (!content.trim()) {
    throw new Error("Empty completion from ollama");
  }
  return { text: content.trim(), model: modelToUse };
}

async function runWithProviderCascade(preferredProvider, systemPrompt, userPrompt, maxTokens = 2048) {
  const all = getProviderConfigs();
  const candidates =
    preferredProvider && preferredProvider !== "auto"
      ? all.filter((p) => p.id === preferredProvider && p.configured)
      : all.filter((p) => p.configured);

  if (candidates.length === 0) {
    throw new Error(
      `No configured providers matched "${preferredProvider || "auto"}". Configure FCC (http://127.0.0.1:8082/v1), GROQ_API_KEY, CEREBRAS_API_KEY, GEMINI_API_KEY, OPENROUTER_API_KEY, MISTRAL_API_KEY, or Ollama.`
    );
  }

  const errors = [];
  for (const prov of candidates) {
    try {
      let out;
      if (prov.type === "gemini") {
        out = await callGemini(prov, systemPrompt, userPrompt, maxTokens);
      } else if (prov.type === "ollama") {
        out = await callOllama(prov, systemPrompt, userPrompt);
      } else {
        out = await callOpenAiCompatible(prov, systemPrompt, userPrompt, maxTokens);
      }
      return { provider: prov.id, model: out.model, text: out.text };
    } catch (err) {
      errors.push(`${prov.id}: ${err.message}`);
    }
  }

  throw new Error(`All free worker providers failed:\n- ${errors.join("\n- ")}`);
}

function enforceRoleAllowed() {
  const role = String(process.env.FREE_WORKER_ROLE || process.env.AGY_AGENT_ROLE || "").trim();
  if (role && /\b(qa|auditor|reviewer|verifier)\b/i.test(role)) {
    throw new Error(`ROLE_BLOCKED: Agent role "${role}" is not permitted to invoke free-worker.`);
  }
  const cwdPolicy = path.join(process.cwd(), "docs", "QA_SANDBOX_POLICY.json");
  if (fs.existsSync(cwdPolicy)) {
    throw new Error("ROLE_BLOCKED: free-worker is disabled inside an active QA Sandbox.");
  }
}

function isPrivateOrReservedIp(ip) {
  if (!ip) return true;
  let clean = ip.toLowerCase().replace(/^::ffff:/, "");
  // Handle hex-encoded IPv4-mapped IPv6 like 7f00:1 or 7f00:0001 -> 127.0.0.1
  const hexMapped = clean.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (hexMapped && ip.toLowerCase().startsWith("::ffff:")) {
    const hi = parseInt(hexMapped[1], 16);
    const lo = parseInt(hexMapped[2], 16);
    clean = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
  }
  if (net.isIPv4(clean)) {
    const parts = clean.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(clean)) {
    if (clean === "::" || clean === "::1") return true;
    if (/^(fc|fd)[0-9a-f]{2}:/i.test(clean)) return true; // ULA fc00::/7
    if (/^fe[89ab][0-9a-f]:/i.test(clean)) return true; // link-local fe80::/10
    return false;
  }
  return false;
}

function isSensitiveFilePath(filePath) {
  const norm = String(filePath || "").replace(/\\/g, "/").toLowerCase();
  const base = path.posix.basename(norm);
  if (/^\.env(\.|$)/i.test(base) && !base.endsWith(".example")) return true;
  if (/\.(pem|key|p12|pfx)$/i.test(base)) return true;
  if (/(service[-_]?account|credentials|id_rsa|id_ed25519)/i.test(base)) return true;
  if (/(^|\/)(auth|rls|payments?|mercadopago|stripe|migrations?|secrets?|security)(\/|$)/i.test(norm)) {
    return true;
  }
  return false;
}

function redactSecrets(text) {
  if (typeof text !== "string" || !text) return "";
  return text
    .replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, "[REDACTED_PRIVATE_KEY]")
    .replace(/\b(ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]{16,}\b/g, "[REDACTED_GITHUB_TOKEN]")
    .replace(/\bsk[-_](?:proj[-_]|live[-_]|test[-_])?[A-Za-z0-9_-]{20,}\b/g, "[REDACTED_API_KEY]")
    .replace(/\b(postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^:\s]+:[^@\s]+@/gi, "$1://[REDACTED_CREDENTIALS]@")
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[REDACTED_GOOGLE_KEY]")
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED_AWS_KEY]")
    .replace(/\b(Bearer\s+)[A-Za-z0-9._-]{16,}\b/gi, "$1[REDACTED_TOKEN]");
}

function isRestrictedDraftPrompt(prompt, context) {
  const combined = `${prompt || ""}\n${context || ""}`;
  return (
    /\b(row\s+level\s+security|create\s+policy|pol[íi]ticas?\s+rls|rls\s+polic(y|ies))\b/i.test(combined) ||
    /\b(autenticaci[óo]n|jwt\s+(secret|sign|verify)|oauth\s+flow|supabase\.auth|password\s+hash)\b/i.test(combined) ||
    /\b(mercadopago|stripe\s+webhook|payment\s+gateway|webhook\s+signature|checkout\s+secret)\b/i.test(combined) ||
    /\b(qa\s+test\s+suite|suite\s+de\s+qa|verify-gate|independent\s+audit)\b/i.test(combined)
  );
}

async function validateHttpUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch (_) {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Unsupported URL protocol "${parsed.protocol}". Only http/https allowed.`);
  }
  if (process.env.FREE_WORKER_ALLOW_LOCAL_SCRAPE !== "1") {
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) {
      throw new Error(`SSRF_BLOCKED: Private/local hostname "${parsed.hostname}" is blocked.`);
    }
    if (net.isIP(host)) {
      if (isPrivateOrReservedIp(host)) {
        throw new Error(`SSRF_BLOCKED: Private/reserved IP "${host}" is blocked.`);
      }
    } else {
      try {
        const records = await dns.lookup(host, { all: true });
        for (const rec of records) {
          if (isPrivateOrReservedIp(rec.address)) {
            throw new Error(`SSRF_BLOCKED: Host "${host}" resolved to private IP "${rec.address}".`);
          }
        }
      } catch (err) {
        if (String(err.message).startsWith("SSRF_BLOCKED:")) throw err;
      }
    }
  }
  return parsed.toString();
}

async function toolOffloadScrapeExtract(args) {
  enforceRoleAllowed();
  const url = await validateHttpUrl(args.url);
  const extractionGoal = redactSecrets(String(args.extraction_goal || "Extract key structured information").trim());
  const outputFormat = args.output_format === "markdown" ? "markdown" : "json";
  const maxInputChars = Number(args.max_input_chars || 24000);
  const preferredProvider = String(args.provider || "auto");

  const cacheKey = computeCacheKey(["scrape", url, extractionGoal, outputFormat, maxInputChars, preferredProvider]);
  const cached = readCache(cacheKey);
  if (cached) {
    return { ...cached, cached: true };
  }

  let currentUrl = url;
  let pageRes = null;
  for (let hop = 0; hop <= 5; hop++) {
    pageRes = await fetch(currentUrl, {
      method: "GET",
      redirect: "manual",
      headers: {
        "User-Agent": "IA-Factory-FreeWorker/5.1 (+https://modelcontextprotocol.io)",
        Accept: "text/html,application/json,text/plain;q=0.9,*/*;q=0.8"
      },
      signal: AbortSignal.timeout(25000)
    });
    if (pageRes.status >= 300 && pageRes.status < 400) {
      const loc = pageRes.headers.get("location");
      if (!loc) break;
      if (hop === 5) throw new Error("Too many redirects while fetching URL.");
      const nextUrl = new URL(loc, currentUrl).toString();
      currentUrl = await validateHttpUrl(nextUrl);
      continue;
    }
    break;
  }

  if (!pageRes.ok) {
    throw new Error(`Failed to fetch ${url}: HTTP ${pageRes.status}`);
  }

  const contentType = pageRes.headers.get("content-type") || "";
  const rawBody = await pageRes.text();
  const cleanedText = contentType.includes("application/json")
    ? rawBody.slice(0, maxInputChars)
    : cleanHtmlToText(rawBody, maxInputChars);

  const systemPrompt =
    outputFormat === "json"
      ? "You are a precise web data extraction worker. Return ONLY valid JSON matching the extraction goal. Do not wrap in markdown fences unless needed, and never invent fields not present in the source text."
      : "You are a concise web research extraction worker. Return clean, factual Markdown containing only information present in the source text.";

  const userPrompt = `URL: ${url}\nExtraction Goal: ${extractionGoal}\n\n--- CLEANED SOURCE TEXT ---\n${cleanedText}`;
  const llmOut = await runWithProviderCascade(preferredProvider, systemPrompt, userPrompt, 2048);

  const result = {
    url,
    provider_used: llmOut.provider,
    model_used: llmOut.model,
    raw_chars: rawBody.length,
    cleaned_chars: cleanedText.length,
    cached: false,
    extracted: llmOut.text
  };
  writeCache(cacheKey, result);
  return result;
}

async function toolOffloadSummarizeText(args) {
  enforceRoleAllowed();
  let sourceText = typeof args.text === "string" ? args.text : "";
  if (!sourceText && typeof args.file_path === "string" && args.file_path.trim()) {
    const absPath = path.resolve(args.file_path.trim());
    if (isSensitiveFilePath(absPath)) {
      throw new Error(`POLICY_BLOCKED: Summarizing sensitive file path "${absPath}" via free-worker is prohibited.`);
    }
    if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) {
      throw new Error(`File not found: ${absPath}`);
    }
    sourceText = fs.readFileSync(absPath, "utf8");
  }
  if (!sourceText.trim()) {
    throw new Error("Either non-empty 'text' or valid 'file_path' is required.");
  }

  const maxInputChars = Number(args.max_input_chars || 28000);
  const clipped = redactSecrets(sourceText.slice(0, maxInputChars));
  const focus = String(args.focus || "Summarize key facts, errors, and actionable items concisely.").trim();
  const maxOut = Math.max(200, Math.min(Number(args.max_output_tokens || 1200), 4096));
  const preferredProvider = String(args.provider || "auto");

  const systemPrompt =
    "You summarize logs, documentation, or large payloads concisely for a senior software engineer. Preserve exact error messages, file paths, symbol names, and numbers.";
  const userPrompt = `Focus: ${focus}\n\n--- SOURCE (${clipped.length} of ${sourceText.length} chars) ---\n${clipped}`;

  const llmOut = await runWithProviderCascade(preferredProvider, systemPrompt, userPrompt, maxOut);
  return {
    provider_used: llmOut.provider,
    model_used: llmOut.model,
    source_chars: sourceText.length,
    processed_chars: clipped.length,
    summary: llmOut.text
  };
}

async function toolOffloadDraftTask(args) {
  enforceRoleAllowed();
  const taskType = String(args.task_type || "boilerplate").trim();
  const prompt = redactSecrets(String(args.prompt || "").trim());
  if (!prompt) throw new Error("'prompt' is required.");
  const context = redactSecrets(typeof args.context === "string" ? args.context.slice(0, 16000) : "");
  if (isRestrictedDraftPrompt(prompt, context)) {
    throw new Error("POLICY_BLOCKED: free-worker cannot draft Auth, RLS, Payments, or QA/Security tasks.");
  }
  const preferredProvider = String(args.provider || "auto");

  const systemPrompt = `You are a fast mechanical drafting assistant (task_type=${taskType}). Output clean, copy-ready content with no filler. Note: your output will be reviewed and verified by the main orchestrator.`;
  const userPrompt = context ? `${prompt}\n\n--- CONTEXT ---\n${context}` : prompt;

  const llmOut = await runWithProviderCascade(preferredProvider, systemPrompt, userPrompt, 2048);
  return {
    task_type: taskType,
    provider_used: llmOut.provider,
    model_used: llmOut.model,
    note: "Draft generated by free-tier worker; review and verify with verify-gate.cjs before final commit.",
    draft: llmOut.text
  };
}

async function toolFreeProvidersStatus() {
  const configs = getProviderConfigs();
  const statuses = [];
  for (const cfg of configs) {
    const item = {
      id: cfg.id,
      name: cfg.name,
      model: cfg.model,
      configured: cfg.configured
    };
    if (cfg.isLocalGateway && cfg.configured) {
      const probe = await probeLocalGateway(cfg);
      item.reachable = probe.reachable;
      item.discovered_models_count = probe.models.length;
    }
    statuses.push(item);
  }
  return {
    server: SERVER_NAME,
    version: SERVER_VERSION,
    providers: statuses
  };
}

const TOOLS = [
  {
    name: "offload_scrape_extract",
    description:
      "Fetch a web page, strip HTML/scripts locally (0 tokens), and offload structured JSON/Markdown extraction to a free LLM provider (FCC 61-provider gateway, Groq, Cerebras, Gemini, OpenRouter, Mistral, or Ollama) with local caching.",
    inputSchema: {
      type: "object",
      required: ["url", "extraction_goal"],
      properties: {
        url: { type: "string", description: "HTTP/HTTPS URL to fetch and extract from." },
        extraction_goal: { type: "string", description: "Exact fields or information to extract." },
        output_format: { type: "string", enum: ["json", "markdown"], default: "json" },
        max_input_chars: { type: "integer", default: 24000 },
        provider: {
          type: "string",
          enum: ["auto", "fcc", "groq", "cerebras", "gemini", "openrouter", "mistral", "ollama"],
          default: "auto"
        }
      }
    }
  },
  {
    name: "offload_summarize_text",
    description:
      "Offload summarization of large logs, docs, or files to a free LLM tier so raw verbose text never floods the primary model context.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "Raw text to summarize." },
        file_path: { type: "string", description: "Optional local file path to read and summarize." },
        focus: { type: "string", description: "What to focus on in the summary." },
        max_input_chars: { type: "integer", default: 28000 },
        max_output_tokens: { type: "integer", default: 1200 },
        provider: {
          type: "string",
          enum: ["auto", "fcc", "groq", "cerebras", "gemini", "openrouter", "mistral", "ollama"],
          default: "auto"
        }
      }
    }
  },
  {
    name: "offload_draft_task",
    description:
      "Offload mechanical, low-reasoning drafting tasks (boilerplate, i18n translations, SQL seeds, docstrings, research) to free LLM tiers. Never use for Auth, RLS, Payments, QA tests, or Security audits.",
    inputSchema: {
      type: "object",
      required: ["task_type", "prompt"],
      properties: {
        task_type: {
          type: "string",
          enum: ["boilerplate", "i18n", "docs", "research", "sql_seed"]
        },
        prompt: { type: "string" },
        context: { type: "string" },
        provider: {
          type: "string",
          enum: ["auto", "fcc", "groq", "cerebras", "gemini", "openrouter", "mistral", "ollama"],
          default: "auto"
        }
      }
    }
  },
  {
    name: "free_providers_status",
    description:
      "Check which free-tier providers and local gateways (Alishahryar1/free-claude-code at 127.0.0.1:8082, Groq, Cerebras, Gemini, OpenRouter, Mistral, Ollama) are configured and reachable without exposing secrets.",
    inputSchema: {
      type: "object",
      properties: {}
    }
  }
];

async function handleJsonRpcMessage(msg) {
  if (!msg || typeof msg !== "object" || !msg.method) {
    return null;
  }

  const hasId = Object.prototype.hasOwnProperty.call(msg, "id") && msg.id !== undefined;
  const id = msg.id;

  if (msg.method === "notifications/initialized" || !hasId) {
    return null;
  }

  if (msg.method === "initialize") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: SERVER_NAME, version: SERVER_VERSION }
      }
    };
  }

  if (msg.method === "ping") {
    return { jsonrpc: "2.0", id, result: {} };
  }

  if (msg.method === "tools/list") {
    return { jsonrpc: "2.0", id, result: { tools: TOOLS } };
  }

  if (msg.method === "tools/call") {
    const toolName = msg.params?.name;
    const args = msg.params?.arguments || {};
    try {
      let data;
      if (toolName === "offload_scrape_extract") {
        data = await toolOffloadScrapeExtract(args);
      } else if (toolName === "offload_summarize_text") {
        data = await toolOffloadSummarizeText(args);
      } else if (toolName === "offload_draft_task") {
        data = await toolOffloadDraftTask(args);
      } else if (toolName === "free_providers_status") {
        data = await toolFreeProvidersStatus();
      } else {
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: `Unknown tool: ${toolName}` }
        };
      }
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
          isError: false
        }
      };
    } catch (err) {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: `Error in ${toolName}: ${err.message}` }],
          isError: true
        }
      };
    }
  }

  return {
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${msg.method}` }
  };
}

function startStdioServer() {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch (_) {
      process.stdout.write(
        JSON.stringify({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: "Parse error" }
        }) + "\n"
      );
      return;
    }
    const response = await handleJsonRpcMessage(msg);
    if (response) {
      process.stdout.write(JSON.stringify(response) + "\n");
    }
  });
  rl.on("close", () => {
    cleanupFccChild();
  });
}

process.on("SIGINT", () => {
  cleanupFccChild();
  process.exit(0);
});
process.on("SIGTERM", () => {
  cleanupFccChild();
  process.exit(0);
});

if (require.main === module) {
  startStdioServer();
}

module.exports = {
  cleanHtmlToText,
  getProviderConfigs,
  handleJsonRpcMessage,
  toolOffloadScrapeExtract,
  toolOffloadSummarizeText,
  toolOffloadDraftTask,
  toolFreeProvidersStatus,
  isSensitiveFilePath,
  redactSecrets,
  isRestrictedDraftPrompt,
  isPrivateOrReservedIp,
  validateHttpUrl,
  ensureFccStarted
};
