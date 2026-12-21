#!/usr/bin/env node
/**
 * scan-project-arch.cjs - Deep Deterministic Architecture Scanner (IA Factory v5.3.0)
 *
 * Inspects an entire project deterministically (zero LLM tokens) to extract:
 *  - Runtime architecture (AWS Lambda, Cloudflare Workers, Vercel Serverless, Vite SPA,
 *    Next.js, Express/Fastify/Nest/Hono, React Native/Expo, Python FastAPI/Django/Flask, Firmware)
 *  - Derived hard runtime constraints (e.g. no persistent sockets in serverless, no Node fs in SPA)
 *  - Layout directories under src/ / app/ / lib/ / routes/
 *  - Exported functions, components, stores, contexts, hooks, services, API handlers & side-effects
 *  - Routes (React Router, Express/Fastify/Hono, file-based Next/Astro/Remix)
 *  - Existing demo assets & whether /demo is actually mounted in the router
 *  - Deterministic role-qualified naming keys congruent with [DUPLICATE-FEATURE-RISK]
 *
 * Writes:
 *  - docs/ARCHITECTURE_INDEX.json
 *  - Updates docs/ARCHITECTURE.md, docs/FEATURE_MAP.md, docs/COMPONENTS.md
 *    (validates existing human text against actual disk/runtime facts and replaces stale content!)
 */
const fs = require("fs");
const path = require("path");

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "dist-demo",
  "build",
  ".next",
  ".nuxt",
  ".astro",
  ".venv",
  "venv",
  "__pycache__",
  "coverage",
  ".turbo",
  ".cache",
  ".demo-local",
  "local-demo",
  "target",
  ".cxx",
  ".agents",
  ".gradle",
  "android/build",
  "ios/Pods",
  "Pods"
]);

const CODE_EXT_RE = /\.(ts|tsx|js|jsx|mjs|cjs|vue|svelte|py|go|rs|cpp|cc|c|h|hpp)$/i;
const TEST_FILE_RE = /(\.test\.|\.spec\.|__tests__|\/tests?\/)/i;

/**
 * Splits a filename into base stem + deterministic role suffix.
 * Congruent between naming guidance and duplicate-detection:
 *   "Button-buy.tsx"         -> { stem: "button", role: "buy", canonicalKey: "button-buy", hasRoleSuffix: true }
 *   "Button-add-to-cart.tsx" -> { stem: "button", role: "add-to-cart", canonicalKey: "button-add-to-cart", hasRoleSuffix: true }
 *   "Button.tsx"             -> { stem: "button", role: "", canonicalKey: "button", hasRoleSuffix: false }
 *   "useGymDataStore.ts"     -> { stem: "usegymdatastore", role: "", canonicalKey: "usegymdatastore", hasRoleSuffix: false }
 */
function parseRoleQualifiedName(filePathOrName) {
  const base = path.basename(String(filePathOrName || ""));
  const extMatch = base.match(/(\.(?:demo|test|spec|service|store|controller|handler|route|routes)?\.[a-z0-9]+|\.[a-z0-9]+)$/i);
  const ext = extMatch ? extMatch[1] : "";
  const rawName = ext ? base.slice(0, -ext.length) : base;

  const hyphenIdx = rawName.indexOf("-");
  if (hyphenIdx > 0 && hyphenIdx < rawName.length - 1) {
    const stem = rawName.slice(0, hyphenIdx).toLowerCase().replace(/[^a-z0-9]+/g, "");
    const role = rawName.slice(hyphenIdx + 1).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
    if (stem && role) {
      return { rawName, ext, stem, role, canonicalKey: `${stem}-${role}`, hasRoleSuffix: true };
    }
  }
  const cleanStem = rawName.toLowerCase().replace(/[^a-z0-9]+/g, "");
  return { rawName, ext, stem: cleanStem, role: "", canonicalKey: cleanStem, hasRoleSuffix: false };
}

/**
 * Deterministically derives a role slug from architectural scope, exports, and body logic.
 * Used both to tag modules in ARCHITECTURE_INDEX.json and to suggest congruent filenames
 * (`<Stem>-<role><ext>`) whenever [DUPLICATE-FEATURE-RISK] or existingDuplicates triggers.
 */
function deriveDeterministicRoleSlug(normPath, exportsList = [], sideEffects = [], content = "") {
  const parsed = parseRoleQualifiedName(normPath);
  if (parsed.hasRoleSuffix) return parsed.role;

  const norm = String(normPath || "").replace(/\\/g, "/").toLowerCase();
  const segments = path.posix.dirname(norm).split("/").filter(Boolean);

  // 1. Prefer explicit architectural scope segments for role-parallel modules
  //    e.g. routes/admin/machines/* -> "admin", src/pages/dashboard/Machines.tsx -> "dashboard",
  //         routes/api/v1/mercadopago.js -> "api-v1", components/shared/RepexLogo.jsx -> "shared"
  if (segments.includes("admin")) return "admin";
  if (segments.includes("manager")) return "manager";
  if (segments.includes("dashboard")) return "dashboard";
  if (segments.includes("api") && segments.includes("v1")) return "api-v1";
  if (segments.includes("shared")) return "shared";
  if (segments.includes("common")) return "common";
  if (segments.includes("utils") || segments.includes("util")) return "utils";
  if (segments.includes("data")) return "data";

  // 2. Otherwise inspect exports & primary logic verbs (avoid noisy generic hooks like useAuth)
  const corpus = [
    exportsList.join(" "),
    String(content || "").slice(0, 3000)
  ].join(" ").toLowerCase();

  const roleRules = [
    ["cart", /\b(addtocart|shoppingcart|carrito)\b/],
    ["buy", /\b(buy|purchase|comprar|paynow)\b/],
    ["checkout", /\b(checkout|preference\.create|preapproval\.create)\b/],
    ["webhook", /\b(webhook|x-signature|event\.type)\b/],
    ["oauth", /\b(oauth|redirect_uri|authorization_code)\b/],
    ["demo", /\b(demomode|demoapp|demofixture|isdemo)\b/],
    ["modal", /\b(modal|dialog|drawer)\b/],
    ["form", /\b(onsubmit|handlesubmit|formdata|react-hook-form)\b/],
    ["list", /\b(datatable|listview|pagination|renderitem)\b/],
    ["detail", /\b(getbyid|detailview|details)\b/],
    ["export", /\b(exportcsv|exportxlsx|xlsx|jspdf)\b/],
    ["sync", /\b(syncbatch|indexeddbstorage|indexeddb)\b/],
    ["auth", /\b(signinwithpassword|signout|signup|loginpage)\b/],
    ["store", /\b(zustand|createcontext|redux|pinia)\b/]
  ];

  for (const [slug, re] of roleRules) {
    if (re.test(corpus)) return slug;
  }
  if (exportsList.length > 0) {
    const first = String(exportsList[0]).replace(/[^a-zA-Z0-9]+/g, "").toLowerCase();
    if (first && first !== parsed.stem && first.length <= 20) {
      return first;
    }
  }
  if (sideEffects.length > 0) {
    return String(sideEffects[0]).toLowerCase().replace(/[^a-z0-9]+/g, "-");
  }
  const dirPart = segments.pop() || "module";
  return dirPart.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "module";
}

function suggestRoleQualifiedFilename(normPath, exportsList = [], sideEffects = [], content = "") {
  const parsed = parseRoleQualifiedName(normPath);
  const role = deriveDeterministicRoleSlug(normPath, exportsList, sideEffects, content);
  const dir = path.posix.dirname(normPath.replace(/\\/g, "/"));
  const candidate = `${parsed.rawName}-${role}${parsed.ext || ".ts"}`;
  return dir && dir !== "." ? `${dir}/${candidate}` : candidate;
}

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
  } catch (_) {
    return null;
  }
}

function readTextSafe(filePath, maxBytes = 256 * 1024) {
  try {
    const st = fs.statSync(filePath);
    if (!st.isFile()) return "";
    const len = Math.min(st.size, maxBytes);
    const fd = fs.openSync(filePath, "r");
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, 0);
    fs.closeSync(fd);
    return buf.toString("utf8");
  } catch (_) {
    return "";
  }
}

function walkFiles(projectDir, maxFiles = 2500) {
  const results = [];
  function walk(curr) {
    if (results.length >= maxFiles) return;
    let entries;
    try {
      entries = fs.readdirSync(curr, { withFileTypes: true });
    } catch (_) {
      return;
    }
    for (const ent of entries) {
      if (results.length >= maxFiles) return;
      if (ent.isDirectory()) {
        const relDir = path.relative(projectDir, path.join(curr, ent.name)).replace(/\\/g, "/");
        if (SKIP_DIRS.has(ent.name) || SKIP_DIRS.has(relDir)) continue;
        walk(path.join(curr, ent.name));
      } else if (ent.isFile()) {
        const rel = path.relative(projectDir, path.join(curr, ent.name)).replace(/\\/g, "/");
        results.push(rel);
      }
    }
  }
  walk(projectDir);
  return results;
}

function isDemoAssetPath(normPath) {
  const norm = String(normPath || "").replace(/\\/g, "/");
  return (
    /(?:^|\/)demo\//i.test(norm) ||
    /(?:^|\/)demo\.(?:html|tsx?|jsx?)$/i.test(norm) ||
    /\.demo\.(?:ts|tsx|js|jsx)$/i.test(norm) ||
    /(?:^|\/)(?:src\/)?(?:routes|pages|app)\/demo(?:\/|\.(?:ts|tsx|js|jsx)$)/i.test(norm) ||
    /(?:^|\/)src\/components\/DemoToggleLink\.(?:ts|tsx|js|jsx)$/i.test(norm)
  );
}

/**
 * Detects runtime architectures and produces deterministic hard constraints
 * enforced by verify-gate.cjs (e.g., AWS Lambda => no persistent sockets).
 */
function detectRuntimeAndConstraints(projectDir, pkg, fileList) {
  const runtimes = new Set();
  const runtimeConstraints = [];
  const deps = pkg ? { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies } : {};
  const fileSet = new Set(fileList.map((f) => f.toLowerCase()));

  const hasFile = (name) => fileSet.has(name.toLowerCase());
  const readIf = (rel) => {
    const abs = path.join(projectDir, rel);
    return fs.existsSync(abs) ? readTextSafe(abs, 65536) : "";
  };

  // AWS Lambda / Serverless
  const slsYml = readIf("serverless.yml") + "\n" + readIf("serverless.yaml");
  const samYml = readIf("template.yaml") + "\n" + readIf("template.yml");
  const hasAwsLambdaDep = Boolean(deps["@aws-sdk/client-lambda"] || deps["aws-lambda"] || deps["@types/aws-lambda"] || deps["@vendia/serverless-express"] || deps["serverless-http"]);
  const hasPyLambda = fileList.some((f) => /\.py$/i.test(f) && /\bdef\s+lambda_handler\s*\(/.test(readIf(f)));
  const hasJsLambda = fileList.some((f) => {
    if (!/\.(?:ts|js|mjs|cjs)$/i.test(f) || TEST_FILE_RE.test(f)) return false;
    const src = readIf(f);
    return (
      /\b(?:APIGatewayProxyEvent|APIGatewayProxyHandler|APIGatewayProxyResult)\b/.test(src) ||
      (/\bexports\.handler\b/.test(src) && /\b(?:event|statusCode|body|context|callback)\b/.test(src))
    );
  });
  if (slsYml.trim() || /AWS::Serverless::Function|AWS::Lambda::Function/i.test(samYml) || hasAwsLambdaDep || hasPyLambda || hasJsLambda) {
    runtimes.add("aws-lambda");
  }

  // Cloudflare Workers
  if (hasFile("wrangler.toml") || hasFile("wrangler.json") || hasFile("wrangler.jsonc") || deps["@cloudflare/workers-types"] || deps["wrangler"]) {
    runtimes.add("cloudflare-workers");
  }

  // Vercel Serverless (require api/ handlers or functions/config in vercel.json — ignore pure SPA rewrite vercel.json)
  const hasVercelApi = fileList.some((f) => /^api\/[^/]+\.(?:ts|js|mjs)$/i.test(f));
  const vercelCfg = hasFile("vercel.json") ? readJsonSafe(path.join(projectDir, "vercel.json")) : null;
  if (hasVercelApi || (vercelCfg && (vercelCfg.functions || (Array.isArray(vercelCfg.builds) && vercelCfg.builds.some((b) => /node|python/i.test(String(b.use || ""))))))) {
    runtimes.add("vercel-serverless");
  }

  // Frontend & SSR
  const hasNext = Boolean(deps["next"] || fileList.some((f) => /^next\.config\.(?:js|mjs|ts|cjs)$/i.test(f)));
  const hasVite = Boolean(deps["vite"] || fileList.some((f) => /^vite\.config\.(?:js|mjs|ts|cjs)$/i.test(f)));
  const hasRN = Boolean(deps["react-native"] || deps["expo"]);
  if (hasNext) runtimes.add("nextjs");
  if (hasVite && (deps["react"] || deps["vue"] || deps["svelte"] || hasFile("index.html")) && !hasNext && !hasRN) {
    runtimes.add("spa-vite");
  }
  if (hasRN) runtimes.add("react-native-expo");

  // Node Long-lived servers
  if (deps["express"]) runtimes.add("express-server");
  if (deps["fastify"]) runtimes.add("fastify-server");
  if (deps["@nestjs/core"]) runtimes.add("nestjs-server");
  if (deps["hono"] && !runtimes.has("cloudflare-workers")) runtimes.add("hono-server");

  // Python frameworks
  const pyMeta = readIf("pyproject.toml") + "\n" + readIf("requirements.txt");
  if (/\bfastapi\b/i.test(pyMeta)) runtimes.add("python-fastapi");
  if (/\bdjango\b/i.test(pyMeta)) runtimes.add("python-django");
  if (/\bflask\b/i.test(pyMeta)) runtimes.add("python-flask");
  if (/\bmangum\b/i.test(pyMeta)) runtimes.add("aws-lambda");

  // Firmware
  if (hasFile("platformio.ini")) runtimes.add("firmware-platformio");
  if (hasFile("sdkconfig") || /idf\.cmake|idf_component_register|project\.cmake/i.test(readIf("CMakeLists.txt"))) runtimes.add("firmware-esp-idf");

  // Supabase / Postgres
  if (deps["@supabase/supabase-js"] || deps["@supabase/ssr"] || hasFile("supabase/config.toml")) {
    runtimes.add("supabase");
  }
  if (deps["pg"] || deps["postgres"] || deps["prisma"] || deps["drizzle-orm"] || fileList.some((f) => /\.sql$/i.test(f))) {
    runtimes.add("postgres");
  }

  // Derive hard runtime constraints
  const serverlessRuntimes = ["aws-lambda", "cloudflare-workers", "vercel-serverless"].filter((r) => runtimes.has(r));
  if (serverlessRuntimes.length > 0 && !runtimes.has("express-server") && !runtimes.has("fastify-server") && !runtimes.has("nestjs-server")) {
    runtimeConstraints.push({
      id: "NO-PERSISTENT-SOCKETS",
      runtime: serverlessRuntimes.join(","),
      filePattern: "\\.(?:ts|tsx|js|jsx|mjs|cjs|py)$",
      forbidPattern: "\\b(?:net\\.createServer|WebSocketServer|new\\s+Server\\s*\\(\\s*httpServer|socket\\.io|websockets\\.serve|asyncio\\.start_server)\\b",
      description: `Arquitectura serverless (${serverlessRuntimes.join(", ")}) no soporta sockets persistentes ni servidores WebSocket de larga duración. Use API Gateway WebSocket / Durable Objects / SSE / colas.`
    });
  }
  if (runtimes.has("cloudflare-workers")) {
    runtimeConstraints.push({
      id: "NO-NODE-FS-IN-WORKERS",
      runtime: "cloudflare-workers",
      filePattern: "^(?:src|worker|workers)/.*\\.(?:ts|js|mjs)$",
      forbidPattern: "(?:from\\s+[\"'](?:node:)?(?:fs|child_process)[\"']|require\\s*\\([\"'](?:node:)?(?:fs|child_process)[\"']\\))",
      description: "Cloudflare Workers no soporta módulos Node `fs` ni `child_process` en runtime. Use R2/KV/D1."
    });
  }
  if (runtimes.has("spa-vite")) {
    runtimeConstraints.push({
      id: "CLIENT-ONLY-NO-NODE-BUILTIN",
      runtime: "spa-vite",
      filePattern: "^src/.*\\.(?:ts|tsx|js|jsx|mjs)$",
      forbidPattern: "(?:from\\s+[\"'](?:node:)?(?:fs|child_process|net|tls)[\"']|require\\s*\\([\"'](?:node:)?(?:fs|child_process|net|tls)[\"']\\))",
      description: "SPA Vite (navegador) no puede importar módulos Node de servidor (`fs`, `child_process`, `net`, `tls`) dentro de `src/`."
    });
  }

  return {
    runtimes: Array.from(runtimes).sort(),
    runtimeConstraints
  };
}

function extractExports(content, normPath) {
  const exportsList = new Set();
  if (/\.py$/i.test(normPath)) {
    for (const m of content.matchAll(/^(?:async\s+)?def\s+([a-zA-Z0-9_]+)\s*\(/gm)) {
      if (!m[1].startsWith("_")) exportsList.add(m[1]);
    }
    for (const m of content.matchAll(/^class\s+([a-zA-Z0-9_]+)/gm)) {
      if (!m[1].startsWith("_")) exportsList.add(m[1]);
    }
    return Array.from(exportsList).slice(0, 12);
  }
  for (const m of content.matchAll(/\bexport\s+(?:default\s+)?(?:async\s+)?(?:function|class|const|let|type|interface)\s+([a-zA-Z0-9_]+)/g)) {
    exportsList.add(m[1]);
  }
  for (const m of content.matchAll(/\b(?:module\.exports\.|exports\.)([a-zA-Z0-9_]+)\s*=/g)) {
    exportsList.add(m[1]);
  }
  return Array.from(exportsList).slice(0, 12);
}

function extractRoutes(content, normPath) {
  const routes = [];
  // React Router: <Route path="..." element={<Comp />} />
  for (const m of content.matchAll(/<Route\s+[^>]*path\s*=\s*["']([^"']+)["'][^>]*>/g)) {
    routes.push({ kind: "react-router", path: m[1], file: normPath });
  }
  // Express / Fastify / Hono: app.get('/api/...', ...)
  for (const m of content.matchAll(/\b(?:app|router|server|fastify)\.(get|post|put|patch|delete|all)\s*\(\s*["']([^"']+)["']/gi)) {
    routes.push({ kind: `http-${m[1].toLowerCase()}`, path: m[2], file: normPath });
  }
  // File-based routes (Next.js app/pages or src/routes/)
  if (/^src\/routes\/.+\.(?:tsx|jsx|ts|js)$/i.test(normPath) || /^(?:src\/)?app\/.*\/page\.(?:tsx|jsx|ts|js)$/i.test(normPath)) {
    const clean = normPath
      .replace(/^(?:src\/)?(?:routes|app)\//i, "/")
      .replace(/\/page\.(?:tsx|jsx|ts|js)$/i, "")
      .replace(/\.(?:tsx|jsx|ts|js)$/i, "")
      .replace(/\/index$/i, "") || "/";
    routes.push({ kind: "file-route", path: clean.startsWith("/") ? clean : `/${clean}`, file: normPath });
  }
  return routes;
}

function extractSideEffects(content) {
  const effects = [];
  if (/\bfetch\s*\(/.test(content)) effects.push("fetch");
  if (/\baxios\b/.test(content)) effects.push("axios");
  if (/\bsupabase\.(?:from|rpc|auth)\b/.test(content)) effects.push("supabase");
  if (/\bindexedDB\b|indexedDbStorage/.test(content)) effects.push("indexedDB");
  if (/\blocalStorage\b/.test(content)) effects.push("localStorage");
  if (/\bsessionStorage\b/.test(content)) effects.push("sessionStorage");
  if (/\b(?:WebSocket|WebSocketServer|socket\.io|io\()\b/.test(content)) effects.push("websocket");
  if (/\b(?:pool|client|db)\.query\s*\(/.test(content)) effects.push("sql");
  if (/\buseAuth\s*\(/.test(content)) effects.push("auth");
  if (/\b(?:lambda_handler|exports\.handler|APIGatewayProxyEvent)\b/.test(content)) effects.push("lambda-handler");
  if (/\bfrom\s+["'](?:node:)?fs["']|require\s*\(["'](?:node:)?fs["']\)/.test(content)) effects.push("fs");
  return effects;
}

function classifyModuleKind(normPath, content) {
  if (isDemoAssetPath(normPath)) return "demo";
  if (/^src\/pages\//i.test(normPath) || /^pages\//i.test(normPath)) return "page";
  if (/^src\/routes\//i.test(normPath)) return "route";
  if (/^src\/stores?\//i.test(normPath) || /\bcreate\s*\(/.test(content) && /\bzustand\b/.test(content)) return "store";
  if (/^src\/contexts?\//i.test(normPath) || /\bcreateContext\s*\(/.test(content)) return "context";
  if (/^src\/hooks?\//i.test(normPath) || /(?:^|\/)use[A-Z][a-zA-Z0-9]*\.(?:ts|tsx|js|jsx)$/.test(normPath)) return "hook";
  if (/^src\/services?\//i.test(normPath)) return "service";
  if (/^(?:src\/)?components?\//i.test(normPath)) return "component";
  if (/^src\/layouts?\//i.test(normPath)) return "layout";
  if (/^src\/lib\//i.test(normPath) || /^src\/utils?\//i.test(normPath) || /^lib\//i.test(normPath)) return "lib";
  if (/^api\//i.test(normPath) || /^routes\//i.test(normPath) || /\b(?:lambda_handler|exports\.handler)\b/.test(content)) return "api-handler";
  if (/^src\/features\//i.test(normPath)) return "feature";
  return "other";
}

function summarizeModule(kind, exportsList, routes, sideEffects) {
  const parts = [];
  parts.push(kind);
  if (exportsList.length > 0) parts.push(`exports: ${exportsList.slice(0, 4).join(", ")}`);
  if (routes.length > 0) parts.push(`routes: ${routes.slice(0, 3).map((r) => r.path).join(", ")}`);
  if (sideEffects.length > 0) parts.push(`effects: ${sideEffects.join(", ")}`);
  return parts.join(" | ");
}

/**
 * Validates existing documentation text against real disk paths, detected runtimes,
 * and placeholder stubs. Returns { valid: boolean, reasons: string[] }.
 */
function validateExistingDoc(projectDir, docRelPath, content, index) {
  const reasons = [];
  if (!content || !content.trim()) {
    return { valid: false, reasons: ["empty-file"] };
  }

  // Strip code fences and auto-generated blocks when validating human text
  const withoutAuto = content
    .replace(/<!--\s*arch-scan:start\s*-->[\s\S]*?<!--\s*arch-scan:end\s*-->/g, "")
    .replace(/```[\s\S]*?```/g, "");
  const cleanText = withoutAuto.trim();

  // Detect default init-project-memory stub in FEATURE_MAP.md when real routes/pages exist
  if (/FEATURE_MAP\.md$/i.test(docRelPath)) {
    if (cleanText.includes("src/features/home/") && !fs.existsSync(path.join(projectDir, "src/features/home"))) {
      reasons.push("stale-stub-path:src/features/home/");
    }
    if (index.demoAssets.length > 0 && !/\bdemo\b/i.test(content)) {
      reasons.push("missing-existing-demo-inventory");
    }
  }

  // Check explicit relative code paths mentioned in backticks (`src/...`, `demo/...`, `app/...`, `routes/...`)
  const pathRefs = new Set();
  for (const m of withoutAuto.matchAll(/`((?:src|demo|app|routes|services|lib|api)\/[a-zA-Z0-9._\-\/]+\.[a-zA-Z0-9]+)`/g)) {
    pathRefs.add(m[1]);
  }
  const missingPaths = [];
  for (const ref of pathRefs) {
    if (ref.includes("*") || ref.includes("<") || ref.includes(":")) continue;
    if (!fs.existsSync(path.join(projectDir, ref))) {
      missingPaths.push(ref);
    }
  }
  if (missingPaths.length > 0) {
    reasons.push(`missing-paths:${missingPaths.slice(0, 5).join(",")}`);
  }

  // Check obvious runtime contradiction in ARCHITECTURE.md
  if (/ARCHITECTURE\.md$/i.test(docRelPath)) {
    const lower = withoutAuto.toLowerCase();
    const isServerless = index.runtimes.some((r) => ["aws-lambda", "cloudflare-workers", "vercel-serverless"].includes(r));
    if (isServerless && /\bexpress\s+server\b|\blong-lived\s+websocket\s+server\b/i.test(lower) && !index.runtimes.includes("express-server")) {
      reasons.push("runtime-contradiction:serverless-vs-express-or-websocket-server");
    }
    if (index.runtimes.includes("spa-vite") && !index.runtimes.includes("nextjs") && /\bnext\.js\s+app\s+router\b/i.test(lower)) {
      reasons.push("runtime-contradiction:spa-vite-vs-nextjs");
    }
  }

  // Check placeholder COMPONENTS.md when real components exist
  if (/COMPONENTS\.md$/i.test(docRelPath) && index.components.length >= 3) {
    const hasOnlyHeader = cleanText.split(/\r?\n/).filter((l) => l.trim()).length <= 3;
    if (hasOnlyHeader) reasons.push("empty-component-catalog-stub");
  }

  return { valid: reasons.length === 0, reasons };
}

function renderArchMarkdown(index) {
  const lines = [
    `# Arquitectura del Proyecto: ${index.projectName}`,
    ``,
    `<!-- arch-scan:start -->`,
    `> Generado determinísticamente por \`scan-project-arch.cjs\` (${index.generatedAt}). No inventar módulos paralelos sin revisar este índice.`,
    ``,
    `## 1. Runtime y Restricciones Duras`,
    `- **Runtimes detectados:** ${index.runtimes.length > 0 ? index.runtimes.map((r) => `\`${r}\``).join(", ") : "genérico"}`,
    `- **Layout principal:** ${index.layout.length > 0 ? index.layout.map((d) => `\`${d}/\``).join(", ") : "(raíz)"}`,
    `- **Demo en repo:** ${index.demoAssets.length > 0 ? `Sí (${index.demoAssets.length} archivo(s)) | montado en router: \`${index.demoMountedInRouter}\`` : "No detectada"}`
  ];
  if (index.runtimeConstraints.length > 0) {
    lines.push(``, `### Restricciones de Runtime (enforced por \`verify-gate.cjs\`)`);
    for (const c of index.runtimeConstraints) {
      lines.push(`- **\`${c.id}\`** (\`${c.runtime}\`): ${c.description}`);
    }
  }
  if (index.storesAndContexts.length > 0) {
    lines.push(``, `## 2. Estado Global (Stores / Contexts)`);
    for (const s of index.storesAndContexts.slice(0, 25)) {
      lines.push(`- \`${s.path}\` — ${s.summary}`);
    }
  }
  if (index.servicesAndLibs.length > 0) {
    lines.push(``, `## 3. Servicios / API Handlers / Libs`);
    for (const s of index.servicesAndLibs.slice(0, 35)) {
      lines.push(`- \`${s.path}\` — ${s.summary}`);
    }
  }
  if (index.demoAssets.length > 0) {
    lines.push(``, `## 4. Activos Demo Existentes (REUTILIZAR, no duplicar)`);
    for (const d of index.demoAssets) {
      lines.push(`- \`${d}\``);
    }
  }
  if (Array.isArray(index.existingDuplicates) && index.existingDuplicates.length > 0) {
    lines.push(``, `## 5. Colisiones / Duplicados Detectados y Plan Determinista \`<Stem>-<rol>.ext\``);
    for (const grp of index.existingDuplicates.slice(0, 30)) {
      const items = grp.files.map((f) => `\`${f.path}\` → \`${f.suggestedPath}\` (rol: \`${f.roleSlug}\`)`).join("; ");
      lines.push(`- **[${grp.kind}]** \`${grp.stem}\`: ${items}`);
    }
  }
  lines.push(`<!-- arch-scan:end -->`, ``);
  return lines.join("\n");
}

function renderFeatureMapMarkdown(index) {
  const lines = [
    `# Mapa de Funcionalidades (Web / QA)`,
    ``,
    `<!-- arch-scan:start -->`,
    `| Feature / Pantalla | Ruta | Archivo Principal | Efectos / Rol |`,
    `| :--- | :--- | :--- | :--- |`
  ];
  const seen = new Set();
  for (const r of index.routes.slice(0, 60)) {
    const key = `${r.path}|${r.file}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const mod = index.modules[r.file];
    const info = mod ? `${mod.roleSlug}${mod.sideEffects.length ? " (" + mod.sideEffects.join(", ") + ")" : ""}` : r.kind;
    lines.push(`| ${r.kind} | \`${r.path}\` | \`${r.file}\` | ${info} |`);
  }
  if (index.demoAssets.length > 0) {
    lines.push(`| Demo Aislada | \`/demo\` (montado: \`${index.demoMountedInRouter}\`) | \`${index.demoAssets[0]}\` | Reutilizar demo existente (${index.demoAssets.length} archivo(s)) |`);
  }
  if (seen.size === 0 && index.demoAssets.length === 0) {
    lines.push(`| (sin rutas detectadas) | \`/\` | — | Ejecutar \`scan-project-arch.cjs\` tras agregar pantallas/endpoints |`);
  }
  lines.push(`<!-- arch-scan:end -->`, ``);
  return lines.join("\n");
}

function renderComponentsMarkdown(index) {
  const lines = [
    `# Catálogo de Componentes (${index.projectName})`,
    ``,
    `Consultar aquí y en \`~/.gemini/components/COMPONENTS.md\` antes de crear componentes nuevos. Usar nombres deterministas \`<Stem>-<rol>.ext\` cuando dos componentes compartan base pero distinta función.`,
    ``,
    `<!-- arch-scan:start -->`,
    `| Componente | Archivo | Exports | Rol |`,
    `| :--- | :--- | :--- | :--- |`
  ];
  for (const c of index.components.slice(0, 80)) {
    lines.push(`| \`${c.canonicalKey}\` | \`${c.path}\` | ${c.exports.slice(0, 3).map((e) => `\`${e}\``).join(", ") || "—"} | ${c.roleSlug} |`);
  }
  if (index.components.length === 0) {
    lines.push(`| — | — | — | Sin componentes detectados aún |`);
  }
  lines.push(`<!-- arch-scan:end -->`, ``);
  return lines.join("\n");
}

function writeOrMergeDoc(projectDir, relPath, renderedContent, index, opts = {}) {
  const absPath = path.join(projectDir, relPath);
  const exists = fs.existsSync(absPath);
  const existing = exists ? readTextSafe(absPath, 256 * 1024) : "";
  const validation = exists ? validateExistingDoc(projectDir, relPath, existing, index) : { valid: false, reasons: ["missing"] };

  let finalContent = renderedContent;
  let action = "created";

  if (exists) {
    if (!validation.valid) {
      // Replace stale / invalid / stub documentation instead of blindly preserving bad prose
      finalContent = renderedContent;
      action = "replaced";
    } else if (/<!--\s*arch-scan:start\s*-->[\s\S]*?<!--\s*arch-scan:end\s*-->/.test(existing)) {
      const scanBlockMatch = renderedContent.match(/<!--\s*arch-scan:start\s*-->[\s\S]*?<!--\s*arch-scan:end\s*-->/);
      if (scanBlockMatch) {
        finalContent = existing.replace(/<!--\s*arch-scan:start\s*-->[\s\S]*?<!--\s*arch-scan:end\s*-->/, () => scanBlockMatch[0]);
        action = finalContent === existing ? "unchanged" : "updated-block";
      }
    } else {
      // Human doc validated as accurate: append deterministic scan block
      const scanBlockMatch = renderedContent.match(/<!--\s*arch-scan:start\s*-->[\s\S]*?<!--\s*arch-scan:end\s*-->/);
      finalContent = existing.trimEnd() + "\n\n" + (scanBlockMatch ? scanBlockMatch[0] : renderedContent) + "\n";
      action = "appended-verified-block";
    }
  }

  index.docValidation[relPath] = { action, validBefore: validation.valid, reasons: validation.reasons };

  if (!opts.dryRun && action !== "unchanged") {
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, finalContent, "utf8");
  }
  return index.docValidation[relPath];
}

function scanProjectArchitecture(projectDir, opts = {}) {
  const absDir = path.resolve(projectDir);
  const pkg = readJsonSafe(path.join(absDir, "package.json"));
  const projectName = (pkg && pkg.name) ? pkg.name : path.basename(absDir);
  const fileList = walkFiles(absDir);

  const { runtimes, runtimeConstraints } = detectRuntimeAndConstraints(absDir, pkg, fileList);

  // Detect top-level layout directories under src/ (or root if no src/)
  const layoutSet = new Set();
  const hasSrc = fileList.some((f) => f.startsWith("src/"));
  for (const f of fileList) {
    if (hasSrc && f.startsWith("src/")) {
      const parts = f.split("/");
      if (parts.length >= 3) layoutSet.add(parts[1]);
    } else if (!hasSrc) {
      const parts = f.split("/");
      if (parts.length >= 2 && !parts[0].startsWith(".")) layoutSet.add(parts[0]);
    }
  }

  const demoAssets = fileList.filter((f) => isDemoAssetPath(f)).sort();
  const routes = [];
  const storesAndContexts = [];
  const servicesAndLibs = [];
  const components = [];
  const modules = {};

  let demoMountedInRouter = false;

  for (const rel of fileList) {
    if (!CODE_EXT_RE.test(rel) || TEST_FILE_RE.test(rel)) continue;
    const abs = path.join(absDir, rel);
    const content = readTextSafe(abs, 128 * 1024);
    const exportsList = extractExports(content, rel);
    const fileRoutes = extractRoutes(content, rel);
    const sideEffects = extractSideEffects(content);
    const kind = classifyModuleKind(rel, content);
    const parsed = parseRoleQualifiedName(rel);
    const roleSlug = deriveDeterministicRoleSlug(rel, exportsList, sideEffects, content);
    const summary = summarizeModule(kind, exportsList, fileRoutes, sideEffects);

    modules[rel] = {
      path: rel,
      kind,
      stem: parsed.stem,
      role: parsed.role,
      canonicalKey: parsed.canonicalKey,
      hasRoleSuffix: parsed.hasRoleSuffix,
      roleSlug,
      exports: exportsList,
      sideEffects,
      summary
    };

    if (fileRoutes.length > 0) {
      routes.push(...fileRoutes);
      const isFileBasedRouter = runtimes.includes("nextjs") || Boolean(pkg && pkg.dependencies && (pkg.dependencies.astro || pkg.dependencies["@remix-run/react"]));
      if (fileRoutes.some((r) => /^\/demo(?:\/|$)/i.test(r.path) && (r.kind !== "file-route" || isFileBasedRouter))) {
        demoMountedInRouter = true;
      }
    }
    if (/(?:^|\/)(?:App|main|router|routes)\.(?:tsx|jsx|ts|js)$/i.test(rel) && !isDemoAssetPath(rel) && /routes\/demo|DemoApp|path\s*=\s*["']\/demo/i.test(content)) {
      demoMountedInRouter = true;
    }

    if (kind === "store" || kind === "context") {
      storesAndContexts.push({ path: rel, kind, summary, canonicalKey: parsed.canonicalKey });
    } else if (kind === "service" || kind === "lib" || kind === "api-handler") {
      servicesAndLibs.push({ path: rel, kind, summary, canonicalKey: parsed.canonicalKey });
    } else if (kind === "component") {
      components.push({ path: rel, exports: exportsList, roleSlug, canonicalKey: parsed.canonicalKey });
    }
  }

  // Detect existing duplicate stems & generate deterministic renamePlan (<Stem>-<rol>.ext)
  const genericStems = new Set(["index", "main", "types", "utils", "constants", "config", "schema", "router", "app"]);
  const byStem = new Map();
  for (const mod of Object.values(modules)) {
    if (!mod.stem || (!mod.hasRoleSuffix && genericStems.has(mod.stem))) continue;
    if (!byStem.has(mod.stem)) byStem.set(mod.stem, []);
    byStem.get(mod.stem).push(mod);
  }
  const existingDuplicates = [];
  const renamePlan = [];
  for (const [stem, arr] of byStem.entries()) {
    if (arr.length < 2) continue;
    const distinctKeys = new Set(arr.map((m) => m.canonicalKey));
    const distinctRoles = new Set(arr.map((m) => m.roleSlug));
    const isLikelyDup = distinctKeys.size < arr.length && distinctRoles.size < arr.length;
    const groupKind = isLikelyDup ? "likely-duplicate" : "scope-collision";
    const files = arr.map((m) => {
      const parsed = parseRoleQualifiedName(m.path);
      const dir = path.posix.dirname(m.path);
      const suggestedName = parsed.hasRoleSuffix
        ? path.posix.basename(m.path)
        : `${parsed.rawName}-${m.roleSlug}${parsed.ext || ".js"}`;
      const suggestedPath = dir && dir !== "." ? `${dir}/${suggestedName}` : suggestedName;
      if (suggestedPath !== m.path) {
        renamePlan.push({ from: m.path, to: suggestedPath, roleSlug: m.roleSlug, reason: groupKind });
      }
      return { path: m.path, canonicalKey: m.canonicalKey, roleSlug: m.roleSlug, suggestedPath };
    });
    existingDuplicates.push({ stem, kind: groupKind, files });
  }

  let gitHead = "";
  try {
    const { execFileSync } = require("child_process");
    gitHead = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: absDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 3000,
      shell: false
    }).trim();
  } catch (_) {}

  const index = {
    schemaVersion: 3,
    generatedAt: new Date().toISOString(),
    gitHead,
    projectName,
    runtimes,
    runtimeConstraints,
    layout: Array.from(layoutSet).sort(),
    demoAssets,
    demoMountedInRouter,
    routes,
    storesAndContexts,
    servicesAndLibs,
    components,
    existingDuplicates,
    renamePlan,
    modules,
    docValidation: {}
  };

  if (opts.writeDocs !== false) {
    writeOrMergeDoc(absDir, "docs/ARCHITECTURE.md", renderArchMarkdown(index), index, opts);
    if (routes.length > 0 || demoAssets.length > 0 || fs.existsSync(path.join(absDir, "docs/FEATURE_MAP.md"))) {
      writeOrMergeDoc(absDir, "docs/FEATURE_MAP.md", renderFeatureMapMarkdown(index), index, opts);
    }
    if (components.length > 0 || fs.existsSync(path.join(absDir, "docs/COMPONENTS.md"))) {
      writeOrMergeDoc(absDir, "docs/COMPONENTS.md", renderComponentsMarkdown(index), index, opts);
    }
    if (!opts.dryRun) {
      const idxPath = path.join(absDir, "docs", "ARCHITECTURE_INDEX.json");
      fs.mkdirSync(path.dirname(idxPath), { recursive: true });
      fs.writeFileSync(idxPath, JSON.stringify(index, null, 2) + "\n", "utf8");
    }
  }

  return index;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const dirIdx = args.indexOf("--dir");
  const targetDir = path.resolve(dirIdx !== -1 && args[dirIdx + 1] ? args[dirIdx + 1] : process.cwd());
  const dryRun = args.includes("--dry-run");
  const jsonOut = args.includes("--json");

  if (!fs.existsSync(targetDir)) {
    console.error(`[FAIL] Directory does not exist: ${targetDir}`);
    process.exit(1);
  }

  const index = scanProjectArchitecture(targetDir, { dryRun, writeDocs: true });

  if (jsonOut) {
    console.log(JSON.stringify(index, null, 2));
  } else {
    console.log(`=== ARCHITECTURE SCAN: ${index.projectName} (${dryRun ? "DRY-RUN" : "WRITTEN"}) ===`);
    console.log(`Runtimes: ${index.runtimes.join(", ") || "generic"}`);
    console.log(`Constraints: ${index.runtimeConstraints.map((c) => c.id).join(", ") || "none"}`);
    console.log(`Layout: ${index.layout.join(", ") || "(root)"}`);
    console.log(`Modules indexed: ${Object.keys(index.modules).length} | Routes: ${index.routes.length} | Components: ${index.components.length} | Stores/Contexts: ${index.storesAndContexts.length}`);
    console.log(`Existing duplicates/collisions: ${(index.existingDuplicates || []).length} | Rename suggestions: ${(index.renamePlan || []).length}`);
    for (const grp of (index.existingDuplicates || []).slice(0, 15)) {
      console.log(`  [ARCH-DUP-FOUND][${grp.kind}] ${grp.stem}: ${grp.files.map((f) => `${f.path} -> ${f.suggestedPath}`).join(" | ")}`);
    }
    console.log(`Demo assets: ${index.demoAssets.length} | Mounted in router: ${index.demoMountedInRouter}`);
    for (const d of index.demoAssets) {
      console.log(`  - ${d}`);
    }
    for (const [doc, info] of Object.entries(index.docValidation)) {
      if (info.action === "replaced") {
        console.log(`[ARCH-DOC-REPLACED] ${doc}: ${info.reasons.join("; ")}`);
      } else {
        console.log(`  [DOC] ${doc}: ${info.action}${info.reasons.length ? " (" + info.reasons.join("; ") + ")" : ""}`);
      }
    }
  }
}

module.exports = {
  scanProjectArchitecture,
  parseRoleQualifiedName,
  deriveDeterministicRoleSlug,
  suggestRoleQualifiedFilename,
  detectRuntimeAndConstraints,
  validateExistingDoc,
  isDemoAssetPath
};
