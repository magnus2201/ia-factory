#!/usr/bin/env node
/**
 * verify-gate.cjs - Universal Verification Gatekeeper for Antigravity 2.0 (v5.2.0 - Lean Deterministic Core)
 *
 * Security & Reliability Guarantees (v4.0 Certified):
 *  1. Unconditional STRICT Precedence in PR/CI Mode & Strict Level Validation:
 *     - Validates level against ["basic", "standard", "strict"] (invalid level -> immediate exit 1).
 *     - `--pr` and `--ci` ALWAYS enforce `strict` regardless of `.verify-gate.json` or CLI `--level`.
 *  2. 3-State Git Detection & Pinned Gitleaks v8.30.1 + Streaming Large File Scanner:
 *     - Distinguishes GIT_REPO, NON_GIT_DIR, and DETECTION_ERROR (fail-closed on Git error).
 *     - Verifies exact Gitleaks version `8.30.1` in `strict` mode (`gitleaks git` + `gitleaks dir`).
 *     - Streams files >2MB up to 25MB in 64KB chunks; if any file cannot be scanned completely,
 *       emits explicit `INCOMPLETE_COVERAGE` failure in `strict` mode (zero silent skips).
 *     - Scans local workspace files even in non-Git directories.
 *  3. Per-File Semantic Anti-Drift (`.filter()` / `.every()`, never `.some()`):
 *     - Requires `docs/STATE.md` to document EVERY modified code file/module (unless
 *       explicitly listed in `driftExemptFiles`), defeating partial documentation.
 *  4. Verifiable Real Test Execution Across All Profiles:
 *     - Rejects stub scripts AND inspects test files/runner output to verify real assertions
 *       (`assert`, `expect`, `should`, `strictEqual`, XML test counts > 0 in Gradle/Maven, etc.).
 */

const { execFile, execFileSync, exec, execSync, spawnSync } = require("child_process");

function loadArchScanner() {
  try {
    return require(path.join(__dirname, "scan-project-arch.cjs"));
  } catch (_) {
    return null;
  }
}

function loadArchitectureIndex(projectDir) {
  const idxPath = path.join(projectDir, "docs", "ARCHITECTURE_INDEX.json");
  if (!fs.existsSync(idxPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(idxPath, "utf8").replace(/^\uFEFF/, ""));
  } catch (_) {
    return null;
  }
}

function execFileAsync(bin, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(bin, args, { encoding: "utf8", maxBuffer: 10 * 1024 * 1024, windowsHide: true, ...opts }, (err, stdout, stderr) => {
      if (!err) resolve({ success: true, output: (stdout || "").trim() });
      else resolve({ success: false, output: ((stdout || "") + "\n" + (stderr || "")).trim() || err.message, error: err });
    });
  });
}

function runCommandAsync(cmd, cwd, opts = {}) {
  return new Promise((resolve) => {
    exec(
      cmd,
      {
        cwd,
        encoding: "utf8",
        timeout: opts.timeout || 120000,
        maxBuffer: 10 * 1024 * 1024,
        windowsHide: true,
        env: { ...process.env, CI: "true" }
      },
      (err, stdout, stderr) => {
        if (!err) resolve({ success: true, output: ((stdout || "") + "\n" + (stderr || "")).trim() });
        else resolve({ success: false, output: ((stdout || "") + "\n" + (stderr || "")).trim() || err.message });
      }
    );
  });
}

async function runParallelTasks(tasks, concurrency = 4) {
  const results = new Array(tasks.length);
  let idx = 0;
  const limit = Math.max(1, Math.min(concurrency, tasks.length));
  async function worker() {
    while (idx < tasks.length) {
      const current = idx++;
      results[current] = await tasks[current]();
    }
  }
  const pool = [];
  for (let i = 0; i < limit; i++) pool.push(worker());
  await Promise.all(pool);
  return results;
}
const fs = require("fs");
const os = require("os");
const path = require("path");

const REQUIRED_GITLEAKS_VERSION = "8.30.1";
const VALID_LEVELS = new Set(["basic", "standard", "strict"]);
const MAX_AUDIT_CYCLES = 5;
const GATE_CACHE_TTL_MS = 5 * 60 * 1000;

// -----------------------------------------------------------------------------
// CLI Argument Parsing & Configuration
// -----------------------------------------------------------------------------
const args = process.argv.slice(2);
const options = {
  skipDrift: args.includes("--skip-drift"),
  skipAndroidProbe: args.includes("--skip-android-probe"),
  skipTests: args.includes("--skip-tests"),
  quick: args.includes("--quick"),
  stop: args.includes("--stop"),
  prMode: args.includes("--pr") || args.includes("--ci"),
  noCache: args.includes("--no-cache") || process.env.AGY_NO_GATE_CACHE === "1",
  syncDocs: args.includes("--sync-docs"),
  printDiffHash: args.includes("--print-diff-hash"),
  level: null, // basic | standard | strict
  baseBranch: null,
  lastUserInput: null,
  projectDirs: []
};

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--dir" && args[i + 1]) {
    options.projectDirs.push(path.resolve(args[i + 1]));
    i++;
  } else if (args[i] === "--level" && args[i + 1]) {
    options.level = args[i + 1].toLowerCase().trim();
    i++;
  } else if (args[i] === "--base" && args[i + 1]) {
    options.baseBranch = args[i + 1];
    i++;
  } else if ((args[i] === "--last-user-input" || args[i] === "--prompt") && args[i + 1] !== undefined) {
    options.lastUserInput = args[i + 1];
    i++;
  }
}

if (!options.lastUserInput && process.env.ANTIGRAVITY_LAST_USER_INPUT) {
  options.lastUserInput = process.env.ANTIGRAVITY_LAST_USER_INPUT;
}

if (options.projectDirs.length === 0) {
  options.projectDirs.push(process.cwd());
}

const colors = {
  reset: "\x1b[0m",
  green: "\x1b[32m",
  red: "\x1b[31m",
  yellow: "\x1b[33m",
  cyan: "\x1b[36m",
  gray: "\x1b[90m",
  bold: "\x1b[1m"
};

function logHeader(title) {
  console.log(`\n${colors.cyan}${colors.bold}=== [GATE] ${title} ===${colors.reset}`);
}
function logPass(msg) {
  console.log(`  ${colors.green}✔ [PASS]${colors.reset} ${msg}`);
}
function logWarn(msg) {
  console.log(`  ${colors.yellow}⚠ [WARN]${colors.reset} ${msg}`);
}
function logFail(msg) {
  console.log(`  ${colors.red}✖ [FAIL]${colors.reset} ${msg}`);
}

// Validate CLI --level immediately
if (options.level !== null && !VALID_LEVELS.has(options.level)) {
  logFail(
    `Nivel de verificación inválido en CLI ("--level ${options.level}"). Valores permitidos: basic, standard, strict.`
  );
  process.exit(1);
}

// In --pr / --ci mode, forbid downgrading level via CLI
if (options.prMode && options.level !== null && options.level !== "strict") {
  logFail(
    `Prohibido degradar el nivel de exigencia ("--level ${options.level}") cuando se ejecuta en modo --pr / --ci. El modo PR/CI impone STRICT obligatoriamente.`
  );
  process.exit(1);
}

function runCommand(cmd, cwd, opts = {}) {
  try {
    const stdout = execSync(cmd, {
      cwd,
      encoding: "utf8",
      stdio: opts.silent ? "pipe" : ["pipe", "pipe", "pipe"],
      timeout: opts.timeout || 180000,
      env: { ...process.env, CI: "true" }
    });
    return { success: true, output: stdout || "" };
  } catch (error) {
    const out = (error.stdout || "") + "\n" + (error.stderr || "") + "\n" + (error.message || "");
    return { success: false, output: out.trim() };
  }
}

function runGit(gitArgs, cwd, opts = {}) {
  try {
    const stdout = execFileSync("git", gitArgs, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: opts.timeout || 30000,
      shell: false
    });
    return { success: true, output: stdout || "", status: 0 };
  } catch (error) {
    const out = (error.stdout || "") + "\n" + (error.stderr || "") + "\n" + (error.message || "");
    return {
      success: false,
      output: out.trim(),
      stderr: String(error.stderr || error.message || ""),
      status: error.status
    };
  }
}

/**
 * 3-state Git probe: GIT_REPO | NON_GIT_DIR | DETECTION_ERROR
 */
function probeGitState(projectDir) {
  const res = runGit(["rev-parse", "--is-inside-work-tree"], projectDir);
  if (res.success && res.output.trim() === "true") {
    return { state: "GIT_REPO" };
  }
  if (res.status === 128 && /not a git repository/i.test(res.stderr || res.output)) {
    return { state: "NON_GIT_DIR" };
  }
  return {
    state: "DETECTION_ERROR",
    error: res.output || "Error desconocido al consultar git rev-parse"
  };
}

function canonicalizePath(targetPath, baseDir) {
  const abs = path.isAbsolute(targetPath) ? path.resolve(targetPath) : path.resolve(baseDir, targetPath);
  const parts = [];
  let curr = abs;
  while (curr && !fs.existsSync(curr)) {
    const parent = path.dirname(curr);
    if (parent === curr) break;
    parts.unshift(path.basename(curr));
    curr = parent;
  }
  let realBase = curr;
  if (fs.existsSync(curr)) {
    try {
      realBase = fs.realpathSync.native ? fs.realpathSync.native(curr) : fs.realpathSync(curr);
    } catch (_) {
      realBase = curr;
    }
  }
  const reconstructed = parts.length > 0 ? path.join(realBase, ...parts) : realBase;
  const slashNorm = reconstructed.replace(/\\/g, "/").replace(/\/+$/, "");
  return process.platform === "win32" ? slashNorm.toLowerCase() : slashNorm;
}

function getLocalTodayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function resolveGitleaksBinary() {
  if (process.env.AGY_DISABLE_GITLEAKS === "1") return null;
  const binName = process.platform === "win32" ? "gitleaks.exe" : "gitleaks";
  const candidates = [
    path.join(__dirname, "..", "bin", binName),
    path.join(os.homedir(), ".gemini", "config", "bin", binName)
  ];
  for (const cand of candidates) {
    if (fs.existsSync(cand)) return cand;
  }
  try {
    execFileSync("gitleaks", ["version"], { stdio: "ignore", timeout: 5000, shell: false });
    return "gitleaks";
  } catch (_) {
    return null;
  }
}

/**
 * Walks local directory files for non-Git workspaces (excluding node_modules, .git, build, dist, target).
 */
function listLocalFilesRecursive(rootDir) {
  const results = [];
  const ignoredDirs = new Set(["node_modules", ".git", "dist", "build", "target", ".next", "coverage"]);
  function walk(curr) {
    let entries;
    try {
      entries = fs.readdirSync(curr, { withFileTypes: true });
    } catch (_) {
      return;
    }
    for (const entry of entries) {
      if (ignoredDirs.has(entry.name)) continue;
      const full = path.join(curr, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        results.push(path.relative(rootDir, full).replace(/\\/g, "/"));
      }
    }
  }
  walk(rootDir);
  return results;
}

/**
 * Streams a large file in 64KB chunks and calls onLine(lineText) for every line.
 * Returns { scanned: true } or { scanned: false, reason: "BINARY" | "TOO_LARGE" | "READ_ERROR", detail?: string }.
 */
function scanFileLinesStreaming(fullPath, maxBytes, onLine) {
  let fd = null;
  try {
    const stat = fs.statSync(fullPath);
    if (!stat.isFile()) return { scanned: true };
    if (stat.size > maxBytes) {
      return {
        scanned: false,
        reason: "TOO_LARGE",
        detail: `${(stat.size / (1024 * 1024)).toFixed(2)}MB excede el límite de ${(maxBytes / (1024 * 1024)).toFixed(0)}MB`
      };
    }
    fd = fs.openSync(fullPath, "r");
    const chunkSize = 64 * 1024;
    const buffer = Buffer.alloc(chunkSize);
    let leftover = "";
    let isFirstChunk = true;

    while (true) {
      const bytesRead = fs.readSync(fd, buffer, 0, chunkSize, null);
      if (bytesRead === 0) break;
      const slice = buffer.subarray(0, bytesRead);
      if (isFirstChunk) {
        isFirstChunk = false;
        if (slice.includes(0)) {
          return { scanned: true, binary: true };
        }
      }
      const chunkStr = leftover + slice.toString("utf8");
      const lines = chunkStr.split(/\r?\n/);
      leftover = lines.pop() || "";
      for (const line of lines) {
        onLine(line);
      }
    }
    if (leftover) {
      onLine(leftover);
    }
    return { scanned: true };
  } catch (err) {
    return { scanned: false, reason: "READ_ERROR", detail: err.message };
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch (_) {}
    }
  }
}

/**
 * Verifies that a Node.js project's test command and test files contain real assertions
 * and that the test runner output proves >= 1 test ran.
 */
function verifyNodeTestExecution(projectDir, testScriptCmd, runnerOutput) {
  const trimmedCmd = testScriptCmd.trim();

  // 1. Reject obvious inline no-op / stub commands
  if (/^(?:echo\b|exit\s+0|true\b|node\s+-e\s+["']process\.exit\(0\)["'])/i.test(trimmedCmd)) {
    return {
      valid: false,
      reason: `El script "test" ("${trimmedCmd}") es un stub trivial que termina sin ejecutar pruebas.`
    };
  }

  // 2. Check runner stdout for explicit zero-test indicators
  if (
    /\b0 passing\b|\b0 passed\b|\btests\s+0\b|\bpass\s+0\b|no tests found|no test files found/i.test(
      runnerOutput
    )
  ) {
    return {
      valid: false,
      reason: `La salida del runner de pruebas indica que se ejecutaron 0 tests.`
    };
  }

  // 3. Collect candidate test files in the project (or referenced directly in scripts.test)
  const candidateFiles = [];
  const directFileMatch = trimmedCmd.match(/\bnode\s+(?:--test\s+)?["']?([A-Za-z0-9_.\-\/\\]+\.(?:js|cjs|mjs|ts))["']?/i);
  if (directFileMatch && directFileMatch[1]) {
    const absDirect = path.resolve(projectDir, directFileMatch[1]);
    if (fs.existsSync(absDirect) && fs.statSync(absDirect).isFile()) {
      candidateFiles.push(absDirect);
    }
  }

  const allLocal = listLocalFilesRecursive(projectDir);
  for (const rel of allLocal) {
    if (
      /(?:^|\/)(?:test|tests|__tests__)\/.+\.(?:js|cjs|mjs|ts|tsx|jsx)$/i.test(rel) ||
      /\.(?:test|spec)\.(?:js|cjs|mjs|ts|tsx|jsx)$/i.test(rel) ||
      /^test\.(?:js|cjs|mjs|ts)$/i.test(rel)
    ) {
      const abs = path.resolve(projectDir, rel);
      if (!candidateFiles.includes(abs)) candidateFiles.push(abs);
    }
  }

  const assertionRegex =
    /\b(?:assert|expect|should|strictEqual|deepStrictEqual|deepEqual|notStrictEqual|throws|rejects|ok|fail)\b|\b(?:describe|it|test)\s*\(/;

  // Check inline node -e assertions if any
  if (/\bnode\s+-e\b/i.test(trimmedCmd)) {
    if (!assertionRegex.test(trimmedCmd)) {
      return {
        valid: false,
        reason: `El script inline "${trimmedCmd}" no contiene ninguna primitiva de aserción (assert/expect).`
      };
    }
    return { valid: true, filesChecked: 1 };
  }

  if (candidateFiles.length === 0) {
    return {
      valid: false,
      reason: `No se encontraron archivos de test (*.test.*, *.spec.*, tests/*) en el proyecto.`
    };
  }

  let filesWithAssertions = 0;
  let behavioralAssertionFiles = 0;
  const tautologicalFiles = [];

  for (const tf of candidateFiles) {
    try {
      const rawContent = fs.readFileSync(tf, "utf8");
      const isStaticCheckOnly = /\/\/\s*static-check-only\b|\/\*\s*static-check-only\s*\*\//i.test(rawContent);
      const content = rawContent.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
      if (assertionRegex.test(content)) {
        filesWithAssertions++;
        if (!isStaticCheckOnly) {
          const readsSourceFiles = /\b(?:readFileSync|readFile)\s*\(/i.test(content);
          const checksStrings = /\.(?:includes|match|test|indexOf)\s*\(/i.test(content);
          const invokesRuntime =
            /(?:require\s*\(\s*["']\.|from\s+["']\.|import\s*\(\s*["']\.|\b(?:spawn|spawnSync|exec|execSync|execFile|execFileSync|fork|fetch|supertest|render|screen\.|fireEvent|userEvent|createRoot|http\.createServer|https\.request|vm\.runIn)\b)/.test(
              content
            );
          if (readsSourceFiles && checksStrings && !invokesRuntime) {
            tautologicalFiles.push(path.basename(tf));
          } else {
            behavioralAssertionFiles++;
          }
        } else {
          behavioralAssertionFiles++;
        }
      }
    } catch (_) {}
  }

  if (filesWithAssertions === 0) {
    return {
      valid: false,
      reason: `Los archivos de test (${candidateFiles.map((f) => path.basename(f)).join(", ")}) no contienen ninguna aserción real (assert, expect, strictEqual, etc.).`
    };
  }

  if (behavioralAssertionFiles === 0 && tautologicalFiles.length > 0) {
    return {
      valid: false,
      isTautology: true,
      reason: `[ANTI-TAUTOLOGY] Los archivos de test (${tautologicalFiles.join(", ")}) solo leen código fuente con readFileSync y buscan substrings sin ejecutar código/runtime real. Agregá tests conductuales reales o marcá explícitamente con '// static-check-only'.`
    };
  }

  return { valid: true, filesChecked: filesWithAssertions };
}

/**
 * Audita archivos de interfaz (JSX/TSX/Vue/Svelte/HTML) para certificar el principio de
 * "Física Continua y Cero Teletransportación" de estados en la UI.
 */

/**
 * Sincroniza dinámicamente las directivas de stack en AGENTS.md según las dependencias
 * declaradas en package.json (o requirements.txt).
 */
function syncStackDirectives(projectDir, opts = {}) {
  const writeFiles = opts.writeFiles === true;
  const agentsPath = path.join(projectDir, "AGENTS.md");
  const hasAgentsMd = fs.existsSync(agentsPath);

  let has3D = false;
  let hasWeb = false;
  let hasReact = false;
  let hasSupabase = false;
  let hasPostgres = false;
  let hasMobile = false;
  let hasReactNative = false;
  const detected3DLibs = [];
  const detectedWebLibs = [];
  const detectedSupabaseLibs = [];
  const detectedPostgresLibs = [];
  const detectedMobileLibs = [];

  // 1. Detección en package.json (Node / JS / TS)
  const pkgPath = path.join(projectDir, "package.json");
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8").replace(/^\uFEFF/, ""));
      const allDeps = {
        ...pkg.dependencies,
        ...pkg.devDependencies,
        ...pkg.peerDependencies
      };

      const targets3D = [
        "three",
        "@types/three",
        "@react-three/fiber",
        "@react-three/drei",
        "babylonjs",
        "@babylonjs/core",
        "playcanvas",
        "regl",
        "three-stdlib",
        "three-bvh-csg",
        "manifold-3d",
        "pixi.js"
      ];
      for (const t of targets3D) {
        if (allDeps[t]) {
          has3D = true;
          detected3DLibs.push(t);
        }
      }

      const targetsMobile = ["@capacitor/android", "@capacitor/core", "expo", "react-native"];
      for (const m of targetsMobile) {
        if (allDeps[m]) {
          hasMobile = true;
          if (m === "expo" || m === "react-native") hasReactNative = true;
          detectedMobileLibs.push(m);
        }
      }

      const isPureRN = Boolean(hasReactNative && !allDeps["vite"] && !allDeps["next"] && !allDeps["react-dom"]);
      if (!isPureRN) {
        const targetsWeb = [
          "react",
          "next",
          "vite",
          "vue",
          "svelte",
          "@angular/core",
          "astro"
        ];
        for (const w of targetsWeb) {
          if (allDeps[w]) {
            hasWeb = true;
            if (w === "react" || w === "next") hasReact = true;
            detectedWebLibs.push(w);
          }
        }
      }

      const targetsSupabase = ["@supabase/supabase-js", "@supabase/ssr"];
      for (const s of targetsSupabase) {
        if (allDeps[s]) {
          hasSupabase = true;
          detectedSupabaseLibs.push(s);
        }
      }

      const targetsPostgres = ["pg", "postgres", "@prisma/client", "drizzle-orm", "knex", "typeorm", "sequelize"];
      for (const p of targetsPostgres) {
        if (allDeps[p]) {
          hasPostgres = true;
          detectedPostgresLibs.push(p);
        }
      }
    } catch (_) {}
  }

  if (fs.existsSync(path.join(projectDir, "android", "app", "build.gradle")) || fs.existsSync(path.join(projectDir, "android", "app", "build.gradle.kts"))) {
    hasMobile = true;
    if (!detectedMobileLibs.includes("android-gradle")) detectedMobileLibs.push("android-gradle");
  }

  // 2. Detección en requirements.txt (Python)
  const reqPath = path.join(projectDir, "requirements.txt");
  if (fs.existsSync(reqPath)) {
    try {
      const reqContent = fs.readFileSync(reqPath, "utf8");
      const pyTargets = ["trimesh", "open3d", "pyvista", "shapely"];
      for (const pt of pyTargets) {
        if (new RegExp("^" + pt + "\\b", "mi").test(reqContent)) {
          has3D = true;
          detected3DLibs.push(pt);
        }
      }
      const pyPostgresTargets = ["psycopg", "psycopg2", "asyncpg", "sqlalchemy", "supabase"];
      for (const pp of pyPostgresTargets) {
        if (new RegExp("^" + pp + "\\b", "mi").test(reqContent)) {
          hasPostgres = true;
          if (!detectedPostgresLibs.includes(pp)) detectedPostgresLibs.push(pp);
        }
      }
    } catch (_) {}
  }

  const blocks = [];

  if (hasWeb) {
    if (writeFiles) {
      const docsDir = path.join(projectDir, "docs");
      const featureMapPath = path.join(docsDir, "FEATURE_MAP.md");
      if (fs.existsSync(docsDir) && !fs.existsSync(featureMapPath)) {
        try {
          fs.writeFileSync(
            featureMapPath,
            "# Mapa de Funcionalidades (Feature Map para Navegador y QA)\n\n" +
              "| Feature / Pantalla | Ruta / URL | Carpeta Colocalizada | Flujo Crítico / Acciones | Selectores `data-testid` / Atajos |\n" +
              "| :--- | :--- | :--- | :--- | :--- |\n" +
              "| Inicio / Dashboard | `/` | `src/features/home/` | Carga inicial y navegación | `data-testid=\"app-header\"` |\n",
            "utf8"
          );
        } catch (_) {}
      }
    }
    blocks.push(
      "### 🌐 Directiva de Dominio: Web App — Verificación Empírica en Navegador y FEATURE_MAP (" + detectedWebLibs.join(", ") + ")\n" +
      "- **Mapa Funcional Obligatorio:** Consultar y mantener actualizado `docs/FEATURE_MAP.md` (rutas, flujos críticos y selectores `data-testid`) antes de depurar bugs de UI o añadir nuevas pantallas.\n" +
      "- **Verificación Runtime E2E:** En cambios de flujos críticos (auth, formularios, navegación, persistencia), levantar la app en local y validar el flujo real en navegador (`/browser`) comprobando 0 errores en consola y red antes de reportar éxito."
    );
  }

  if (has3D) {
    blocks.push(
      "### 🎨 Directiva de Dominio: 3D, WebGL y Geometría (" + detected3DLibs.join(", ") + ")\n" +
      "- **Detección Activa de Librerías:** Detectado soporte de renderizado/geometría (" + detected3DLibs.join(", ") + ").\n" +
      "- **Prohibición de Falso Éxito por Compilación:** En tareas de modelado 3D, algoritmos geométricos, shaders o WebGL, que el código compile sin errores de sintaxis NO constituye evidencia de que la geometría sea correcta.\n" +
      "- **Validación Visual Empírica Obligatoria:** Antes de dar por finalizada la tarea o declarar éxito, es mandatorio inspeccionar el resultado en tiempo de ejecución (mediante el subagente de navegador interactivo `/browser` o capturas del canvas WebGL) para auditar que no existan caras invertidas (backface culling), polígonos degenerados, mallas abiertas o artefactos de corte/z-fighting."
    );
  }

  if (hasSupabase || hasPostgres) {
    const pgLibs = [...detectedSupabaseLibs, ...detectedPostgresLibs].join(", ");
    blocks.push(
      "### 🗄️ Directiva de Dominio: Postgres / Supabase & Optimización Batch (" + pgLibs + ")\n" +
      "- **Skills Obligatorias en Seeds/Syncs/Escrituras Masivas (Nivel 2+):** Leer `supabase-postgres-best-practices` y ejecutar `oss-research-first` (`[TRIAJE-OSS]`) antes de implementar seeds, syncs o cargas masivas (exigido determinísticamente por `verify-gate.cjs`).\n" +
      "- **Cero N+1 y Presupuesto de Queries:** Prohibido `await (db|client|pool).query` dentro de bucles `for`/`while` (`[POSTGRES-N-PLUS-1]`); usar operaciones batch (`UNNEST`, bulk `INSERT`) y validar presupuesto de queries en tests.\n" +
      "- **Aislamiento y GitOps SQL:** Usar proyecto Supabase exclusivo por app (`.env`) y respaldar migraciones `apply_migration` en `supabase/migrations/`."
    );
  }

  if (hasMobile) {
    if (writeFiles) {
      const docsDir = path.join(projectDir, "docs");
      const playChecklistPath = path.join(docsDir, "PLAY_CONSOLE_CHECKLIST.md");
      if (fs.existsSync(docsDir) && !fs.existsSync(playChecklistPath)) {
      try {
        const playTemplate = [
          "# Checklist Obligatorio de Google Play Console & Modo Demo Modular (Opción A)",
          "",
          "Este documento garantiza que la aplicación cumpla el 100% de las políticas de Google Play Console antes de publicar y que el entorno de pruebas local esté aislado de producción.",
          "",
          "## 1. Acceso de Revisores (App Access) y Cuenta Showcase Real",
          "- [ ] **Cuenta Showcase Real activa en backend (Supabase/PostgreSQL):** credencial real sin 2FA/OTP bloqueante, sembrada con datos realistas para que los revisores de Google recorran toda la app.",
          "- [ ] **Instrucciones paso a paso** cargadas en *Play Console > App Content > App Access*.",
          "- [ ] **Video demostrativo** (obligatorio si la app requiere hardware físico externo como sensores BLE).",
          "",
          "## 2. Entorno Demo Local Modular (Opción A — Nunca sube a Git ni Play Store)",
          "- [ ] Todo código/dataset de demostración local vive exclusivamente en `.demo-local/` (o `local-demo/`) y figura en `.gitignore`.",
          "- [ ] **Cero botones/switches demo** dentro de la UI principal; el encendido es externo (ej. `npm run dev:demo` / adaptador MSW).",
          "- [ ] **Co-evolución:** Cada pantalla o flujo nuevo actualiza su adaptador en `.demo-local/` sin añadir `if (isDemo)` en `screens/`, `components/` o `hooks/`.",
          "",
          "## 3. Políticas y Declaraciones Obligatorias (App Content)",
          "- [ ] **URL de Política de Privacidad:** pública, activa y 100% coherente con Data Safety.",
          "- [ ] **URL de Términos de Uso:** activa (obligatoria si hay cuentas o suscripciones).",
          "- [ ] **Formulario Data Safety:** todos los datos recolectados/compartidos por la app y sus SDKs.",
          "- [ ] **Eliminación de Cuenta (Account Deletion):** opción visible **dentro de la app** + **URL web pública** de solicitud de borrado.",
          "- [ ] **Público Objetivo y Clasificación de Edad (IARC):** cuestionario completado (y *Families Policy* si aplica a <13 años).",
          "- [ ] **Permisos Sensibles:** declaración y video para `BLUETOOTH_*`, ubicación en segundo plano, salud/fitness, alarmas exactas o VPN.",
          "- [ ] **DSA (Unión Europea):** declaración Trader / Non-Trader.",
          "",
          "## 4. Requisitos Técnicos del Build y Cuenta",
          "- [ ] Formato **Android App Bundle (`.aab`)** firmado con *Google Play App Signing*.",
          "- [ ] **Target API Level:** Android 16 (**API 36**) o superior.",
          "- [ ] **Prueba Cerrada (cuentas personales post nov-2023):** mínimo **12 testers reales** activos durante **14 días continuos** antes de Producción.",
          "",
          "## 5. Assets Gráficos y Resoluciones Exactas",
          "| Asset | Obligatorio | Resolución Exacta | Formato y Reglas |",
          "| :--- | :---: | :--- | :--- |",
          "| **App Icon** | Sí | `512 × 512 px` | PNG 32-bit con alfa, máx. 1 MB, cuadrado completo |",
          "| **Feature Graphic** | Sí | `1024 × 500 px` | JPG o PNG 24-bit (**sin transparencia**) |",
          "| **Phone Screenshots** | Sí (2 a 8) | `1080 × 1920 px` (9:16) | JPG o PNG 24-bit (sin alfa), máx. 8 MB c/u |",
          "| **Tablet 7\" / 10\"** | Recomendado (4 a 8) | `1200 × 1920 px` / `1600 × 2560 px` | Estricto 9:16 o 16:9, lado corto >= 1080 px |",
          "",
          "*(Automatización opcional en CI: `Triple-T/gradle-play-publisher` o `fastlane` para builds AAB, capturas y metadatos).*"
        ].join("\n") + "\n";
        fs.writeFileSync(playChecklistPath, playTemplate, "utf8");
      } catch (_) {}
      }
    }
    blocks.push(
      "### 📱 Directiva de Dominio: Android / Play Console & Modo Demo Modular Opción A (" + detectedMobileLibs.join(", ") + ")\n" +
      "- **Aislamiento Estricto de Modo Demo Local:** Mantener el entorno demo únicamente en `.demo-local/` (gitignored, patrón Adapter / MSW). Prohibido `if (isDemo)` o botones switch dentro de la UI principal (`[DEMO_LEAK_BLOCKED]`).\n" +
      "- **Co-evolución y Cuenta Showcase Real:** Cada pantalla nueva debe actualizar `.demo-local/` y estar cubierta por la cuenta showcase real de backend para revisores de Google Play.\n" +
      "- **Play Console Readiness:** Mantener completo `docs/PLAY_CONSOLE_CHECKLIST.md` (Política de Privacidad, Account Deletion in-app + web, Data Safety, API 36, assets exactos)."
    );
  }

  const allLibs = [...detectedWebLibs, ...detected3DLibs, ...detectedSupabaseLibs, ...detectedPostgresLibs, ...detectedMobileLibs];

  if (!writeFiles || !hasAgentsMd) {
    return {
      synced: false,
      readOnly: true,
      has3D,
      hasWeb,
      hasReact,
      hasSupabase,
      hasPostgres,
      hasMobile,
      hasReactNative,
      libs: allLibs,
      libs3D: detected3DLibs,
      libsWeb: detectedWebLibs,
      libsSupabase: detectedSupabaseLibs,
      libsPostgres: detectedPostgresLibs
    };
  }

  let agentsContent = fs.readFileSync(agentsPath, "utf8");
  const startTag = "<!-- stack-directives:start -->";
  const endTag = "<!-- stack-directives:end -->";
  if (!agentsContent.includes(startTag)) {
    if (agentsContent.includes("## Mapa de Documentación")) {
      agentsContent = agentsContent.replace(
        "## Mapa de Documentación",
        "## Directivas Específicas del Stack\n" + startTag + "\n" + endTag + "\n\n## Mapa de Documentación"
      );
    } else {
      agentsContent += "\n\n## Directivas Específicas del Stack\n" + startTag + "\n" + endTag + "\n";
    }
  }

  const regex = new RegExp(startTag + "[\\s\\S]*?" + endTag, "m");
  const currentBlockMatch = agentsContent.match(regex);
  const currentBlock = currentBlockMatch ? currentBlockMatch[0] : "";

  const updatedBlock = blocks.length > 0
    ? startTag + "\n" + blocks.join("\n\n") + "\n" + endTag
    : startTag + "\n" + endTag;

  if (currentBlock !== updatedBlock) {
    agentsContent = agentsContent.replace(regex, updatedBlock);
    fs.writeFileSync(agentsPath, agentsContent, "utf8");
    return {
      synced: true,
      has3D,
      hasWeb,
      hasReact,
      hasSupabase,
      hasPostgres,
      hasMobile,
      hasReactNative,
      libs: allLibs,
      libs3D: detected3DLibs,
      libsWeb: detectedWebLibs,
      libsSupabase: detectedSupabaseLibs,
      libsPostgres: detectedPostgresLibs
    };
  }

  return {
    synced: false,
    unchanged: true,
    has3D,
    hasWeb,
    hasReact,
    hasSupabase,
    hasPostgres,
    hasMobile,
    hasReactNative,
    libs: allLibs,
    libs3D: detected3DLibs,
    libsWeb: detectedWebLibs,
    libsSupabase: detectedSupabaseLibs,
    libsPostgres: detectedPostgresLibs
  };
}

/**
 * Evalúa reglas duras (Hard Constraints) declaradas por el proyecto en .verify-gate.json -> customRules.
 * Permite compilar preferencias repetidas (prefok) en chequeos deterministas ejecutables.
 */
/**
 * Cerrojo determinista [OSS-TRIAGE-REQUIRED] / [OSS-LICENSE-BLOCKED].
 */
function verifyOssTriageCompliance(projectDir, allModifiedFiles, strictness, isGit) {
  const issues = [];
  const complexModuleRegex = new RegExp("(?:^|/)(?:src/)?(?:services|lib|engines|workers|api|solvers|parsers|seeds?|seeders?|sync|db|repositories)/[^/]+\\.(?:ts|tsx|js|jsx|mjs|cjs|py|go|rs)$", "i");
  const testFileRegex = new RegExp("(?:\\.test\\.|\\.spec\\.|__tests__)", "i");

  const complexFiles = Array.from(allModifiedFiles).filter((f) => {
    const norm = f.replace(/\\/g, "/");
    if (testFileRegex.test(norm)) return false;
    return complexModuleRegex.test(norm);
  });

  let addedDeps = false;
  if (isGit && strictness !== "basic" && Array.from(allModifiedFiles).some((f) => f.replace(/\\/g, "/") === "package.json")) {
    const diffRes = runGit(["diff", "HEAD", "--", "package.json"], projectDir);
    if (diffRes.success && /^\+\s*"[^"]+"\s*:\s*"[\^~0-9]/m.test(diffRes.output)) {
      addedDeps = true;
    }
  }

  if (complexFiles.length === 0 && !addedDeps) {
    return { triggered: false, issues };
  }

  const candidates = [
    path.join(projectDir, "docs", "DECISIONS.md"),
    path.join(projectDir, "docs", "STATE.md")
  ];

  let combinedDocs = "";
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      try { combinedDocs += "\n" + fs.readFileSync(p, "utf8"); } catch (_) {}
    }
  }

  const triageIdx = combinedDocs.lastIndexOf("[TRIAJE-OSS]");
  if (triageIdx === -1) {
    const triggerList = complexFiles.length > 0 ? complexFiles.slice(0, 4).join(", ") : "nuevas dependencias en package.json";
    issues.push({
      code: "OSS-TRIAGE-REQUIRED",
      detail: "Se detectaron módulos de integración/algoritmo o dependencias (" + triggerList + ") sin registro [TRIAJE-OSS] en docs/DECISIONS.md o docs/STATE.md. Clasificá el nivel (1/2/3), investigá en GitHub MCP o ~/.gemini/components/ y documentá Fuente + Licencia + Decisión."
    });
    return { triggered: true, issues };
  }

  const block = combinedDocs.slice(triageIdx, triageIdx + 1200);
  const levelMatch = block.match(/Nivel\s*:\s*([123])/i);
  if (!levelMatch) {
    issues.push({
      code: "OSS-TRIAGE-REQUIRED",
      detail: "El bloque [TRIAJE-OSS] debe especificar 'Nivel: 1', 'Nivel: 2' o 'Nivel: 3'."
    });
    return { triggered: true, issues };
  }

  const level = Number(levelMatch[1]);
  if (level >= 2) {
    const sourceRegex = new RegExp("Fuente\\s*:[^\\n]*(?:https?://github\\.com/[\\w.-]+/[\\w.-]+|~/\\.gemini/components|https?://|B[uú]squeda-sin-match\\s*\\(\"?[^\\)\"]{3,}\"?\\))", "i");
    if (!sourceRegex.test(block)) {
      issues.push({
        code: "OSS-TRIAGE-REQUIRED",
        detail: "Para Nivel " + level + ", [TRIAJE-OSS] debe incluir 'Fuente:' con una URL real de GitHub (https://github.com/org/repo), doc oficial, referencia a ~/.gemini/components/ o Busqueda-sin-match (\"<query ejecutada>\")."
      });
    }

    const licenseMatch = block.match(/Licencia\s*:\s*([^\n]+)/i);
    if (!licenseMatch || !licenseMatch[1].trim()) {
      issues.push({
        code: "OSS-TRIAGE-REQUIRED",
        detail: "Para Nivel " + level + ", [TRIAJE-OSS] debe declarar 'Licencia:' (ej. MIT, Apache-2.0, BSD, ISC o Propia)."
      });
    } else {
      const lic = licenseMatch[1];
      if (/\bA?GPL\b/i.test(lic) && !/APROBADA-POR-USUARIO/i.test(lic)) {
        issues.push({
          code: "OSS-LICENSE-BLOCKED",
          detail: "Licencia copyleft viral detectada en [TRIAJE-OSS] (" + lic.trim() + "). Usar solo MIT/Apache-2.0/BSD/ISC salvo autorización explícita (APROBADA-POR-USUARIO)."
        });
      }
    }
  }

  return { triggered: true, level, issues };
}

/**
 * Regla determinista Anti-N+1 para Postgres / Supabase.
 * Detecta await (db|client|pool|tx|sql|supabase).(query|execute|from|rpc) dentro de bucles for/while.
 */
function verifyPostgresNPlusOneCompliance(projectDir, allModifiedFiles) {
  const issues = [];
  const codeRe = /\.(ts|tsx|js|jsx|mjs|cjs)$/i;
  const testRe = /(\.test\.|\.spec\.|__tests__|tests\/)/i;
  const loopStartRe = /\b(?:for(?:\s+await)?|while)\s*\(/;
  const queryRe = /\bawait\s+(?:db|client|pool|tx|sql|supabase)\s*\.(?:query|execute|from|rpc)\s*\(/i;

  for (const rel of allModifiedFiles) {
    const norm = rel.replace(/\\/g, "/");
    if (!codeRe.test(norm) || testRe.test(norm)) continue;
    const abs = path.join(projectDir, rel);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) continue;

    let content = "";
    try { content = fs.readFileSync(abs, "utf8"); } catch (_) { continue; }
    const lines = content.split(/\r?\n/);

    let depth = 0;
    const loopDepths = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("*")) continue;

      const prevLine = i > 0 ? lines[i - 1] : "";
      const hasAllowPragma = /allow-n-plus-one/i.test(line) || /allow-n-plus-one/i.test(prevLine);

      const opensLoop = loopStartRe.test(line);
      if (opensLoop) {
        if (queryRe.test(line) && !hasAllowPragma) {
          issues.push({
            file: norm,
            line: i + 1,
            detail: "Query Postgres/Supabase dentro de bucle for/while (N+1). Usar batch (UNNEST / bulk INSERT) o '// allow-n-plus-one: <motivo>'."
          });
        }
        if (line.includes("{")) {
          loopDepths.push(depth + 1);
        }
      } else if (loopDepths.length > 0 && queryRe.test(line) && !hasAllowPragma) {
        issues.push({
          file: norm,
          line: i + 1,
          detail: "Query Postgres/Supabase dentro de bucle for/while (N+1). Usar batch (UNNEST / bulk INSERT) o '// allow-n-plus-one: <motivo>'."
        });
      }

      const openCount = (line.match(/\{/g) || []).length;
      const closeCount = (line.match(/\}/g) || []).length;
      depth += openCount - closeCount;
      while (loopDepths.length > 0 && depth < loopDepths[loopDepths.length - 1]) {
        loopDepths.pop();
      }
    }
  }
  return issues;
}

/**
 * Gate determinista: obliga a usar las primitivas de animacion de IA Factory (src/components/motion/)
 * en componentes React dinamicos/animados, evitando implementaciones ad-hoc propensas a teletransportacion o superposicion.
 */
function verifyReactMotionPrimitives(projectDir, allModifiedFiles, stackSync, projectConfig) {
  const issues = [];
  if (!stackSync || (!stackSync.hasReact && projectConfig.enforceMotionPrimitives !== true)) {
    return issues;
  }

  const motionDirExists =
    fs.existsSync(path.join(projectDir, "src", "components", "motion")) ||
    fs.existsSync(path.join(projectDir, "components", "motion"));

  const reactUiRe = /\.(tsx|jsx)$/i;
  const testOrPrimitiveRe = /(\.test\.|\.spec\.|__tests__|\/tests?\/|(?:^|\/)(?:src\/)?components\/(?:motion|ui)\/)/i;

  for (const rel of allModifiedFiles) {
    const norm = rel.replace(/\\/g, "/");
    if (!reactUiRe.test(norm) || testOrPrimitiveRe.test(norm)) continue;
    const abs = path.join(projectDir, rel);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) continue;

    let src = "";
    try { src = fs.readFileSync(abs, "utf8"); } catch (_) { continue; }
    if (/motion-primitive-exempt\s*:/i.test(src)) continue;

    const hasDynamicOrAnimatedJsx =
      /\{[^}\n]*&&\s*</.test(src) ||
      /\.map\s*\([^)]*=>[\s\S]{0,180}</.test(src) ||
      /<AnimatePresence\b/.test(src) ||
      /<motion\./.test(src);

    if (!hasDynamicOrAnimatedJsx) continue;

    if (/<AnimatePresence\b(?![^>]*mode\s*=\s*["']popLayout["'])/.test(src) && /\.map\s*\(/.test(src)) {
      issues.push({
        file: norm,
        detail:
          "[MOTION-PRIMITIVES-REQUIRED] Lista dinamica con <AnimatePresence> sin mode=\"popLayout\" ni MotionPresenceList (riesgo de superposicion/teletransportacion). Use MotionPresenceList de src/components/motion/."
      });
      continue;
    }

    // Si un componente usa initial={...}, debe declarar obligatoriamente exit={...} y <AnimatePresence>
    const cleanMotion = stripCommentsAndStrings(src, { keepStrings: true });
    if (/\binitial\s*=\s*\{/.test(cleanMotion) && !/motion-exit-exempt\s*:/i.test(src)) {
      const hasExit = /\bexit\s*=\s*\{/.test(cleanMotion);
      const hasPresence = /<AnimatePresence\b|MotionPresenceList|MotionToastStack/.test(cleanMotion);
      if (!hasExit || !hasPresence) {
        issues.push({
          file: norm,
          detail:
            "[MOTION-EXIT-REQUIRED] Componente con 'initial={...}' sin 'exit={...}' y <AnimatePresence> (toda entrada debe tener su animacion de salida). Agregue 'exit' + <AnimatePresence> o justifique con '// motion-exit-exempt: <razon>'."
        });
        continue;
      }
    }

    if (motionDirExists || projectConfig.enforceMotionPrimitives === true) {
      const importsMotionPrimitive =
        /(?:components\/motion|MotionPresenceList|MotionPersistentButton|MotionPersistentSurface|MotionToastStack)/.test(
          src
        ) || /components\/ui\/(?:Modal|Sheet|SlideTabs|SaveStatusButton|ImageCarousel|Button)/.test(src);

      if (!importsMotionPrimitive) {
        issues.push({
          file: norm,
          detail:
            "[MOTION-PRIMITIVES-REQUIRED] Componente React con UI condicional/dinamica sin usar primitivas de src/components/motion/ (MotionPresenceList, MotionPersistentButton, MotionPersistentSurface, MotionToastStack). Importe las primitivas o justifique con '// motion-primitive-exempt: <motivo>'."
        });
      }
    }
  }
  return issues;
}

/**
 * Helpers de Modo Demo Co-evolución: identifican archivos demo aislados y rutas /demo permitidas.
 */
function isDemoModularFile(normPath) {
  const norm = String(normPath || "").replace(/\\/g, "/");
  return (
    /(?:^|\/)demo\//i.test(norm) ||
    /(?:^|\/)demo\.(?:html|tsx?|jsx?)$/i.test(norm) ||
    /\.demo\.(?:ts|tsx|js|jsx)$/i.test(norm)
  );
}

function isIsolatedDemoRouteFile(normPath) {
  const norm = String(normPath || "").replace(/\\/g, "/");
  return /(?:^|\/)(?:src\/)?(?:routes|pages|app)\/demo(?:\/|\.(?:ts|tsx|js|jsx)$)/i.test(norm);
}

function isDemoToggleComponentFile(normPath) {
  const norm = String(normPath || "").replace(/\\/g, "/");
  return /(?:^|\/)src\/components\/DemoToggleLink\.(?:ts|tsx|js|jsx)$/i.test(norm);
}

function isUnauthorizedDemoFileInSrc(normPath) {
  const norm = String(normPath || "").replace(/\\/g, "/");
  if (!/^src\//i.test(norm)) return false;
  if (isDemoModularFile(norm) || isIsolatedDemoRouteFile(norm) || isDemoToggleComponentFile(norm)) return false;
  if (/(?:\.test\.|\.spec\.|__tests__|\/tests?\/)/i.test(norm)) return false;
  return (
    /(?:^|\/)(?:lib|utils|services|store|stores|context|contexts|hooks|helpers|adapters|data)\/demo[A-Za-z0-9._-]*\.(?:ts|tsx|js|jsx|mjs|cjs)$/i.test(norm) ||
    /(?:^|\/)demo(?:Mode|Offline|Fetch|Db|Store|Seed|Fixture|Data|Provider|Context|Interceptor|Router)[A-Za-z0-9._-]*\.(?:ts|tsx|js|jsx|mjs|cjs)$/i.test(norm)
  );
}

/**
 * Elimina comentarios de línea/bloque y (opcionalmente) literales string para evitar
 * falsos positivos en regex de código fuente sin afectar URLs dentro de strings.
 */
function stripCommentsAndStrings(src, options = {}) {
  const keepStrings = Boolean(options.keepStrings);
  const input = String(src || "");
  let out = "";
  let i = 0;
  const len = input.length;
  while (i < len) {
    const ch = input[i];
    const next = input[i + 1];
    // Line comment
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < len && input[i] !== "\n") i++;
      continue;
    }
    // Block comment
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < len && !(input[i] === "*" && input[i + 1] === "/")) {
        if (input[i] === "\n") out += "\n";
        i++;
      }
      i += 2;
      continue;
    }
    // String or template literal (only backtick template literals can span unescaped newlines in JS/TS)
    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      if (keepStrings) out += ch;
      i++;
      while (i < len) {
        const sc = input[i];
        if (sc === "\\" && i + 1 < len) {
          if (keepStrings) out += sc + input[i + 1];
          i += 2;
          continue;
        }
        if (sc === "\n") {
          out += "\n";
          i++;
          if (quote !== "`") break;
          continue;
        }
        if (sc === quote) {
          if (keepStrings) out += sc;
          i++;
          break;
        }
        if (keepStrings) out += sc;
        i++;
      }
      if (!keepStrings) out += " ";
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/**
 * Gate determinista [UI-MINIMALISM-VIOLATION]:
 * Evita sobrecarga visual por líneas divisorias excesivas (>=3 <hr> o divide-x/divide-y en un mismo
 * componente UI modificado), salvo justificación explícita '// ui-minimalism-exempt: <razon>'.
 */
function verifyUiMinimalismCompliance(projectDir, allModifiedFiles) {
  const issues = [];
  const exemptRegex = /\/\/[ \t]*ui-minimalism-exempt[ \t]*:[ \t]*\S+/i;
  for (const rel of allModifiedFiles) {
    const norm = String(rel || "").replace(/\\/g, "/");
    if (!/\.(?:tsx|jsx)$/i.test(norm)) continue;
    if (/(?:\.test\.|\.spec\.|__tests__|\.demo\.)/i.test(norm)) continue;
    const abs = path.isAbsolute(rel) ? rel : path.join(projectDir, rel);
    if (!fs.existsSync(abs)) continue;
    let src = "";
    try {
      if (!fs.statSync(abs).isFile()) continue;
      src = fs.readFileSync(abs, "utf8");
    } catch (_) {
      continue;
    }
    if (exemptRegex.test(src)) continue;
    const clean = stripCommentsAndStrings(src, { keepStrings: true });
    const hrCount = (clean.match(/<hr\b/gi) || []).length;
    const divideCount = (clean.match(/\bdivide-[xy](?:-\d+)?\b/g) || []).length;
    const totalDividers = hrCount + divideCount;
    if (totalDividers >= 3) {
      issues.push({
        file: norm,
        detail: `[UI-MINIMALISM-VIOLATION] Se detectaron ${totalDividers} líneas divisorias (<hr>/divide-*) en un mismo componente UI. Priorizá espacio en blanco y jerarquía tipográfica o justificá con '// ui-minimalism-exempt: <razon>'.`
      });
    }
  }
  return issues;
}

/**
 * Gate determinista [DEMO-COEVOLUTION-REQUIRED]:
 * Cuando demoMode.enabled === true, si un archivo modificado en src/features/<feature>/, src/services/ o src/hooks/
 * consume datos dependientes de usuario (supabase.from/rpc/auth, fetch, axios, apiClient, useQuery, localStorage, sessionStorage, indexedDB, useAuth),
 * exige que exista y se haya actualizado <feature>.demo.{ts,tsx,js,jsx} o demo/fixtures/<feature>.*
 * (salvo comentario // demo-exempt: <razon>).
 */
function verifyDemoCoevolutionCompliance(projectDir, allModifiedFiles, projectConfig) {
  const issues = [];
  if (!projectConfig || !projectConfig.demoMode || projectConfig.demoMode.enabled !== true) {
    return issues;
  }

  const userDataRegex = /\b(?:supabase\.(?:from|rpc)\s*\(|supabase\.auth\.|fetch\s*\(|axios\b|apiClient\.(?:get|post|put|patch|delete)\s*\(|useQuery\b|localStorage\b|sessionStorage\b|indexedDB\b|useAuth\b)/;
  const exemptRegex = /\/\/[ \t]*demo-exempt[ \t]*:[ \t]*\S+/i;
  const codeFileRegex = /\.(?:ts|tsx|js|jsx)$/i;
  const skipRegex = /(?:\.demo\.|\.test\.|\.spec\.|__tests__)/i;

  const normModifiedSet = new Set(
    Array.from(allModifiedFiles).map((f) => String(f || "").replace(/\\/g, "/").toLowerCase())
  );

  const archIndex = loadArchitectureIndex(projectDir);
  const defaultSourceDirs = ["features", "services", "hooks", "pages", "store", "stores", "context", "lib"];
  const archLayoutDirs = archIndex && Array.isArray(archIndex.layout) ? archIndex.layout : [];
  const configuredDirs = Array.isArray(projectConfig.demoMode && projectConfig.demoMode.sourceDirs)
    ? projectConfig.demoMode.sourceDirs
    : Array.from(new Set([...defaultSourceDirs, ...archLayoutDirs]));
  const activeSourceDirs = new Set(configuredDirs.map((d) => String(d || "").toLowerCase()));
  const nestedFeatureDirs = new Set(["features", "pages", "components"]);

  const checkedFeatures = new Set();

  for (const rel of allModifiedFiles) {
    const norm = String(rel || "").replace(/\\/g, "/");
    if (!codeFileRegex.test(norm) || skipRegex.test(norm)) continue;
    if (isDemoModularFile(norm) || isIsolatedDemoRouteFile(norm) || isDemoToggleComponentFile(norm)) continue;

    let feature = "";
    let hookBased = false;
    const srcMatch = norm.match(/^src\/([^/]+)\/(.+)$/i);
    if (srcMatch) {
      const topDir = srcMatch[1].toLowerCase();
      const rest = srcMatch[2];
      if (!activeSourceDirs.has(topDir)) continue;
      if (nestedFeatureDirs.has(topDir) && rest.includes("/")) {
        feature = rest.split("/")[0];
      } else {
        const base = path.posix.basename(rest).replace(/\.(?:service|store|context|hook)?\.(?:ts|tsx|js|jsx)$/i, "");
        if (topDir === "hooks") hookBased = true;
        feature = base;
      }
    }
    if (!feature || checkedFeatures.has(`${feature}::${norm}`)) continue;

    const abs = path.isAbsolute(rel) ? rel : path.join(projectDir, rel);
    if (!fs.existsSync(abs)) continue;
    let src = "";
    try {
      if (!fs.statSync(abs).isFile()) continue;
      src = fs.readFileSync(abs, "utf8");
    } catch (_) {
      continue;
    }

    if (exemptRegex.test(src)) continue;
    const cleanSrc = stripCommentsAndStrings(src);
    if (!userDataRegex.test(cleanSrc)) continue;

    checkedFeatures.add(`${feature}::${norm}`);

    const demoExts = ["ts", "tsx", "js", "jsx"];
    const fixtureExts = ["ts", "tsx", "js", "jsx", "json"];
    const candidateRelPaths = [
      ...demoExts.map((ext) => `src/features/${feature}/${feature}.demo.${ext}`),
      ...demoExts.map((ext) => `src/pages/${feature}/${feature}.demo.${ext}`),
      ...demoExts.map((ext) => `src/services/${feature}.demo.${ext}`),
      ...demoExts.map((ext) => `src/lib/${feature}.demo.${ext}`),
      ...demoExts.map((ext) => `src/store/${feature}.demo.${ext}`),
      ...demoExts.map((ext) => `src/context/${feature}.demo.${ext}`),
      ...(hookBased ? demoExts.map((ext) => `src/hooks/${feature}.demo.${ext}`) : []),
      ...fixtureExts.map((ext) => `demo/fixtures/${feature}.${ext}`),
      ...fixtureExts.map((ext) => `demo/${feature}.${ext}`)
    ];

    const existingDemoFile = candidateRelPaths.find((cand) => fs.existsSync(path.join(projectDir, cand)));
    const updatedDemoFile = candidateRelPaths.find((cand) => normModifiedSet.has(cand.toLowerCase()));

    if (!existingDemoFile) {
      issues.push({
        file: norm,
        detail: `[DEMO-COEVOLUTION-REQUIRED] Feature "${feature}" consume datos de usuario sin módulo demo (${feature}.demo.ts o demo/fixtures/${feature}.*). Cree el archivo demo o justifique con '// demo-exempt: <razon>'.`
      });
    } else if (!updatedDemoFile) {
      issues.push({
        file: norm,
        detail: `[DEMO-COEVOLUTION-REQUIRED] Feature "${feature}" modificada sin actualizar su módulo demo (${existingDemoFile}). Actualice el módulo demo o justifique con '// demo-exempt: <razon>'.`
      });
    }
  }

  return issues;
}

/**
 * Gate determinista [JS-EXPORT-MISSING]:
 * En archivos JavaScript CommonJS (.js/.cjs) modificados, verifica estáticamente (sin ejecutar código)
 * que los nombres desestructurados en `const { a, b } = require('./ruta')` existan en `module.exports`
 * del módulo relativo destino (soportando `module.exports = { ... }`, `exports.x = ...`, `module.exports.x = ...`
 * y spreads `...require('./otro')` hasta profundidad 3). Omite targets con exports dinámicos para evitar falsos positivos.
 */
function resolveLocalJsModule(baseDir, spec) {
  const raw = path.resolve(baseDir, spec);
  const candidates = [raw, `${raw}.js`, `${raw}.cjs`, path.join(raw, "index.js"), path.join(raw, "index.cjs")];
  for (const c of candidates) {
    try {
      if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
    } catch (_) {}
  }
  return null;
}

function extractBalancedBraces(src, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") {
      depth--;
      if (depth === 0) return src.slice(openIdx + 1, i);
    }
  }
  return null;
}

function parseStaticCjsExports(filePath, depth = 0, visited = new Set()) {
  if (depth > 3 || visited.has(filePath)) return null;
  visited.add(filePath);
  let raw = "";
  try { raw = fs.readFileSync(filePath, "utf8"); } catch (_) { return null; }
  const code = stripCommentsAndStrings(raw, { keepStrings: true });
  const keys = new Set();
  let sawKnownExport = false;

  // module.exports = { ... }
  const assignObjMatch = code.match(/\bmodule\.exports\s*=\s*\{/);
  if (assignObjMatch) {
    const openIdx = assignObjMatch.index + assignObjMatch[0].length - 1;
    const body = extractBalancedBraces(code, openIdx);
    if (body === null) return null;
    sawKnownExport = true;
    const parts = [];
    let cur = "";
    let d = 0;
    for (let i = 0; i < body.length; i++) {
      const ch = body[i];
      if (ch === "{" || ch === "(" || ch === "[") d++;
      else if (ch === "}" || ch === ")" || ch === "]") d--;
      if (ch === "," && d === 0) {
        parts.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) parts.push(cur.trim());

    for (const p of parts) {
      if (!p) continue;
      if (p.startsWith("...")) {
        const spReq = p.match(/^\.\.\.\s*require\s*\(\s*["'](\.[^"']+)["']\s*\)/);
        if (!spReq) return null; // dynamic spread -> unknown full export set
        const sub = resolveLocalJsModule(path.dirname(filePath), spReq[1]);
        if (!sub) return null;
        const subKeys = parseStaticCjsExports(sub, depth + 1, visited);
        if (!subKeys) return null;
        for (const k of subKeys) keys.add(k);
        continue;
      }
      const keyMatch = p.match(/^(?:async\s+)?([A-Za-z_$][\w$]*)\s*(?:[:,(]|$)/);
      if (keyMatch) keys.add(keyMatch[1]);
    }
  } else if (/\bmodule\.exports\s*=/.test(code)) {
    // Non-object module.exports (function, class, variable, call) -> cannot assume named exports
    return null;
  }

  // module.exports.foo = ... / exports.foo = ...
  const propAssignRe = /\b(?:module\.)?exports\.([A-Za-z_$][\w$]*)\s*=/g;
  let pm;
  while ((pm = propAssignRe.exec(code)) !== null) {
    sawKnownExport = true;
    keys.add(pm[1]);
  }

  // Dynamic Object.assign(module.exports, ...) -> cannot prove full set
  if (/\bObject\.assign\s*\(\s*(?:module\.)?exports\b/.test(code)) return null;

  return sawKnownExport ? keys : null;
}

function verifyJsRequireExports(projectDir, allModifiedFiles) {
  const issues = [];
  const destructRe = /(?:const|let|var)\s*\{([^}]+)\}\s*=\s*require\s*\(\s*["'](\.[^"']+)["']\s*\)/g;
  const exportCache = new Map();

  for (const rel of allModifiedFiles) {
    const norm = String(rel || "").replace(/\\/g, "/");
    if (!/\.(?:js|cjs)$/i.test(norm)) continue;
    if (/(?:\.test\.|\.spec\.|__tests__|node_modules\/)/i.test(norm)) continue;
    const abs = path.isAbsolute(rel) ? rel : path.join(projectDir, rel);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) continue;
    let raw = "";
    try { raw = fs.readFileSync(abs, "utf8"); } catch (_) { continue; }
    const code = stripCommentsAndStrings(raw, { keepStrings: true });

    let m;
    while ((m = destructRe.exec(code)) !== null) {
      const target = resolveLocalJsModule(path.dirname(abs), m[2]);
      if (!target) continue;
      let exported = exportCache.get(target);
      if (exported === undefined) {
        exported = parseStaticCjsExports(target);
        exportCache.set(target, exported);
      }
      if (!exported) continue; // dynamic or unknown export shape

      const names = m[1]
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => {
          const base = s.split("=")[0].trim();
          return base.split(":")[0].trim();
        })
        .filter((n) => /^[A-Za-z_$][\w$]*$/.test(n));

      for (const name of names) {
        if (!exported.has(name)) {
          issues.push({
            file: norm,
            detail: `[JS-EXPORT-MISSING] "${name}" importado desde "${m[2]}" no existe en module.exports de "${path.relative(projectDir, target).replace(/\\/g, "/")}".`
          });
        }
      }
    }
  }
  return issues;
}

/**
 * Regla determinista: prohíbe diálogos nativos del navegador (alert/confirm/prompt) y de
 * Android/iOS en React Native/Expo (Alert.alert, Alert.prompt, ToastAndroid.show*, ActionSheetIOS.show*).
 */
function verifyNativeDialogCompliance(projectDir, allModifiedFiles, stackSync = {}) {
  const issues = [];
  const isMobile = Boolean(stackSync && stackSync.hasMobile);
  const targetRe = isMobile ? /\.(jsx|tsx|js|ts|vue|svelte)$/i : /\.(jsx|tsx|vue|svelte)$/i;
  const testRe = /(\.test\.|\.spec\.|__tests__|tests\/)/i;
  const webDialogRe = /(?:^|[^\w.$])(?:window\.)?(?:alert|confirm|prompt)\s*\(/;
  const mobileDialogRe = /\b(?:Alert\.(?:alert|prompt)|ToastAndroid\.show(?:WithGravity(?:AndOffset)?)?|ActionSheetIOS\.show(?:ActionSheetWithOptions|ShareActionSheetWithOptions))\s*\(/;

  for (const rel of allModifiedFiles) {
    const norm = rel.replace(/\\/g, "/");
    if (!targetRe.test(norm) || testRe.test(norm)) continue;
    const abs = path.join(projectDir, rel);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) continue;
    let raw = "";
    try { raw = fs.readFileSync(abs, "utf8"); } catch (_) { continue; }
    const rawLines = raw.split(/\r?\n/);
    const cleanLines = stripCommentsAndStrings(raw).split(/\r?\n/);
    for (let i = 0; i < cleanLines.length; i++) {
      const cleanLine = cleanLines[i] || "";
      const rawLine = rawLines[i] || "";
      if (/allow-native-dialog/i.test(rawLine)) continue;
      if (isMobile && mobileDialogRe.test(cleanLine)) {
        issues.push({
          file: norm,
          line: i + 1,
          detail: "Uso de diálogo/toast nativo móvil (Alert.alert/Alert.prompt/ToastAndroid/ActionSheetIOS) prohibido; usar <AppModal> (src/components/ui/AppModal.tsx) o componente Toast propio."
        });
      } else if (/\.(jsx|tsx|vue|svelte)$/i.test(norm) && webDialogRe.test(cleanLine)) {
        issues.push({
          file: norm,
          line: i + 1,
          detail: "Uso de diálogo nativo (alert/confirm/prompt) prohibido; usar modal HTML/React estilizado."
        });
      }
    }
  }
  return issues;
}

/**
 * Regla determinista para Mobile (React Native / Expo):
 * 1. Bloquea uso directo de <Modal de react-native en pantallas/features fuera de AppModal/components/ui
 *    (exige usar <AppModal>, salvo '// mobile-modal-exempt: <razon>').
 * 2. Exige react-native-reanimated o AppModal en pantallas/features con UI condicional/dinámica
 *    (salvo '// motion-primitive-exempt: <razon>').
 */
function verifyMobileUiCompliance(projectDir, allModifiedFiles) {
  const issues = [];
  const modalExemptRe = /\/\/[ \t]*mobile-modal-exempt[ \t]*:[ \t]*\S+/i;
  const motionExemptRe = /\/\/[ \t]*motion-primitive-exempt[ \t]*:[ \t]*\S+/i;

  for (const rel of allModifiedFiles) {
    const norm = String(rel || "").replace(/\\/g, "/");
    if (!/\.(?:tsx|jsx)$/i.test(norm)) continue;
    if (/(?:\.test\.|\.spec\.|__tests__|\.demo\.)/i.test(norm)) continue;
    if (/AppModal\.(?:tsx|jsx)$/i.test(norm) || /(?:^|\/)components\/ui\//i.test(norm)) continue;
    if (!/(?:^|\/)(?:src\/)?(?:features|screens|app)\//i.test(norm)) continue;

    const abs = path.isAbsolute(rel) ? rel : path.join(projectDir, rel);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) continue;
    let src = "";
    try { src = fs.readFileSync(abs, "utf8"); } catch (_) { continue; }

    const cleanNoComments = stripCommentsAndStrings(src, { keepStrings: true });
    const modalImportMatch = cleanNoComments.match(/import\s*\{[^}]*\bModal(?:\s+as\s+([A-Za-z_$][\w$]*))?[^}]*\}\s*from\s*["']react-native["']/);
    const modalTagName = modalImportMatch ? (modalImportMatch[1] || "Modal") : null;
    if (modalTagName && new RegExp(`<${modalTagName}\\b`).test(cleanNoComments) && !modalExemptRe.test(src)) {
      issues.push({
        file: norm,
        detail: "[RN-MODAL-NATIVE-BLOCKED] Uso directo de <Modal> de react-native en pantalla/feature; usar <AppModal> (src/components/ui/AppModal.tsx) o justificar con '// mobile-modal-exempt: <razon>'."
      });
    }

    const hasConditionalOverlay = /\{[^{}]*&&\s*\(?\s*<(?:View|Pressable|ScrollView)\b/.test(cleanNoComments);
    if (hasConditionalOverlay && !motionExemptRe.test(src)) {
      const usesReanimatedOrModal =
        /react-native-reanimated|AppModal|Animated\.View/.test(cleanNoComments);
      if (!usesReanimatedOrModal) {
        issues.push({
          file: norm,
          detail: "[RN-MOTION-PRIMITIVES-REQUIRED] UI condicional/dinámica en React Native sin react-native-reanimated (Animated.View/FadeIn/LinearTransition) ni <AppModal>. Usá react-native-reanimated o justificá con '// motion-primitive-exempt: <razon>'."
        });
      }
    }
  }
  return issues;
}

/**
 * Regla determinista: exige tokens por rol (--primary-base, --secondary-base) al editar hojas base de estilos.
 */
function verifyDesignTokensCompliance(projectDir, allModifiedFiles) {
  const issues = [];
  const styleTargetRe = /(?:^|\/)(?:src\/)?(?:styles\/)?(?:tokens|globals|index)\.css$/i;
  const candidates = Array.from(allModifiedFiles).filter((f) => styleTargetRe.test(f.replace(/\\/g, "/")));
  if (candidates.length === 0) return issues;

  let projectHasTokens = false;
  for (const rel of candidates) {
    const abs = path.join(projectDir, rel);
    if (!fs.existsSync(abs)) continue;
    try {
      const css = fs.readFileSync(abs, "utf8");
      if (css.includes("--primary-base") && css.includes("--secondary-base")) {
        projectHasTokens = true;
      }
    } catch (_) {}
  }

  const tokensFallback = path.join(projectDir, "src", "styles", "tokens.css");
  const docsTokensFallback = path.join(projectDir, "docs", "tokens.css");
  for (const tp of [tokensFallback, docsTokensFallback]) {
    if (fs.existsSync(tp)) {
      try {
        const css = fs.readFileSync(tp, "utf8");
        if (css.includes("--primary-base") && css.includes("--secondary-base")) projectHasTokens = true;
      } catch (_) {}
    }
  }

  if (!projectHasTokens) {
    issues.push({
      file: candidates[0].replace(/\\/g, "/"),
      detail: "Faltan Design Tokens por rol obligatorios (--primary-base y --secondary-base) en hoja de estilos/tokens."
    });
  }
  return issues;
}

/**
 * Cerrojo determinista [DETERMINISM-AUDIT-REQUIRED]: exige auditoría cada vez que se modifican reglas o skills.
 */
function verifyRuleDeterminismAudit(projectDir, allModifiedFiles) {
  const issues = [];
  const ruleFileRe = /(?:^|\/)(?:GEMINI\.md|rules\/[^/]+\.md|preferences\/[^/]+\.md|skills\/[^/]+\/SKILL\.md)$/i;
  const touchedRules = Array.from(allModifiedFiles).filter((f) => ruleFileRe.test(f.replace(/\\/g, "/")));

  // Enforce GEMINI.md <= 6144 bytes deterministically
  for (const geminiRel of ["rules/GEMINI.md", "GEMINI.md"]) {
    const gPath = path.join(projectDir, geminiRel);
    if (fs.existsSync(gPath)) {
      try {
        const size = fs.statSync(gPath).size;
        if (size > 6144) {
          issues.push({
            code: "GEMINI-MD-TOO-LARGE",
            detail: `${geminiRel} pesa ${size} bytes (límite máximo: 6144 bytes / 6 KB). Mové reglas especializadas a preferences/<stack>.md o .verify-gate.json.`
          });
        }
      } catch (_) {}
    }
  }

  if (touchedRules.length === 0) return { triggered: issues.length > 0, issues };

  const candidates = [
    path.join(projectDir, "docs", "DECISIONS.md"),
    path.join(projectDir, "docs", "STATE.md")
  ];
  let combined = "";
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      try { combined += "\n" + fs.readFileSync(p, "utf8"); } catch (_) {}
    }
  }

  const idx = combined.lastIndexOf("[DETERMINISM-AUDIT]");
  if (idx === -1) {
    issues.push({
      code: "DETERMINISM-AUDIT-REQUIRED",
      detail: `Se modificaron reglas/skills (${touchedRules.slice(0, 3).join(", ")}) sin registro [DETERMINISM-AUDIT] en docs/DECISIONS.md o docs/STATE.md.`
    });
    return { triggered: true, issues };
  }

  const block = combined.slice(idx, idx + 1200);
  const typeMatch = block.match(/Tipo-Posible\s*:\s*(determinista-puro|hibrido-script-ia|solo-ia)/i);
  if (!typeMatch) {
    issues.push({
      code: "DETERMINISM-AUDIT-REQUIRED",
      detail: "El bloque [DETERMINISM-AUDIT] debe especificar 'Tipo-Posible: determinista-puro | hibrido-script-ia | solo-ia'."
    });
    return { triggered: true, issues };
  }

  const kind = typeMatch[1].toLowerCase();
  if (kind === "determinista-puro") {
    const hasScriptChange = Array.from(allModifiedFiles).some((f) =>
      /(?:^|\/)(?:scripts\/[^/]+\.(?:cjs|js|mjs|ps1|py)|\.verify-gate\.json)$/i.test(f.replace(/\\/g, "/"))
    );
    const hasImplField = /Implementaci[óo]n-Determinista\s*:\s*(?!N\/A\b)[^\n]{3,}/i.test(block);
    if (!hasScriptChange && !hasImplField) {
      issues.push({
        code: "DETERMINISM-AUDIT-REQUIRED",
        detail: "Regla clasificada como 'determinista-puro' debe implementarse en scripts/*.cjs o .verify-gate.json (no solo como texto)."
      });
    }
  }

  return { triggered: true, issues };
}

/**
 * Cerrojo determinista de Separación de Roles (Rule 4 GEMINI.md) en modo STRICT / --pr:
 *  - Exige .verify-audit-receipt.json (Independent Code Auditor) cuando >3 archivos de código o archivos críticos (auth/pagos/migraciones).
 *  - Exige .verify-qa-receipt.json (Independent QA Test Writer) + cobertura de nuevos módulos/migraciones.
 */
function computeCodeDiffHash(projectDir, modifiedCodeFiles) {
  const hash = require("crypto").createHash("sha256");
  const sorted = [...modifiedCodeFiles].sort();
  for (const rel of sorted) {
    hash.update(rel + "\0");
    const abs = path.join(projectDir, rel);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      hash.update(fs.readFileSync(abs));
    } else {
      hash.update("<deleted>");
    }
    hash.update("\0");
  }
  return hash.digest("hex");
}

function verifyIndependentAuditAndQaReceipts(projectDir, allModifiedFiles, strictness) {
  const issues = [];
  if (strictness === "basic") return { triggered: false, issues };

  const codeRe = /\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|sql)$/i;
  const testFileRe = /(\.test\.|\.spec\.|__tests__|\/tests?\/)/i;

  const modifiedCodeFiles = Array.from(allModifiedFiles)
    .map((f) => f.replace(/\\/g, "/"))
    .filter((norm) => codeRe.test(norm) && !norm.startsWith("docs/"));

  if (modifiedCodeFiles.length === 0) {
    return { triggered: false, issues };
  }

  const currentDiffHash = computeCodeDiffHash(projectDir, modifiedCodeFiles);

  let latestCodeMtimeMs = 0;
  let latestCodeFile = "";
  let latestNonTestMtimeMs = 0;
  let latestNonTestFile = "";
  for (const rel of modifiedCodeFiles) {
    const abs = path.join(projectDir, rel);
    if (fs.existsSync(abs)) {
      const st = fs.statSync(abs);
      if (st.mtimeMs > latestCodeMtimeMs) {
        latestCodeMtimeMs = st.mtimeMs;
        latestCodeFile = rel;
      }
      if (!testFileRe.test(rel) && st.mtimeMs > latestNonTestMtimeMs) {
        latestNonTestMtimeMs = st.mtimeMs;
        latestNonTestFile = rel;
      }
    }
  }

  const brainBaseDir = process.env.AGY_BRAIN_DIR || path.join(os.homedir(), ".gemini", "antigravity", "brain");
  const isRealBrainConv = (cid) => {
    const clean = String(cid || "").trim();
    if (!clean || clean.includes("/") || clean.includes("\\") || clean.includes("..")) return false;
    return fs.existsSync(path.join(brainBaseDir, clean));
  };

  // 1. Independent Code Auditor receipt (SIEMPRE obligatorio en cambios de código real)
  const auditCandidates = [
    path.join(projectDir, ".verify-audit-receipt.json"),
    path.join(projectDir, "docs", ".verify-audit-receipt.json")
  ];
  const auditPath = auditCandidates.find((p) => fs.existsSync(p));
  if (!auditPath) {
    issues.push({
      code: "INDEPENDENT-AUDIT-REQUIRED",
      detail: `Cambio de código (${modifiedCodeFiles.length} archivo(s), diffHash=${currentDiffHash.slice(0, 12)}) sin auditoría independiente. Lance subagente 'research' (Independent Code Auditor) y guarde .verify-audit-receipt.json (auditor, conversationId, builderConversationId, diffHash, cycle: 1..${MAX_AUDIT_CYCLES}, status: "APPROVED", verifiedAt, filesAudited).`
    });
  } else {
    try {
      const rec = JSON.parse(fs.readFileSync(auditPath, "utf8").replace(/^\uFEFF/, ""));
      const verifiedMs = Date.parse(rec.verifiedAt || "");
      const okStatus = /^(APPROVED|PASS)$/i.test(String(rec.status || ""));
      const okRole = typeof rec.auditor === "string" && rec.auditor.trim().length > 0 && !/^(self|builder)$/i.test(rec.auditor.trim());
      const auditConvId = String(rec.conversationId || rec.subagentId || "").trim();
      const builderConvId = String(rec.builderConversationId || "").trim();
      const okConv = auditConvId.length > 0;
      const okFiles = Array.isArray(rec.filesAudited) && rec.filesAudited.length > 0;
      const cycleNum = rec.cycle !== undefined ? Number(rec.cycle) : 1;

      if (!okStatus || !okRole || !okConv || !okFiles || Number.isNaN(verifiedMs) || rec.findingsResolved === false) {
        issues.push({
          code: "INDEPENDENT-AUDIT-REQUIRED",
          detail: `Recibo incompleto en ${path.relative(projectDir, auditPath)}: requiere auditor, conversationId, status="APPROVED", verifiedAt ISO y filesAudited.`
        });
      } else if (builderConvId && builderConvId === auditConvId) {
        issues.push({
          code: "AUDIT-SELF-APPROVAL-BLOCKED",
          detail: `Auto-aprobación bloqueada: conversationId (${auditConvId}) coincide con builderConversationId. El Auditor debe ser un subagente independiente.`
        });
      } else if (Number.isNaN(cycleNum) || cycleNum < 1 || cycleNum > MAX_AUDIT_CYCLES) {
        issues.push({
          code: "AUDIT-MAX-CYCLES-EXCEEDED",
          detail: `El ciclo de auditoría (${rec.cycle}) excede el máximo permitido (${MAX_AUDIT_CYCLES}). Detener iteración automática y escalar al usuario.`
        });
      } else if (!isRealBrainConv(auditConvId)) {
        issues.push({
          code: "INDEPENDENT-AUDIT-REQUIRED",
          detail: `[AUDIT-CONV-NOT-FOUND] El conversationId "${auditConvId}" de .verify-audit-receipt.json no existe en disco (${brainBaseDir}). Debe provenir de un subagente 'research' real.`
        });
      } else if (rec.diffHash && String(rec.diffHash).trim() !== currentDiffHash) {
        issues.push({
          code: "AUDIT-STALE",
          detail: `El diff de código cambió (esperado ${String(rec.diffHash).slice(0, 12)}, actual ${currentDiffHash.slice(0, 12)}). Re-ejecute Independent Code Auditor (ciclo ${Math.min(cycleNum + 1, MAX_AUDIT_CYCLES)}/${MAX_AUDIT_CYCLES}) y actualice .verify-audit-receipt.json.`
        });
      } else if (!rec.diffHash && latestNonTestMtimeMs > verifiedMs) {
        issues.push({
          code: "AUDIT-STALE",
          detail: `El archivo "${latestNonTestFile}" fue modificado después de la última auditoría (${rec.verifiedAt}). Re-ejecute Independent Code Auditor y actualice .verify-audit-receipt.json.`
        });
      } else if (strictness === "strict" && fs.existsSync(path.join(projectDir, "docs", "ARCHITECTURE_INDEX.json")) && (rec.duplicationChecked !== true || !Array.isArray(rec.existingAssetsConsulted) || rec.existingAssetsConsulted.length === 0)) {
        issues.push({
          code: "AUDIT-ARCH-CHECK-REQUIRED",
          detail: "En nivel STRICT con ARCHITECTURE_INDEX.json presente, .verify-audit-receipt.json debe incluir 'duplicationChecked': true y 'existingAssetsConsulted': [\"...\"] no vacío."
        });
      }
    } catch (err) {
      issues.push({
        code: "INDEPENDENT-AUDIT-REQUIRED",
        detail: `Recibo JSON inválido en ${path.relative(projectDir, auditPath)}: ${err.message}`
      });
    }
  }

  // 2. Independent QA Test Writer receipt (SIEMPRE obligatorio en cambios de código real)
  const qaCandidates = [
    path.join(projectDir, ".verify-qa-receipt.json"),
    path.join(projectDir, "docs", ".verify-qa-receipt.json")
  ];
  const qaPath = qaCandidates.find((p) => fs.existsSync(p));
  if (!qaPath) {
    issues.push({
      code: "QA-SEPARATION-REQUIRED",
      detail: `Cambio de código (${modifiedCodeFiles.length} archivo(s), diffHash=${currentDiffHash.slice(0, 12)}) sin evidencia de QA independiente (Builder != QA Test Writer). Delegue pruebas a subagente QA y guarde .verify-qa-receipt.json (qaWriter, conversationId, builderConversationId, diffHash, cycle: 1..${MAX_AUDIT_CYCLES}, status: "PASS", verifiedAt, testsAddedOrVerified).`
    });
  } else {
    try {
      const rec = JSON.parse(fs.readFileSync(qaPath, "utf8").replace(/^\uFEFF/, ""));
      const verifiedMs = Date.parse(rec.verifiedAt || "");
      const okStatus = /^(PASS|APPROVED)$/i.test(String(rec.status || ""));
      const okRole = typeof rec.qaWriter === "string" && rec.qaWriter.trim().length > 0 && !/^(self|builder)$/i.test(rec.qaWriter.trim());
      const qaConvId = String(rec.conversationId || rec.subagentId || "").trim();
      const builderConvId = String(rec.builderConversationId || "").trim();
      const okConv = qaConvId.length > 0;
      const okTests = Array.isArray(rec.testsAddedOrVerified) && rec.testsAddedOrVerified.length > 0;
      const cycleNum = rec.cycle !== undefined ? Number(rec.cycle) : 1;

      if (!okStatus || !okRole || !okConv || !okTests || Number.isNaN(verifiedMs)) {
        issues.push({
          code: "QA-SEPARATION-REQUIRED",
          detail: `Recibo incompleto en ${path.relative(projectDir, qaPath)}: requiere qaWriter, conversationId, status="PASS", verifiedAt ISO y testsAddedOrVerified.`
        });
      } else if (builderConvId && builderConvId === qaConvId) {
        issues.push({
          code: "QA-SELF-APPROVAL-BLOCKED",
          detail: `Auto-validación QA bloqueada: conversationId (${qaConvId}) coincide con builderConversationId.`
        });
      } else if (Number.isNaN(cycleNum) || cycleNum < 1 || cycleNum > MAX_AUDIT_CYCLES) {
        issues.push({
          code: "QA-MAX-CYCLES-EXCEEDED",
          detail: `El ciclo QA (${rec.cycle}) excede el máximo permitido (${MAX_AUDIT_CYCLES}). Detener iteración automática y escalar al usuario.`
        });
      } else if (!isRealBrainConv(qaConvId)) {
        issues.push({
          code: "QA-SEPARATION-REQUIRED",
          detail: `[QA-CONV-NOT-FOUND] El conversationId "${qaConvId}" de .verify-qa-receipt.json no existe en disco (${brainBaseDir}). Debe provenir de un subagente QA Test Writer real.`
        });
      } else if (rec.diffHash && String(rec.diffHash).trim() !== currentDiffHash) {
        issues.push({
          code: "QA-RECEIPT-STALE",
          detail: `El diff de código cambió (esperado ${String(rec.diffHash).slice(0, 12)}, actual ${currentDiffHash.slice(0, 12)}). Re-ejecute Independent QA Test Writer.`
        });
      } else if (!rec.diffHash && latestCodeMtimeMs > verifiedMs) {
        issues.push({
          code: "QA-RECEIPT-STALE",
          detail: `El archivo "${latestCodeFile}" fue modificado después de la última validación QA (${rec.verifiedAt}). Re-ejecute Independent QA Test Writer.`
        });
      }
    } catch (err) {
      issues.push({
        code: "QA-SEPARATION-REQUIRED",
        detail: `Recibo JSON inválido en ${path.relative(projectDir, qaPath)}: ${err.message}`
      });
    }
  }

  // 3. New logic modules / SQL migrations must have test coverage in the PR/branch
  const logicOrMigrationFiles = modifiedCodeFiles.filter((f) =>
    /\.sql$/i.test(f) || /(?:^|\/)(?:src\/)?(?:lib|utils|services|repositories|routes|engines)\/[^/]+\.(?:ts|js|mjs|cjs|py)$/i.test(f)
  ).filter((f) => !testFileRe.test(f));

  if (logicOrMigrationFiles.length > 0) {
    const touchedTests = modifiedCodeFiles.filter((f) => testFileRe.test(f));
    let receiptHasExistingTests = false;
    if (qaPath && fs.existsSync(qaPath)) {
      try {
        const rec = JSON.parse(fs.readFileSync(qaPath, "utf8").replace(/^\uFEFF/, ""));
        receiptHasExistingTests =
          Array.isArray(rec.testsAddedOrVerified) &&
          rec.testsAddedOrVerified.some((t) => fs.existsSync(path.join(projectDir, String(t))));
      } catch (_) {}
    }
    if (touchedTests.length === 0 && !receiptHasExistingTests) {
      issues.push({
        code: "QA-COVERAGE-REQUIRED",
        detail: `Se modificaron módulos/migraciones críticos (${logicOrMigrationFiles.slice(0, 3).join(", ")}) sin añadir ni actualizar pruebas reales en el cambio.`
      });
    }
  }

  return { triggered: true, issues };
}

/**
 * Phase 2 Deterministic Anti-Duplication Check [DUPLICATE-FEATURE-RISK].
 * Uses deterministic role-qualified naming (<Stem>-<role>.ext) congruent with scan-project-arch.cjs:
 *   - Button-buy.tsx vs Button-add-to-cart.tsx -> canonicalKeys differ -> PASS (zero false positives)
 *   - Button.tsx vs Button.tsx (bare stem) or Button-buy.tsx vs Button-buy.tsx -> FAIL immediately
 *   - New demo* file outside demo/ when index.demoAssets already exists -> FAIL immediately
 */
function verifyDuplicateFeatureRisk(projectDir, newlyAddedFiles, archIndex) {
  const issues = [];
  if (!archIndex || !newlyAddedFiles || newlyAddedFiles.length === 0) return issues;
  const scanner = loadArchScanner();
  if (!scanner) return issues;

  const codeRe = /\.(ts|tsx|js|jsx|mjs|cjs|vue|svelte|py|go|rs)$/i;
  const testRe = /(\.test\.|\.spec\.|__tests__|\/tests?\/)/i;
  const exemptRe = /(?:\/\/|#)[ \t]*arch-dup-exempt[ \t]*:[ \t]*\S+/i;

  const existingModules = archIndex.modules && typeof archIndex.modules === "object" ? Object.values(archIndex.modules) : [];
  const existingByCanonical = new Map();
  const existingByBareStem = new Map();
  for (const mod of existingModules) {
    if (!mod || !mod.path) continue;
    const modNorm = String(mod.path).replace(/\\/g, "/");
    if (!fs.existsSync(path.join(projectDir, modNorm))) continue;
    if (mod.canonicalKey) {
      if (!existingByCanonical.has(mod.canonicalKey)) existingByCanonical.set(mod.canonicalKey, []);
      existingByCanonical.get(mod.canonicalKey).push(modNorm);
    }
    if (mod.stem) {
      if (!existingByBareStem.has(mod.stem)) existingByBareStem.set(mod.stem, []);
      existingByBareStem.get(mod.stem).push(modNorm);
    }
  }

  const demoAssets = Array.isArray(archIndex.demoAssets) ? archIndex.demoAssets : [];
  const demoAssetSet = new Set(demoAssets.map((p) => String(p).replace(/\\/g, "/").toLowerCase()));

  for (const rel of newlyAddedFiles) {
    const norm = String(rel || "").replace(/\\/g, "/");
    if (!codeRe.test(norm) || testRe.test(norm) || norm.startsWith("docs/")) continue;
    const abs = path.join(projectDir, rel);
    if (!fs.existsSync(abs)) continue;
    let src = "";
    try {
      if (!fs.statSync(abs).isFile()) continue;
      src = fs.readFileSync(abs, "utf8");
    } catch (_) {
      continue;
    }
    if (exemptRe.test(src)) continue;

    // 1. Parallel demo tree / duplicate demo module check
    if (demoAssets.length > 0 && !demoAssetSet.has(norm.toLowerCase())) {
      const isNewDemoLike =
        isUnauthorizedDemoFileInSrc(norm) ||
        (/demo/i.test(path.posix.basename(norm)) && !isDemoModularFile(norm) && !isIsolatedDemoRouteFile(norm) && !isDemoToggleComponentFile(norm));
      if (isNewDemoLike) {
        issues.push({
          file: norm,
          detail: `[DUPLICATE-FEATURE-RISK] Ya existen activos demo (${demoAssets.slice(0, 3).join(", ")}). Reutilizá la demo existente en lugar de crear un módulo/árbol demo paralelo (o justificá con '// arch-dup-exempt: <razon>').`
        });
        continue;
      }
    }

    // 2. Role-qualified canonical name collision check
    const parsed = scanner.parseRoleQualifiedName(norm);
    const genericStems = new Set(["index", "main", "types", "utils", "constants", "config", "schema"]);
    if (!parsed.hasRoleSuffix && genericStems.has(parsed.stem)) continue;

    const existingSameCanonical = (existingByCanonical.get(parsed.canonicalKey) || []).filter(
      (p) => p.toLowerCase() !== norm.toLowerCase()
    );
    const existingSameBareStem = !parsed.hasRoleSuffix
      ? (existingByBareStem.get(parsed.stem) || []).filter((p) => p.toLowerCase() !== norm.toLowerCase())
      : [];

    const conflicts = existingSameCanonical.length > 0 ? existingSameCanonical : existingSameBareStem;
    if (conflicts.length > 0) {
      const suggested = scanner.suggestRoleQualifiedFilename(norm, [], [], src);
      issues.push({
        file: norm,
        detail: `[DUPLICATE-FEATURE-RISK] Colisión determinista con "${conflicts[0]}" (clave: "${parsed.canonicalKey}"). Reutilizá/extendé el módulo existente o diferenciá su función con el nombre determinista "${suggested}" (o '// arch-dup-exempt: <razon>').`
      });
    }
  }
  return issues;
}

/**
 * Enforces runtimeConstraints recorded by scan-project-arch.cjs in ARCHITECTURE_INDEX.json
 * (e.g., AWS Lambda / Cloudflare Workers => no persistent sockets; Vite SPA => no Node fs in src/).
 */
function verifyRuntimeConstraints(projectDir, allModifiedFiles, archIndex) {
  const issues = [];
  if (!archIndex || !Array.isArray(archIndex.runtimeConstraints) || archIndex.runtimeConstraints.length === 0) {
    return issues;
  }
  const exemptRe = /(?:\/\/|#)[ \t]*runtime-exempt[ \t]*:[ \t]*\S+/i;
  const testRe = /(\.test\.|\.spec\.|__tests__|\/tests?\/)/i;

  for (const constraint of archIndex.runtimeConstraints) {
    let fileRe;
    let forbidRe;
    try {
      fileRe = new RegExp(constraint.filePattern || ".*", "i");
      forbidRe = new RegExp(constraint.forbidPattern, "m");
    } catch (_) {
      continue;
    }
    for (const rel of allModifiedFiles) {
      const norm = String(rel || "").replace(/\\/g, "/");
      if (testRe.test(norm) || norm.startsWith("docs/") || !fileRe.test(norm)) continue;
      const abs = path.join(projectDir, rel);
      if (!fs.existsSync(abs)) continue;
      let src = "";
      try {
        if (!fs.statSync(abs).isFile() || fs.statSync(abs).size > 512 * 1024) continue;
        src = fs.readFileSync(abs, "utf8");
      } catch (_) {
        continue;
      }
      if (exemptRe.test(src)) continue;
      const clean = /\.py$/i.test(norm)
        ? src.replace(/"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|#[^\n]*/g, "")
        : stripCommentsAndStrings(src, { keepStrings: true });
      if (forbidRe.test(clean)) {
        issues.push({
          file: norm,
          code: "RUNTIME-CONSTRAINT-VIOLATION",
          detail: `[${constraint.id}] ${constraint.description}`
        });
      }
    }
  }
  return issues;
}

/**
 * Deterministic Supabase / Postgres RLS check for SQL migrations.
 */
function verifySupabaseRlsCompliance(projectDir, allModifiedFiles) {
  const issues = [];
  const rlsExemptRe = /--[ \t]*rls-exempt[ \t]*:[ \t]*\S+/i;
  for (const rel of allModifiedFiles) {
    const norm = String(rel || "").replace(/\\/g, "/");
    if (!/\.sql$/i.test(norm)) continue;
    const abs = path.join(projectDir, rel);
    if (!fs.existsSync(abs)) continue;
    let src = "";
    try {
      if (!fs.statSync(abs).isFile()) continue;
      src = fs.readFileSync(abs, "utf8");
    } catch (_) {
      continue;
    }
    if (rlsExemptRe.test(src)) continue;

    const stripped = src.replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
    const createdTables = [];
    for (const m of stripped.matchAll(/\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:(?:"?([a-zA-Z0-9_]+)"?\.)?"?([a-zA-Z0-9_]+)"?)/gi)) {
      createdTables.push({ schema: m[1] || "", name: m[2] });
    }
    for (const tbl of createdTables) {
      const schemaPrefix = tbl.schema ? `(?:"?${tbl.schema}"?\\.)` : `(?:(?:"?public"?\\.)?)`;
      const enableRe = new RegExp(`ALTER\\s+TABLE\\s+(?:ONLY\\s+)?${schemaPrefix}"?${tbl.name}"?\\s+ENABLE\\s+ROW\\s+LEVEL\\s+SECURITY`, "i");
      if (!enableRe.test(stripped)) {
        const displayName = tbl.schema ? `${tbl.schema}.${tbl.name}` : tbl.name;
        issues.push({
          file: norm,
          code: "RLS-MISSING",
          detail: `Tabla "${displayName}" creada sin 'ALTER TABLE ${displayName} ENABLE ROW LEVEL SECURITY;' en la misma migración (o '-- rls-exempt: <razon>').`
        });
      }
    }

    if (/\bCREATE\s+POLICY\b[^;]{0,300}\bON\s+(?:(?:"?public"?\.)?"?(?:profiles|users|accounts)"?)\b[^;]{0,200}\bFOR\s+(?:UPDATE|INSERT|ALL)\b[^;]{0,200}\b(?:USING|WITH\s+CHECK)\s*\(\s*true\s*\)/i.test(stripped)) {
      issues.push({
        file: norm,
        code: "RLS-ESCALATION-RISK",
        detail: "Política UPDATE/INSERT/ALL con '(true)' en tabla de usuarios/perfiles permite escalación de role/plan desde el cliente."
      });
    }
  }
  return issues;
}

/**
 * Deterministic Python safety check (python.md): eval/exec/pickle.loads/shell=True.
 */
function verifyPythonSafetyCompliance(projectDir, allModifiedFiles) {
  const issues = [];
  const testRe = /(?:^|\/)(?:tests?\/|test_[^/]+\.py$|[^/]+_test\.py$)/i;
  const exemptRe = /#[ \t]*py-safety-exempt[ \t]*:[ \t]*\S+/i;
  const rules = [
    { re: /(?<![.\w])(?:eval|exec)\s*\(/, msg: "Uso inseguro de eval()/exec() prohibido en Python (preferences/python.md)." },
    { re: /\bpickle\.loads?\s*\(/, msg: "pickle.load(s) es inseguro con entradas no confiables; usá json o validación estricta." },
    { re: /\bsubprocess\.(?:run|Popen|call|check_output|check_call)\s*\([\s\S]{0,400}\bshell\s*=\s*True/, msg: "subprocess con shell=True prohibido; pasá lista de argumentos sin shell." }
  ];

  for (const rel of allModifiedFiles) {
    const norm = String(rel || "").replace(/\\/g, "/");
    if (!/\.py$/i.test(norm) || testRe.test(norm)) continue;
    const abs = path.join(projectDir, rel);
    if (!fs.existsSync(abs)) continue;
    let src = "";
    try {
      if (!fs.statSync(abs).isFile()) continue;
      src = fs.readFileSync(abs, "utf8");
    } catch (_) {
      continue;
    }
    if (exemptRe.test(src)) continue;
    const strippedPy = src.replace(/"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|#[^\n]*/g, "");
    for (const r of rules) {
      if (r.re.test(strippedPy)) {
        issues.push({ file: norm, code: "PY-UNSAFE-CODE", detail: r.msg });
      }
    }
  }
  return issues;
}

/**
 * Deterministic 3D/WebGL GPU memory & frame-loop check (3d-webgl.md).
 */
function verifyThreeJsCompliance(projectDir, allModifiedFiles) {
  const issues = [];
  const testRe = /(\.test\.|\.spec\.|__tests__|\/tests?\/)/i;
  const gpuAllocRe = /\bnew\s+THREE\.(?:BufferGeometry|WebGLRenderTarget|ShaderMaterial|CanvasTexture)\s*\(/;
  const disposeExemptRe = /\/\/[ \t]*three-dispose-exempt[ \t]*:[ \t]*\S+/i;
  const frameExemptRe = /\/\/[ \t]*three-frame-exempt[ \t]*:[ \t]*\S+/i;

  for (const rel of allModifiedFiles) {
    const norm = String(rel || "").replace(/\\/g, "/");
    if (!/\.(?:ts|tsx|js|jsx|mjs)$/i.test(norm) || testRe.test(norm)) continue;
    const abs = path.join(projectDir, rel);
    if (!fs.existsSync(abs)) continue;
    let src = "";
    try {
      if (!fs.statSync(abs).isFile()) continue;
      src = fs.readFileSync(abs, "utf8");
    } catch (_) {
      continue;
    }
    if (!/\bthree\b|@react-three\/fiber/.test(src)) continue;
    const clean = stripCommentsAndStrings(src);

    if (gpuAllocRe.test(clean) && !/\.dispose\s*\(/.test(clean) && !disposeExemptRe.test(src)) {
      issues.push({
        file: norm,
        code: "THREE-GPU-LEAK",
        detail: "Recurso GPU de Three.js creado sin .dispose() en el archivo (preferences/3d-webgl.md)."
      });
    }

    if (!frameExemptRe.test(src)) {
      for (const m of clean.matchAll(/\buseFrame\s*\(/g)) {
        const braceIdx = clean.indexOf("{", m.index + m[0].length);
        const body = braceIdx !== -1 && braceIdx - (m.index + m[0].length) < 200
          ? extractBalancedBraces(clean, braceIdx)
          : clean.slice(m.index, m.index + 300);
        if (body && /(?<!\.)\bset[A-Z][a-zA-Z0-9]*\s*\(/.test(body)) {
          issues.push({
            file: norm,
            code: "THREE-FRAME-SETSTATE",
            detail: "Llamada a setState dentro de useFrame() provoca re-renders por frame (preferences/3d-webgl.md)."
          });
          break;
        }
      }
    }
  }
  return issues;
}

/**
 * Deterministic Firmware ISR stability check (firmware.md).
 */
function verifyFirmwareIsrCompliance(projectDir, allModifiedFiles) {
  const issues = [];
  const exemptRe = /\/\/[ \t]*fw-isr-exempt[ \t]*:[ \t]*\S+/i;
  const isrHeaderRe = /\b(?:IRAM_ATTR\s+[^;{]+\([^)]*\)|ISR\s*\([^)]*\))\s*\{/g;
  const blockingRe = /\b(?:delay|vTaskDelay|malloc|calloc)\s*\(|\bnew\s+[A-Za-z_]/;

  for (const rel of allModifiedFiles) {
    const norm = String(rel || "").replace(/\\/g, "/");
    if (!/\.(?:c|cpp|cc|ino|h|hpp)$/i.test(norm)) continue;
    const abs = path.join(projectDir, rel);
    if (!fs.existsSync(abs)) continue;
    let src = "";
    try {
      if (!fs.statSync(abs).isFile()) continue;
      src = fs.readFileSync(abs, "utf8");
    } catch (_) {
      continue;
    }
    if (exemptRe.test(src)) continue;
    const cleanC = stripCommentsAndStrings(src);
    for (const m of cleanC.matchAll(isrHeaderRe)) {
      const braceIdx = m.index + m[0].length - 1;
      const body = extractBalancedBraces(cleanC, braceIdx);
      if (body && blockingRe.test(body)) {
        issues.push({
          file: norm,
          code: "FW-ISR-BLOCKING",
          detail: "Llamada bloqueante o asignación dinámica (delay/vTaskDelay/malloc/new) dentro de ISR (preferences/firmware.md)."
        });
      }
    }
  }
  return issues;
}

function verifyCustomHardRules(projectDir, filesToCheck, customRules, projectConfig) {
  const issues = [];
  if (!Array.isArray(customRules) || customRules.length === 0) return issues;
  const demoModeEnabled = Boolean(projectConfig && projectConfig.demoMode && projectConfig.demoMode.enabled === true);
  const allowDemoInMain = Boolean(demoModeEnabled && projectConfig.demoMode.allowInMain === true);

  for (const rule of customRules) {
    if (!rule || typeof rule !== "object") continue;
    const id = String(rule.id || "CUSTOM-RULE");
    const description = String(rule.description || "Violación de regla dura del proyecto.");
    const severity = rule.severity === "warn" ? "warn" : "fail";

    let fileRegex = null;
    let ignoreRegex = null;
    let forbidRegex = null;
    let requireRegex = null;

    try {
      if (rule.filePattern) fileRegex = new RegExp(rule.filePattern, "i");
      if (rule.ignorePattern) ignoreRegex = new RegExp(rule.ignorePattern, "i");
      if (rule.forbidPattern) forbidRegex = new RegExp(rule.forbidPattern, rule.flags || "m");
      if (rule.requirePattern) requireRegex = new RegExp(rule.requirePattern, rule.flags || "m");
    } catch (e) {
      issues.push({ id, file: ".verify-gate.json", detail: `Regex inválida en regla ${id}: ${e.message}`, severity: "fail" });
      continue;
    }

    for (const relFile of filesToCheck) {
      const norm = relFile.replace(/\\/g, "/");
      if (norm === ".verify-gate.json" || norm.startsWith("docs/")) continue;
      if (demoModeEnabled && /datos-reales/i.test(id) && (isDemoModularFile(norm) || (allowDemoInMain && (isIsolatedDemoRouteFile(norm) || isDemoToggleComponentFile(norm))))) continue;
      if (fileRegex && !fileRegex.test(norm)) continue;
      if (ignoreRegex && ignoreRegex.test(norm)) continue;

      const fullPath = path.isAbsolute(relFile) ? relFile : path.join(projectDir, relFile);
      if (!fs.existsSync(fullPath)) continue;
      let stat;
      try {
        stat = fs.statSync(fullPath);
        if (!stat.isFile() || stat.size > 1024 * 1024) continue;
      } catch (_) {
        continue;
      }

      let content = "";
      try {
        content = fs.readFileSync(fullPath, "utf8");
      } catch (_) {
        continue;
      }

      if (forbidRegex && forbidRegex.test(content)) {
        issues.push({ id, file: norm, detail: description, severity });
      }
      if (requireRegex && !requireRegex.test(content)) {
        issues.push({ id, file: norm, detail: description, severity });
      }
    }
  }

  return issues;
}

/**
 * Audita archivos de interfaz (JSX/TSX/Vue/Svelte/HTML) para certificar el principio de
 * "Física Continua y Cero Teletransportación" de estados en la UI.
 */
function verifyUiPhysicsContinuity(projectDir, filesToCheck) {
  const issues = [];
  const nonVisual = new Set([
    "Fragment",
    "React.Fragment",
    "Head",
    "Script",
    "Slot",
    "Provider",
    "Consumer",
    "Context",
    "Suspense",
    "ErrorBoundary"
  ]);

  for (const relFile of filesToCheck) {
    if (!/\.(jsx|tsx|vue|svelte|html)$/i.test(relFile)) continue;
    const fullPath = path.isAbsolute(relFile) ? relFile : path.join(projectDir, relFile);
    if (!fs.existsSync(fullPath)) continue;

    let content = "";
    try {
      content = fs.readFileSync(fullPath, "utf8");
    } catch (_) {
      continue;
    }

    // Directiva de escape auditada: ui-physics-ignore: <justificación explícita >= 5 caracteres>
    if (/ui-physics-ignore/i.test(content)) {
      const justifiedMatch = content.match(/ui-physics-ignore\s*:\s*([^\r\n*\}]+)/i);
      const reasonText = justifiedMatch ? justifiedMatch[1].trim() : "";
      if (reasonText.length < 5) {
        issues.push({
          file: relFile,
          detail: "Directiva 'ui-physics-ignore' detectada sin justificación válida (use 'ui-physics-ignore: <motivo técnico>')."
        });
      }
      continue;
    }

    // 1. Botones e interactivos con estados reactivos sin clases de transición continua
    const btnStartRegex = /<(?:button|a|Link)\b/g;
    let match;
    while ((match = btnStartRegex.exec(content)) !== null) {
      let i = match.index + match[0].length;
      let braceDepth = 0;
      let quote = null;
      while (i < content.length) {
        const ch = content[i];
        if (quote) {
          if (ch === quote && content[i - 1] !== "\\") quote = null;
        } else if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === "{") {
          braceDepth++;
        } else if (ch === "}") {
          if (braceDepth > 0) braceDepth--;
        } else if (ch === ">" && braceDepth === 0) {
          break;
        }
        i++;
      }
      const attrs = content.slice(match.index + match[0].length, i);
      const classMatch = attrs.match(/class(?:Name)?\s*=\s*["']([^"']+)["']/);
      if (classMatch) {
        const cls = classMatch[1];
        const hasReactive = /(?:hover|active|focus):/.test(cls);
        const hasTransition = /(?:transition|duration-|whileHover|whileTap)/.test(attrs);
        if (hasReactive && !hasTransition) {
          issues.push({
            file: relFile,
            detail: `Botón/interactivo con estilos reactivos (hover/active) sin clases de transición continua (${content.slice(match.index, Math.min(i, match.index + 55))}...).`
          });
        }
      }
    }

    // 2. Elementos montados/desmontados condicionalmente sin AnimatePresence ni transición CSS
    const apRanges = [];
    if (content.includes("framer-motion") || content.includes("AnimatePresence")) {
      const apOpenRegex = /<AnimatePresence\b[^>]*>/g;
      const apCloseRegex = /<\/AnimatePresence>/g;
      let oMatch;
      while ((oMatch = apOpenRegex.exec(content)) !== null) {
        const startIdx = oMatch.index;
        apCloseRegex.lastIndex = startIdx;
        const cMatch = apCloseRegex.exec(content);
        if (cMatch) {
          apRanges.push({ start: startIdx, end: cMatch.index + cMatch[0].length });
        }
      }
    }

    const isInsideAnimatePresence = (idx) => apRanges.some((r) => idx >= r.start && idx <= r.end);

    // Check {cond && <Tag ...>}
    const condRegex = /\{(?:\s*[\w.!?:()]+\s*&&\s*)<([A-Za-z0-9_.-]+)\b/g;
    let m;
    while ((m = condRegex.exec(content)) !== null) {
      const tag = m[1];
      if (nonVisual.has(tag)) continue;
      if (!isInsideAnimatePresence(m.index)) {
        const snippet = content.slice(m.index, m.index + 200);
        const hasCssTransition = /(?:transition|duration-|opacity-)/.test(snippet);
        if (!hasCssTransition) {
          issues.push({
            file: relFile,
            detail: `Elemento visual montado/desmontado condicionalmente ({cond && <${tag} />}) sin <AnimatePresence> ni transición CSS (teletransportación en entrada/salida).`
          });
        }
      }
    }
  }

  return issues;
}


let globalTotalFailures = 0;

async function verifySingleProject(projectDir) {
  let totalFailures = 0;

  if (!fs.existsSync(projectDir) || !fs.statSync(projectDir).isDirectory()) {
    logFail(`El directorio de proyecto no existe o no es un directorio válido: ${projectDir}`);
    globalTotalFailures++;
    return;
  }

  // Load optional project-level .verify-gate.json
  const configPath = path.join(projectDir, ".verify-gate.json");
  let projectConfig = {};
  if (fs.existsSync(configPath)) {
    try {
      projectConfig = JSON.parse(fs.readFileSync(configPath, "utf8").replace(/^\uFEFF/, ""));
    } catch (e) {
      console.error(`[FAIL] Archivo .verify-gate.json corrupto en ${projectDir}: ${e.message}`);
      process.exit(1);
    }
  }

  // Validate projectConfig.level (basic | standard | strict; --pr/--ci always forces strict)
  let configLevel = "standard";
  if (projectConfig.level !== undefined && projectConfig.level !== null) {
    const rawCfgLevel = String(projectConfig.level).toLowerCase().trim();
    if (!VALID_LEVELS.has(rawCfgLevel)) {
      logFail(
        `Nivel de verificación inválido en .verify-gate.json ("${projectConfig.level}"). Valores permitidos: basic, standard, strict.`
      );
      process.exit(1);
    }
    configLevel = rawCfgLevel;
  }

  const strictness = options.prMode ? "strict" : (options.level || configLevel);

  // Fast helper mode: print SHA-256 diffHash of current modified code files and exit
  if (options.printDiffHash) {
    const probe = probeGitState(projectDir);
    const modSet = new Set();
    if (probe.state === "GIT_REPO") {
      const st = runGit(["-c", "core.quotepath=false", "status", "--porcelain", "-uall"], projectDir);
      if (st.success) {
        for (const l of st.output.split(/\r?\n/).filter(Boolean)) {
          const rawPart = l.slice(3).trim();
          const targetPart = rawPart.includes(" -> ") ? rawPart.split(" -> ").pop().trim() : rawPart;
          modSet.add(targetPart.replace(/^"(.*)"$/, "$1").replace(/\\/g, "/"));
        }
      }
    }
    const codeRe = /\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|sql)$/i;
    const modCode = Array.from(modSet).filter((f) => codeRe.test(f) && !f.startsWith("docs/"));
    console.log(computeCodeDiffHash(projectDir, modCode));
    return;
  }

  // Deterministic diff-state cache (avoids 5x redundant executions across pre-commit/pre-push/PR/Stop)
  const cryptoMod = require("crypto");
  const repoCacheKey = cryptoMod.createHash("sha256").update(canonicalizePath(projectDir, projectDir)).digest("hex").slice(0, 16);
  const gateCacheFile = path.join(os.tmpdir(), `agy-gate-cache-${repoCacheKey}.json`);
  let currentStateFingerprint = null;
  if (!options.noCache && !options.syncDocs) {
    const probePre = probeGitState(projectDir);
    if (probePre.state === "GIT_REPO") {
      const headSha = runGit(["rev-parse", "HEAD"], projectDir).output.trim();
      const statusOut = runGit(["-c", "core.quotepath=false", "status", "--porcelain", "-uall"], projectDir).output;
      const diffOut = runGit(["diff"], projectDir).output;
      const diffCached = runGit(["diff", "--cached"], projectDir).output;
      const fpHash = cryptoMod.createHash("sha256");
      fpHash.update(
        [
          strictness,
          String(options.prMode),
          String(options.stop),
          String(options.skipDrift),
          String(options.skipTests),
          String(options.quick),
          String(options.skipAndroidProbe),
          String(process.env.AGY_DISABLE_GITLEAKS || ""),
          String(process.env.AGY_SKIP_AUTOMERGE || ""),
          String(process.env.AGY_BRAIN_DIR || ""),
          headSha,
          statusOut,
          diffOut,
          diffCached
        ].join("\0")
      );
      // Include content/stat of untracked & modified files (and receipts/config) so edits always bust cache
      const extraTrackedPaths = [
        ".verify-gate.json",
        ".verify-audit-receipt.json",
        ".verify-qa-receipt.json",
        ".verify-e2e-receipt.json",
        ".verify-android-receipt.json",
        "docs/.verify-audit-receipt.json",
        "docs/.verify-qa-receipt.json",
        "docs/.verify-e2e-receipt.json",
        "docs/ACTIVE_SCOPE.json",
        ".scope.json"
      ];
      for (const line of statusOut.split(/\r?\n/).filter(Boolean)) {
        const rawPart = line.slice(3).trim();
        const rel = (rawPart.includes(" -> ") ? rawPart.split(" -> ").pop().trim() : rawPart).replace(/^"(.*)"$/, "$1");
        extraTrackedPaths.push(rel);
      }
      for (const rel of Array.from(new Set(extraTrackedPaths)).sort()) {
        const abs = path.join(projectDir, rel);
        if (fs.existsSync(abs)) {
          try {
            const st = fs.statSync(abs);
            if (st.isFile() && st.size <= 512 * 1024) {
              fpHash.update(rel + ":" + st.mtimeMs + ":" + st.size + ":");
              fpHash.update(fs.readFileSync(abs));
            } else {
              fpHash.update(rel + ":" + st.mtimeMs + ":" + st.size);
            }
          } catch (_) {}
        }
      }
      currentStateFingerprint = fpHash.digest("hex");
      if (fs.existsSync(gateCacheFile)) {
        try {
          const cached = JSON.parse(fs.readFileSync(gateCacheFile, "utf8"));
          if (
            cached &&
            cached.fingerprint === currentStateFingerprint &&
            cached.passed === true &&
            Date.now() - Number(cached.timestamp || 0) < GATE_CACHE_TTL_MS
          ) {
            console.log(`${colors.green}${colors.bold}✔ [VERDICT: GATE PASSED (cached)]${colors.reset} Estado verificado idéntico (${currentStateFingerprint.slice(0, 12)}) hace ${Math.round((Date.now() - cached.timestamp) / 1000)}s en ${projectDir}.`);
            return;
          }
        } catch (_) {}
      }
    }
  }

  console.log(`${colors.bold}${colors.cyan}====================================================${colors.reset}`);
  console.log(`${colors.bold}     ANTIGRAVITY 2.0 - VERIFICATION GATE v5.2.0     ${colors.reset}`);
  console.log(` Directiva: "Scripts decide done" | Nivel: ${strictness.toUpperCase()}`);
  console.log(` Directorio: ${projectDir}`);
  console.log(`${colors.bold}${colors.cyan}====================================================${colors.reset}`);

  // ---------------------------------------------------------------------------
  // GATE 0: Bypass Control & Audit Trail
  // ---------------------------------------------------------------------------
  if (options.skipDrift || options.skipTests || options.quick) {
    const usedFlags = [
      options.skipDrift ? "--skip-drift" : null,
      options.skipTests ? "--skip-tests" : null,
      options.quick ? "--quick" : null
    ].filter(Boolean);

    if (options.prMode || strictness === "strict") {
      logHeader("0. Control de Integridad de Entrega (--pr / --ci / strict)");
      logFail(
        `Se prohíbe el uso de flags de bypass (${usedFlags.join(", ")}) en modo "${strictness.toUpperCase()}" o entrega (--pr / --ci).`
      );
      process.exit(1);
    }

    const docsDir = path.join(projectDir, "docs");
    if (fs.existsSync(docsDir)) {
      const auditFile = path.join(docsDir, "GATE_AUDIT.log");
      const entry = `[${new Date().toISOString()}] BYPASS_FLAGS=${usedFlags.join(",")} LEVEL=${strictness} DIR=${projectDir}\n`;
      try {
        fs.appendFileSync(auditFile, entry, "utf8");
      } catch (_) {}
    }
  }

  // ---------------------------------------------------------------------------
  // GATE 1: Git Scenarios (3-State Probe), Gitleaks v8.30.1 & Deep Secret Scan
  // ---------------------------------------------------------------------------
  logHeader("1. Seguridad, Escenarios Git y Detección de Secretos");

  const gitProbe = probeGitState(projectDir);
  const isGit = gitProbe.state === "GIT_REPO";
  let baseBranch = options.baseBranch || projectConfig.baseBranch || null;
  const allModifiedFiles = new Set();
  const untrackedFiles = [];
  const newlyAddedFiles = [];

  if (gitProbe.state === "DETECTION_ERROR") {
    logFail(`[Error de Detección Git - Fail-Closed] No se pudo determinar el estado de Git: ${gitProbe.error}`);
    totalFailures++;
  } else if (gitProbe.state === "NON_GIT_DIR") {
    if (strictness === "strict" || projectConfig.requireGit === true) {
      logFail("[Nivel STRICT] El directorio no es un repositorio Git válido.");
      totalFailures++;
    } else {
      logWarn("El directorio actual no es un repositorio Git. Ejecutando escaneo completo de archivos locales.");
      for (const lf of listLocalFilesRecursive(projectDir)) {
        allModifiedFiles.add(lf);
        untrackedFiles.push(lf);
      }
    }
  } else {
    // Valid GIT_REPO
    if (!baseBranch) {
      const candidates = ["origin/dev", "dev", "origin/main", "main", "master"];
      const currentBranchRes = runGit(["rev-parse", "--abbrev-ref", "HEAD"], projectDir);
      const currentBranch = currentBranchRes.success ? currentBranchRes.output.trim() : "";

      for (const cand of candidates) {
        if (cand === currentBranch) continue;
        const verifyRef = runGit(["rev-parse", "--verify", "--quiet", cand], projectDir);
        if (verifyRef.success && verifyRef.output.trim()) {
          baseBranch = cand;
          break;
        }
      }
    }

    const statusRes = runGit(["-c", "core.quotepath=false", "status", "--porcelain", "-uall"], projectDir);
    const statusLines = statusRes.success ? statusRes.output.split(/\r?\n/).filter(Boolean) : [];

    for (const line of statusLines) {
      const status = line.slice(0, 2);
      const rawPart = line.slice(3).trim();
      const targetPart = rawPart.includes(" -> ") ? rawPart.split(" -> ").pop().trim() : rawPart;
      const rawFile = targetPart.replace(/^"(.*)"$/, "$1");
      allModifiedFiles.add(rawFile.replace(/\\/g, "/"));
      if (status === "??") {
        untrackedFiles.push(rawFile);
        newlyAddedFiles.push(rawFile.replace(/\\/g, "/"));
      } else if (status.includes("A")) {
        newlyAddedFiles.push(rawFile.replace(/\\/g, "/"));
      }
    }

    if (baseBranch) {
      const branchFilesRes = runGit(["diff", "--name-only", `${baseBranch}...HEAD`], projectDir);
      if (branchFilesRes.success && branchFilesRes.output.trim()) {
        for (const f of branchFilesRes.output.split(/\r?\n/).filter(Boolean)) {
          allModifiedFiles.add(f.trim().replace(/\\/g, "/"));
        }
      }
      const addedFilesRes = runGit(["diff", "--name-only", "--diff-filter=A", `${baseBranch}...HEAD`], projectDir);
      if (addedFilesRes.success && addedFilesRes.output.trim()) {
        const addedSet = new Set(newlyAddedFiles);
        for (const f of addedFilesRes.output.split(/\r?\n/).filter(Boolean)) {
          const normAdded = f.trim().replace(/\\/g, "/");
          if (!addedSet.has(normAdded)) {
            addedSet.add(normAdded);
            newlyAddedFiles.push(normAdded);
          }
        }
      }
    }
  }

  // 1.2 Forbidden sensitive files in working tree or branch
  const envFileMatches = Array.from(allModifiedFiles).filter((file) => {
    const base = path.basename(file);
    return (
      /^\.env(?:\.(?!example|sample|template).+)?$/i.test(base) ||
      /\.(?:pem|key|p12|pfx|keystore)$/i.test(base) ||
      /^service[_-]?account.*\.json$/i.test(base)
    );
  });

  if (envFileMatches.length > 0) {
    logFail(
      `Archivos de credenciales/entorno sensibles detectados sin ignorar:\n      ${envFileMatches.join("\n      ")}`
    );
    totalFailures++;
  } else {
    logPass("Ningún archivo .env, .pem, .key o service-account expuesto.");
  }

  // 1.2b Anti-Leak Determinista de Modo Demo Local (.demo-local / local-demo / switches en UI)
  const demoLeakFiles = Array.from(allModifiedFiles).filter((file) => {
    const norm = file.replace(/\\/g, "/");
    return /(?:^|\/)(\.demo-local|local-demo)(?:\/|$)/i.test(norm);
  });
  if (demoLeakFiles.length > 0) {
    logFail("[DEMO_LEAK_BLOCKED] Archivos del entorno demo local detectados en Git/staging (deben permanecer en .gitignore y nunca subirse):\n      " + demoLeakFiles.join("\n      "));
    totalFailures++;
  }

  // Capa 3 integrada: prohibir switches de demo, flags demo activos, archivos demo fuera de sandbox e imports demo* en código versionado de negocio/UI
  const demoModeCfg = projectConfig && typeof projectConfig.demoMode === "object" ? projectConfig.demoMode : null;
  const demoModeEnabled = Boolean(demoModeCfg && demoModeCfg.enabled === true);
  const allowDemoInMain = Boolean(demoModeEnabled && demoModeCfg.allowInMain === true);
  const demoCodeViolations = [];
  const demoExemptRe = /\/\/[ \t]*demo-exempt[ \t]*:[ \t]*\S+/i;
  const demoSwitchRegex = /\b(?:toggleDemo|isDemoMode(?:Active)?|DEMO_AUTO_LOGIN|setDemoMode|enableDemoMode)\b/;
  const demoFlagActiveRegex = /\bDEMO_AUTO_LOGIN\s*=\s*true\b|\b(?:EXPO_PUBLIC_LOCAL_DEMO|VITE_LOCAL_DEMO)\s*=\s*["']?(?:1|true)\b/;
  const demoImportInSrcRegex = /(?:from\s+|import\s+|require\s*\()\s*["'][^"']*(?:\.demo(?:\.(?:ts|tsx|js|jsx|mjs|cjs))?|(?:^|\/|@\/)(?:lib|utils|services|store|stores|context|contexts|hooks|helpers|adapters|data)\/demo[A-Za-z0-9._-]*|\.\.\/demo\/(?:DemoApp|main)(?:\.(?:ts|tsx|js|jsx))?)["']/i;
  for (const relFile of allModifiedFiles) {
    const norm = relFile.replace(/\\/g, "/");
    if (norm.startsWith("docs/") || norm === ".verify-gate.json" || norm.startsWith(".demo-local/") || norm.startsWith("local-demo/")) continue;
    if (demoModeEnabled && isDemoModularFile(norm)) continue;
    if (allowDemoInMain && (isIsolatedDemoRouteFile(norm) || isDemoToggleComponentFile(norm))) continue;
    if (!/\.(?:ts|tsx|js|jsx|mjs|cjs|vue|svelte)$/i.test(norm)) continue;
    if (/(?:\.test\.|\.spec\.|__tests__|verify-gate\.cjs$|pre-tool-guard\.cjs$|stop-gate-guard\.cjs$|test-ia-factory\.cjs$|scan-project-arch\.cjs$|install\.cjs$)/i.test(norm)) continue;
    const fullP = path.isAbsolute(relFile) ? relFile : path.join(projectDir, relFile);
    if (!fs.existsSync(fullP)) continue;
    try {
      const txt = fs.readFileSync(fullP, "utf8");
      if (demoExemptRe.test(txt)) continue;
      const codeOnly = stripCommentsAndStrings(txt);
      const codeNoComments = stripCommentsAndStrings(txt, { keepStrings: true });
      if (isUnauthorizedDemoFileInSrc(norm)) {
        demoCodeViolations.push(norm + " (DEMO-FILE-OUTSIDE-SANDBOX: archivo demo fuera de demo/, *.demo.* o src/routes/demo.tsx; movelo al sandbox aislado de demo o justificá con '// demo-exempt: <razon>')");
      } else if (demoSwitchRegex.test(codeOnly)) {
        demoCodeViolations.push(norm + " (NO-DEMO-SWITCH-IN-UI: referencia prohibida a switch/flag de demo (ej. isDemoMode/isDemoModeActive/toggleDemo) en código versionado; usá <DemoToggleLink /> + ruta aislada src/routes/demo.tsx con --allow-demo-in-main)");
      } else if (demoFlagActiveRegex.test(codeNoComments)) {
        demoCodeViolations.push(norm + " (NO-DEMO-FLAG-ACTIVE: flag de modo demo activado en código versionado)");
      } else if (norm.startsWith("src/") && !isDemoModularFile(norm) && demoImportInSrcRegex.test(codeNoComments)) {
        demoCodeViolations.push(norm + " (NO-DEMO-IMPORT-IN-SRC: importación de módulo demo prohibida en código de producción src/; mové el montaje a demo/DemoApp.tsx y cargalo lazy desde src/routes/demo.tsx)");
      }
    } catch (_) {}
  }
  if (demoCodeViolations.length > 0) {
    logFail("[DEMO_LEAK_BLOCKED] Código demo filtrado fuera de .demo-local/:\n      " + demoCodeViolations.join("\n      "));
    totalFailures++;
  }

  // 1.2c Anti-Leak Determinista de Estado Efímero de IA Factory (recibos, locks, logs nunca en Git)
  if (isGit) {
    try {
      const { isEphemeralFactoryFile } = require(path.join(__dirname, "ephemeral-state.cjs"));
      const stagedRes = runGit(["diff", "--cached", "--name-only", "--diff-filter=AM"], projectDir);
      const stagedDeletedRes = runGit(["diff", "--cached", "--name-only", "--diff-filter=D"], projectDir);
      const stagedDeletedSet = new Set(
        stagedDeletedRes.success
          ? stagedDeletedRes.output.split(/\r?\n/).filter(Boolean).map((f) => f.trim().replace(/\\/g, "/"))
          : []
      );
      const branchAddedRes = baseBranch
        ? runGit(["diff", "--name-only", "--diff-filter=A", `${baseBranch}...HEAD`], projectDir)
        : { success: false, output: "" };
      const committedCandidates = new Set([
        ...(stagedRes.success ? stagedRes.output.split(/\r?\n/).filter(Boolean) : []),
        ...(branchAddedRes.success
          ? branchAddedRes.output
              .split(/\r?\n/)
              .filter(Boolean)
              .map((f) => f.trim().replace(/\\/g, "/"))
              .filter((f) => !stagedDeletedSet.has(f))
          : [])
      ]);
      const ephLeaks = Array.from(committedCandidates)
        .map((f) => f.trim().replace(/\\/g, "/"))
        .filter((f) => isEphemeralFactoryFile(f));
      if (ephLeaks.length > 0) {
        logFail(
          "[EPHEMERAL-STATE-COMMITTED] Archivos efímeros de IA Factory en staging/rama (deben ir en .gitignore y nunca commitearse):\n      " +
            ephLeaks.join("\n      ") +
            "\n      Ejecutá `git rm --cached <archivo>` y `init-project-memory.cjs` (merge idempotente en .gitignore)."
        );
        totalFailures++;
      }
    } catch (_) {}
  }

  // 1.3 Gitleaks integration (Mandatory & Version-Pinned in strict mode)
  const gitleaksBin = resolveGitleaksBinary();
  const expectedGlVersion = projectConfig.gitleaksVersion || REQUIRED_GITLEAKS_VERSION;

  if (gitleaksBin) {
    try {
      const rawVerOut = execFileSync(gitleaksBin, ["version"], {
        cwd: projectDir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 10000,
        shell: false
      }).trim();
      const verMatch = rawVerOut.match(/(\d+\.\d+\.\d+)/);
      const detectedVer = verMatch ? verMatch[1] : rawVerOut;

      if (strictness === "strict" && detectedVer !== expectedGlVersion) {
        logFail(
          `[Nivel STRICT] Versión de Gitleaks no coincide con la versión certificada requerida (${expectedGlVersion}): detectada "${detectedVer}".`
        );
        totalFailures++;
      }

      const subCommands = isGit ? ["git", "dir"] : ["dir"];
      const glResults = await Promise.all(
        subCommands.map((subCmd) =>
          execFileAsync(gitleaksBin, [subCmd, ".", "--no-banner", "--redact"], {
            cwd: projectDir,
            timeout: 60000
          }).then((r) => ({ subCmd, ...r }))
        )
      );
      let glFailed = false;
      for (const gr of glResults) {
        if (!gr.success) {
          logFail(`Gitleaks (${gr.subCmd}) detectó secretos en el proyecto:\n${gr.output.substring(0, 600)}`);
          glFailed = true;
          totalFailures++;
        }
      }
      if (!glFailed) {
        logPass(`Gitleaks (v${detectedVer}) ejecutado (${subCommands.join(" + ")}) sin hallazgos.`);
      }
    } catch (err) {
      logFail(`Error al ejecutar Gitleaks: ${err.message}`);
      totalFailures++;
    }
  } else if (strictness === "strict") {
    logFail(
      `[Nivel STRICT] Gitleaks v${expectedGlVersion} es obligatorio en modo strict/PR pero no se encontró instalado.`
    );
    totalFailures++;
  } else {
    logWarn(`Gitleaks no detectado (opcional en modo ${strictness}, obligatorio en modo strict).`);
  }

  // 1.4 Built-in Multi-Scenario Secret Scanner (Streaming up to 25MB + Explicit Incomplete Coverage Fail)
  const secretPatterns = [
    { name: "Clave Privada PEM/SSH", regex: /-----BEGIN (?:RSA|EC|DSA|OPENSSH|PGP|PRIVATE) KEY-----/ },
    { name: "JWT / Supabase Key", regex: /\beyJhbGciOi[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
    {
      name: "Connection String con Credenciales",
      regex: /(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|rediss|amqp):\/\/[^:\s\/"']+:[^@\s\/"']+@[^\s"']+/i
    },
    { name: "OpenAI API Key", regex: /\b(?:sk-[a-zA-Z0-9]{32,}|sk-proj-[a-zA-Z0-9_\-]{20,})\b/ },
    { name: "Anthropic API Key", regex: /\bsk-ant-api[a-zA-Z0-9_\-]{20,}\b/ },
    { name: "Google Cloud / Firebase API Key", regex: /\bAIza[0-9A-Za-z\-_]{35}\b/ },
    {
      name: "AWS Access Key ID",
      regex: /\b(?:A3T[A-Z0-9]|AKIA|AGPA|AIDA|AROA|AIPA|ANPA|ANVA|ASIA)[A-Z0-9]{16}\b/
    },
    { name: "GitHub Token / PAT", regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{22,}\b/ },
    { name: "Stripe Secret/Restricted Key", regex: /\b(?:sk|rk)_(?:live|test)_[0-9a-zA-Z]{24,}\b/ },
    {
      name: "Slack Token / Webhook",
      regex: /\bxox[baprs]-[0-9a-zA-Z\-]{10,}\b|https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9]+/
    },
    { name: "SendGrid API Key", regex: /\bSG\.[a-zA-Z0-9_\-]{16,}\.[a-zA-Z0-9_\-]{16,}\b/ },
    { name: "Telegram Bot Token", regex: /\b[0-9]{8,10}:AA[A-Za-z0-9_-]{33}\b/ },
    {
      name: "Credencial/Secreto Hardcodeado",
      regex: /(?:api[_-]?key|secret[_-]?key|client[_-]?secret|access[_-]?token|auth[_-]?token|private[_-]?key|password|passwd|db[_-]?pass(?:word)?)\s*[:=]\s*(?:process\.env\.[A-Za-z0-9_]+\s*\|\|\s*)?["']([^"'\r\n]{8,})["']/i
    }
  ];

  let secretsFound = 0;
  const reportedLocations = new Set();

  function inspectLineForSecrets(sourceLabel, line) {
    if (/^\s*\{\s*name:\s*["'].*regex:\s*\//.test(line)) {
      return;
    }
    for (const pattern of secretPatterns) {
      const match = line.match(pattern.regex);
      if (match) {
        const matchedValue = match[1] || match[0];
        if (
          /^(?:dummy|placeholder|your[_-]|test[_-]|example|REPLACE_ME|<[^>]+>|\$\{[^}]+\}|xxx+|000+)/i.test(
            matchedValue.trim()
          )
        ) {
          continue;
        }
        const key = `${sourceLabel}:${pattern.name}`;
        if (!reportedLocations.has(key)) {
          reportedLocations.add(key);
          const redacted = line.trim().substring(0, 60).replace(/[A-Za-z0-9_\-]{10,}/g, "[REDACTED]");
          logFail(`Secreto detectado (${pattern.name}) en ${sourceLabel}: ${redacted}`);
          secretsFound++;
          totalFailures++;
        }
        break;
      }
    }
  }

  if (isGit) {
    const diffUnstaged = runGit(["diff"], projectDir).output || "";
    const diffStaged = runGit(["diff", "--cached"], projectDir).output || "";
    const diffBranch = baseBranch ? runGit(["diff", `${baseBranch}...HEAD`], projectDir).output || "" : "";

    for (const [sourceLabel, rawDiff] of [
      ["git diff (unstaged)", diffUnstaged],
      ["git diff --cached (staged)", diffStaged],
      [`git diff ${baseBranch || "base"}...HEAD (commits)`, diffBranch]
    ]) {
      if (!rawDiff.trim()) continue;
      let currentFile = "unknown";
      for (const line of rawDiff.split(/\r?\n/)) {
        if (line.startsWith("+++ b/")) {
          currentFile = line.slice(6).trim();
          continue;
        }
        if (line.startsWith("+") && !line.startsWith("+++")) {
          inspectLineForSecrets(`${sourceLabel} [${currentFile}]`, line.slice(1));
        }
      }
    }
  }

  const filesToRead = new Set(untrackedFiles);
  if (isGit && strictness === "strict") {
    const trackedRes = runGit(["ls-files"], projectDir);
    if (trackedRes.success) {
      for (const tf of trackedRes.output.split(/\r?\n/).filter(Boolean)) {
        filesToRead.add(tf.trim());
      }
    }
  }

  const maxScanBytes = (projectConfig.maxSecretScanMB || 25) * 1024 * 1024;
  for (const relFile of filesToRead) {
    const fullPath = path.join(projectDir, relFile);
    if (!fs.existsSync(fullPath)) continue;
    const labelPrefix = untrackedFiles.includes(relFile) ? "untracked" : "repo-file";
    const scanRes = scanFileLinesStreaming(fullPath, maxScanBytes, (line) => {
      inspectLineForSecrets(`${labelPrefix} [${relFile}]`, line);
    });

    if (!scanRes.scanned) {
      const msg = `[COBERTURA INCOMPLETA] El archivo "${relFile}" no pudo ser escaneado por el motor interno (${scanRes.reason}: ${scanRes.detail}).`;
      if (strictness === "strict") {
        logFail(`[Nivel STRICT] ${msg}`);
        totalFailures++;
      } else {
        logWarn(msg);
      }
    }
  }

  if (secretsFound === 0) {
    logPass(
      `Escaneo profundo limpio (${filesToRead.size} archivos inspeccionados${
        baseBranch ? `, diff vs ${baseBranch}` : ""
      }).`
    );
  }

  // 1.5 Deterministic Auto-Merge to dev Check (Stop Hook — auto-merge salvo conflictos con la rama base)
  if (options.stop && isGit && process.env.AGY_SKIP_AUTOMERGE !== "1") {
    const branchRes = runGit(["rev-parse", "--abbrev-ref", "HEAD"], projectDir);
    const curBranch = branchRes.success ? branchRes.output.trim() : "";
    const hasOriginDev = runGit(["rev-parse", "--verify", "origin/dev"], projectDir).success;
    const hasLocalDev = runGit(["rev-parse", "--verify", "dev"], projectDir).success;
    const devRef = hasOriginDev ? "origin/dev" : hasLocalDev ? "dev" : null;

    if (devRef && curBranch && !/^(dev|main|master|HEAD)$/i.test(curBranch)) {
      const aheadRes = runGit(["rev-list", "--count", `${devRef}..HEAD`], projectDir);
      const aheadCount = aheadRes.success ? parseInt(aheadRes.output.trim(), 10) || 0 : 0;
      if (aheadCount > 0) {
        // Check deterministically if merging curBranch into devRef would produce merge conflicts
        const mergeTreeRes = runGit(["merge-tree", "--write-tree", devRef, "HEAD"], projectDir);
        const hasMergeConflict = !mergeTreeRes.success && /CONFLICT/i.test(mergeTreeRes.output);
        if (hasMergeConflict) {
          logFail(
            `[MERGE-CONFLICT-RESOLVE-REQUIRED] La rama "${curBranch}" tiene conflictos reales contra "${devRef}". Traé ${devRef} (\`git fetch origin dev && git merge ${devRef}\`, sin --force ni rebase), resolvé los conflictos preservando cambios recientes de ${devRef}, re-verificá y completá el auto-merge hacia dev antes de entregar la respuesta.`
          );
          totalFailures++;
        } else {
          logFail(
            `[AUTO-MERGE-REQUIRED] La rama "${curBranch}" tiene ${aheadCount} commit(s) sin conflictos pendientes de merge en "${devRef}". Debe crear la PR hacia dev y ejecutar el auto-merge a dev (gh pr merge --merge --delete-branch) antes de entregar la respuesta.`
          );
          totalFailures++;
        }
      } else {
        logPass(`[Auto-Merge dev] Rama "${curBranch}" sin commits pendientes respecto a "${devRef}".`);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // GATE 2: Canonical Scope Control & Per-File Semantic Memory Anti-Drift
  // ---------------------------------------------------------------------------
  logHeader("2. Control de Alcance Canónico y Auditoría Semántica de Memoria (Anti-Drift)");

  const canonRoot = canonicalizePath(projectDir, projectDir);
  const scopeFiles = [
    path.join(projectDir, ".scope.json"),
    path.join(projectDir, "docs", "ACTIVE_SCOPE.json")
  ];

  for (const sf of scopeFiles) {
    if (fs.existsSync(sf)) {
      try {
        const scopeCfg = JSON.parse(fs.readFileSync(sf, "utf8").replace(/^\uFEFF/, ""));
        let scopeViolations = 0;

        for (const modFile of allModifiedFiles) {
          const canonTarget = canonicalizePath(modFile, projectDir);
          const relCanon = canonTarget.startsWith(canonRoot + "/")
            ? canonTarget.slice(canonRoot.length + 1)
            : canonTarget;

          // 1. Evaluate forbiddenPaths FIRST (even before docs/ exemptions!)
          let isForbidden = false;
          if (Array.isArray(scopeCfg.forbiddenPaths)) {
            for (const forbid of scopeCfg.forbiddenPaths) {
              const canonForbid = canonicalizePath(forbid.replace(/\/\*+$/, ""), projectDir);
              const relForbid = canonForbid.startsWith(canonRoot + "/")
                ? canonForbid.slice(canonRoot.length + 1)
                : canonForbid;
              if (relCanon === relForbid || relCanon.startsWith(relForbid + "/")) {
                logFail(`[Scope Control] Archivo modificado prohibido por ${path.basename(sf)}: ${modFile}`);
                scopeViolations++;
                totalFailures++;
                isForbidden = true;
                break;
              }
            }
          }
          if (isForbidden) continue;

          // 2. Allow standard memory documentation updates unless explicitly forbidden above
          if (/^docs\/(state|decisions|known_issues|components|project_context|gate_audit|architecture|architecture_index|feature_map)\./i.test(relCanon)) {
            continue;
          }

          // 3. Evaluate allowedPaths with canonical case-normalized paths
          if (Array.isArray(scopeCfg.allowedPaths) && scopeCfg.allowedPaths.length > 0) {
            const allowed = scopeCfg.allowedPaths.some((allow) => {
              const canonAllow = canonicalizePath(allow.replace(/\/\*+$/, ""), projectDir);
              const relAllow = canonAllow.startsWith(canonRoot + "/")
                ? canonAllow.slice(canonRoot.length + 1)
                : canonAllow;
              return relCanon === relAllow || relCanon.startsWith(relAllow + "/");
            });
            if (!allowed) {
              logFail(`[Scope Control] Archivo modificado fuera de allowedPaths (${path.basename(sf)}): ${modFile}`);
              scopeViolations++;
              totalFailures++;
            }
          }
        }

        if (scopeViolations === 0) {
          logPass(`Todos los archivos modificados respetan el alcance canónico de ${path.basename(sf)}.`);
        }
      } catch (e) {
        logFail(`Error leyendo archivo de alcance ${sf}: ${e.message}`);
        totalFailures++;
      }
    }
  }

  // 2.2 Semantic Memory Anti-Drift (Per-File Evaluation: ALL modified code files must be documented)
  let stackSync = { hasWeb: false, hasReact: false, has3D: false, hasSupabase: false, hasPostgres: false, hasMobile: false, hasReactNative: false, libs: [] };
  if (options.skipDrift) {
    stackSync = syncStackDirectives(projectDir, { writeFiles: false });
    logWarn("Auditoría de drift omitida por flag --skip-drift (registrado en GATE_AUDIT.log).");
  } else {
    const projectStatePath = path.join(projectDir, "docs", "STATE.md");
    const legacyProjectStatePath = path.join(projectDir, "docs", "PROJECT_STATE.md");
    const hasStateFile = fs.existsSync(projectStatePath);

    if (!hasStateFile) {
      const legacyHint = fs.existsSync(legacyProjectStatePath)
        ? " Se detectó docs/PROJECT_STATE.md legacy: ejecutá init-project-memory.cjs para migrarlo automáticamente a docs/STATE.md."
        : " Inicialice con init-project-memory.cjs.";
      if (strictness === "strict") {
        logFail(`Falta docs/STATE.md (obligatorio en nivel strict).${legacyHint}`);
        totalFailures++;
      } else {
        logWarn(`No se encontró docs/STATE.md.${legacyHint}`);
      }
    } else {
      const stateContent = fs.readFileSync(projectStatePath, "utf8");
      const isCompactState = true;

      const mandatorySections = isCompactState
        ? [
            { label: "Estado Actual", pattern: "Estado Actual" },
            { label: "Últimos Cambios", pattern: "(?:Últimos|Ultimos) Cambios" },
            { label: "Próximo Paso", pattern: "Pr(?:ó|o)ximo Paso" }
          ]
        : [
            { label: "Estado Actual", pattern: "Estado Actual" },
            { label: "Funcionalidades Terminadas", pattern: "Funcionalidades Terminadas" },
            { label: "Trabajo en Curso", pattern: "Trabajo en Curso" },
            { label: "Tareas Pendientes", pattern: "Tareas Pendientes" },
            { label: "Bloqueos", pattern: "Bloqueos" },
            { label: "Últimos Cambios Relevantes", pattern: "(?:Últimos|Ultimos|Ãšltimos) Cambios Relevantes" },
            { label: "Pruebas Ejecutadas y Resultados", pattern: "Pruebas Ejecutadas y Resultados" },
            { label: "Próximo Paso Recomendado", pattern: "Pr(?:ó|o|Ã³)ximo Paso Recomendado" }
          ];

      let structureOk = true;
      for (const sec of mandatorySections) {
        const secRegex = new RegExp(`##\\s*(?:\\d+\\.\\s*)?${sec.pattern}[\\s\\S]*?(?=\\n##\\s|$)`, "i");
        const match = stateContent.match(secRegex);
        if (!match) {
          logFail(`Falta la sección obligatoria "## ${sec.label}" en docs/STATE.md.`);
          structureOk = false;
          totalFailures++;
        } else {
          const body = match[0]
            .replace(/^##.*$/m, "")
            .replace(/<!--[\s\S]*?-->/g, "")
            .trim();
          if (body.length < 5 || /^\[.*\]$/.test(body)) {
            logFail(`La sección "## ${sec.label}" en docs/STATE.md está vacía o contiene solo un placeholder.`);
            structureOk = false;
            totalFailures++;
          }
        }
      }

      if (structureOk) {
        logPass("Estructura semántica de docs/STATE.md íntegra.");
      }

      if (isGit) {
        const codeExtensions = new Set([
          ".js", ".jsx", ".ts", ".tsx", ".cjs", ".mjs", ".py", ".sql", ".go", ".rs", ".java",
          ".c", ".cpp", ".h", ".hpp", ".cs", ".html", ".vue", ".svelte", ".php", ".rb"
        ]);

        const codeFilesChanged = Array.from(allModifiedFiles).filter((file) => {
          const ext = path.extname(file).toLowerCase();
          const base = path.basename(file).toLowerCase();
          if (codeExtensions.has(ext)) return true;
          if (
            base === "package.json" ||
            base === "tsconfig.json" ||
            base === "cmakelists.txt" ||
            base === "cargo.toml" ||
            base === "go.mod" ||
            base === "platformio.ini" ||
            ext === ".toml"
          ) {
            return true;
          }
          return false;
        });

        const isStateModifiedInGit = Array.from(allModifiedFiles).some((f) =>
          f.toLowerCase().endsWith("docs/state.md")
        );
        const todayStr = getLocalTodayIsoDate();
        const hasTodayDate = stateContent.includes(todayStr);

        if (codeFilesChanged.length > 0) {
          if (!isStateModifiedInGit) {
            logFail(
              `Se modificaron ${codeFilesChanged.length} archivo(s) de código (${codeFilesChanged
                .slice(0, 5)
                .join(", ")}), pero docs/STATE.md NO fue actualizado.`
            );
            totalFailures++;
          } else if (!hasTodayDate) {
            logFail(
              `docs/STATE.md fue tocado pero su fecha "Última actualización:" no corresponde a hoy (${todayStr}). Prohibido hacer ediciones superficiales.`
            );
            totalFailures++;
          } else {
            // P1 Fix: Evaluate EVERY modified code file individually (.filter() instead of .some())
            const visibleStateText = stateContent.replace(/<!--[\s\S]*?-->/g, "").toLowerCase();
            const exemptSet = new Set(
              Array.isArray(projectConfig.driftExemptFiles)
                ? projectConfig.driftExemptFiles.map((f) => String(f).replace(/\\/g, "/").toLowerCase())
                : []
            );

            const undocumentedFiles = codeFilesChanged.filter((cf) => {
              const normRel = cf.replace(/\\/g, "/").toLowerCase();
              if (exemptSet.has(normRel)) return false;
              const baseName = path.basename(cf).toLowerCase();
              const stem = path.basename(cf, path.extname(cf)).toLowerCase();
              return !(
                visibleStateText.includes(normRel) ||
                visibleStateText.includes(baseName) ||
                (stem.length >= 3 && visibleStateText.includes(stem))
              );
            });

            if (undocumentedFiles.length > 0) {
              logFail(
                `[Anti-Drift Semántico] docs/STATE.md debe documentar TODOS los módulos modificados. Faltan mencionar (${undocumentedFiles.length}/${codeFilesChanged.length}): ${undocumentedFiles.join(", ")}.`
              );
              totalFailures++;
            } else {
              logPass(
                `Sincronización Anti-Drift verificada: docs/STATE.md actualizado (${todayStr}) y documenta el 100% de los archivos modificados (${codeFilesChanged.length}/${codeFilesChanged.length}).`
              );
            }
          }
        } else {
          logPass("Sin cambios pendientes en código funcional sin documentar.");
        }
      }

      // 2.2.1 Blindaje determinista de docs/COMPONENTS.md
      if (isGit && !options.skipDrift) {
        const componentFilesChanged = Array.from(allModifiedFiles).filter((file) => {
          const norm = file.replace(/\\/g, "/").toLowerCase();
          return (
            (norm.startsWith("src/components/") || norm.startsWith("components/")) &&
            /\.(jsx?|tsx?|vue|svelte)$/i.test(norm)
          );
        });

        if (componentFilesChanged.length > 0) {
          const isComponentsDocModified = Array.from(allModifiedFiles).some((f) =>
            f.toLowerCase().endsWith("docs/components.md")
          );
          if (!isComponentsDocModified) {
            logFail(
              `[Anti-Drift Componentes] Se crearon o modificaron ${componentFilesChanged.length} componente(s) (${componentFilesChanged
                .slice(0, 3)
                .join(", ")}), pero docs/COMPONENTS.md NO fue actualizado en el mismo commit.`
            );
            totalFailures++;
          } else {
            logPass("Sincronización de componentes verificada: docs/COMPONENTS.md actualizado en el commit.");
          }
        }
      }

      // 2.3 Documentation-to-Code Path Drift & Read-Only Stack Detection (writes only with --sync-docs)
      stackSync = syncStackDirectives(projectDir, { writeFiles: options.syncDocs });
      const activeStacks = [];
      if (stackSync.hasWeb) activeStacks.push("Web");
      if (stackSync.has3D) activeStacks.push("3D/WebGL");
      if (stackSync.hasSupabase) activeStacks.push("Supabase");
      if (stackSync.hasPostgres) activeStacks.push("Postgres");
      if (stackSync.hasMobile) activeStacks.push("Mobile/PlayConsole");

      if (stackSync.synced) {
        logPass(`[Directivas de Stack] AGENTS.md sincronizado (${activeStacks.join(" + ") || "limpio"}).`);
      } else if (activeStacks.length > 0) {
        logPass(`[Directivas de Stack] Stack detectado (${activeStacks.join(" + ")}) en modo solo lectura.`);
      }


  const docsToAudit = [
        path.join(projectDir, "AGENTS.md"),
        path.join(projectDir, "docs", "PROJECT_CONTEXT.md"),
        path.join(projectDir, "docs", "COMPONENTS.md")
      ];
      const brokenPaths = [];
      for (const docFile of docsToAudit) {
        if (!fs.existsSync(docFile)) continue;
        const content = fs.readFileSync(docFile, "utf8");
        const lines = content.split(/\r?\n/);
        let inCodeBlock = false;
        let inExampleSection = false;
        for (const line of lines) {
          if (line.trim().startsWith("```")) {
            inCodeBlock = !inCodeBlock;
            continue;
          }
          if (inCodeBlock) continue;
          if (/^\*Ejemplo de registro/i.test(line.trim())) {
            inExampleSection = true;
            continue;
          }
          if (line.trim().startsWith("---") || line.trim().startsWith("## ")) {
            inExampleSection = false;
          }
          if (inExampleSection) continue;

          const matches = line.matchAll(/`((?:scripts|docs)\/[A-Za-z0-9_.\-\/]+\.[A-Za-z0-9]+)`/g);
          for (const m of matches) {
            const relRef = m[1];
            if (relRef.includes("<") || relRef.includes("*")) continue;
            if (/ACTIVE_SCOPE\.json|GATE_AUDIT\.log|GATE_BLOCKED\.lock/i.test(relRef)) continue;
            const candidatePath = path.join(projectDir, relRef);
            if (!fs.existsSync(candidatePath)) {
              brokenPaths.push(`${path.basename(docFile)} -> ${relRef}`);
            }
          }
        }
      }
      if (brokenPaths.length > 0) {
        logFail(`Rutas documentadas inexistentes en disco (Doc Drift): ${brokenPaths.join(", ")}`);
        totalFailures++;
      } else {
        logPass("Auditoría de rutas documentadas (Doc Drift): todas las referencias locales existen.");
      }
    }
  }

  // ---------------------------------------------------------------------------
  // GATE 3: Multi-Stack Technology Verification Profiles ("Scripts decide done")
  // ---------------------------------------------------------------------------
  logHeader("3. Perfiles de Verificación por Tecnología (Multi-Stack)");

  const detectedProfiles = [];
  let totalChecksExecuted = 0;
  let totalTestSuitesExecuted = 0;

  // --- PROFILE 1: Node.js / TypeScript ---
  const pkgPath = path.join(projectDir, "package.json");
  const tsconfigPath = path.join(projectDir, "tsconfig.json");
  if (fs.existsSync(pkgPath)) {
    detectedProfiles.push("node");
    let pkg = {};
    try {
      pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8").replace(/^\uFEFF/, ""));
    } catch (e) {
      logFail(`[node] Error al parsear package.json: ${e.message}`);
      totalFailures++;
    }
    const scripts = pkg.scripts || {};

    const nodeTasks = [];

    if (scripts.typecheck) {
      nodeTasks.push(async () => {
        totalChecksExecuted++;
        const res = await runCommandAsync("npm run typecheck", projectDir);
        if (res.success) logPass("[node] npm run typecheck: OK.");
        else {
          logFail(`[node] Fallo en npm run typecheck:\n${res.output.substring(0, 500)}`);
          totalFailures++;
        }
      });
    } else if (fs.existsSync(tsconfigPath)) {
      nodeTasks.push(async () => {
        totalChecksExecuted++;
        const res = await runCommandAsync("npx --no-install tsc --noEmit", projectDir);
        if (res.success) logPass("[node] tsc --noEmit: OK.");
        else {
          logFail(`[node] Errores de TypeScript (tsc --noEmit):\n${res.output.substring(0, 500)}`);
          totalFailures++;
        }
      });
    }

    if (scripts.lint) {
      nodeTasks.push(async () => {
        totalChecksExecuted++;
        const res = await runCommandAsync("npm run lint", projectDir);
        if (res.success) logPass("[node] npm run lint: OK.");
        else {
          logFail(`[node] Fallo en npm run lint:\n${res.output.substring(0, 500)}`);
          totalFailures++;
        }
      });
    }

    if (!options.skipTests && !options.quick && scripts.test && !scripts.test.includes("no test specified")) {
      nodeTasks.push(async () => {
        totalChecksExecuted++;
        const testCmd = scripts.test.includes("vitest") ? "npm test -- --run" : "npm test";
        const res = await runCommandAsync(testCmd, projectDir, { timeout: 240000 });
        if (!res.success) {
          logFail(`[node] Fallo en pruebas (npm test):\n${res.output.substring(0, 500)}`);
          totalFailures++;
        } else {
          const assertionCheck = verifyNodeTestExecution(projectDir, scripts.test, res.output);
          if (!assertionCheck.valid) {
            if (strictness === "strict" || (assertionCheck.isTautology && strictness !== "basic")) {
              logFail(`[node][Nivel ${strictness.toUpperCase()}] ${assertionCheck.reason}`);
              totalFailures++;
            } else {
              logWarn(`[node] ${assertionCheck.reason}`);
            }
          } else {
            totalTestSuitesExecuted++;
            logPass(`[node] Pruebas unitarias ejecutadas y verificadas (${assertionCheck.filesChecked} archivo(s) con aserciones reales).`);
          }
        }
      });
    }

    if (nodeTasks.length > 0) {
      await runParallelTasks(nodeTasks, 4);
    }

    if (!options.quick && scripts.build) {
      totalChecksExecuted++;
      const res = runCommand("npm run build", projectDir, { timeout: 300000 });
      if (res.success) logPass("[node] Compilación (npm run build): OK.");
      else {
        logFail(`[node] Fallo en compilación (npm run build):\n${res.output.substring(0, 500)}`);
        totalFailures++;
      }
    }
  }

  // --- PROFILES 2..7: Multi-Stack Concurrent Verification ---
  const extraProfileTasks = [];

  // --- PROFILE 2: Python ---
  const pyprojectPath = path.join(projectDir, "pyproject.toml");
  const pytestIniPath = path.join(projectDir, "pytest.ini");
  const reqTxtPath = path.join(projectDir, "requirements.txt");
  if (fs.existsSync(pyprojectPath) || fs.existsSync(pytestIniPath) || fs.existsSync(reqTxtPath)) {
    detectedProfiles.push("python");
    extraProfileTasks.push(async () => {
      const ruffRes = await runCommandAsync("ruff --version", projectDir, { silent: true });
      if (ruffRes.success) {
        totalChecksExecuted++;
        const lintRes = await runCommandAsync("ruff check .", projectDir);
        if (lintRes.success) logPass("[python] ruff check: OK.");
        else {
          logFail(`[python] Fallo en ruff check:\n${lintRes.output.substring(0, 500)}`);
          totalFailures++;
        }
      }

      if (!options.skipTests && !options.quick) {
        const hasTests =
          fs.existsSync(path.join(projectDir, "tests")) ||
          fs.existsSync(pytestIniPath) ||
          (fs.existsSync(pyprojectPath) && fs.readFileSync(pyprojectPath, "utf8").includes("pytest"));
        if (hasTests) {
          totalChecksExecuted++;
          const res = await runCommandAsync("python -m pytest -q", projectDir);
          const passedMatch = res.output.match(/\b([1-9]\d*)\s+passed\b/i);
          if (res.success && passedMatch && !/no tests ran/i.test(res.output)) {
            totalTestSuitesExecuted++;
            logPass(`[python] Suite pytest (${passedMatch[1]} passed): OK.`);
          } else {
            logFail(`[python] Fallo o 0 tests ejecutados en pytest:\n${res.output.substring(0, 500)}`);
            totalFailures++;
          }
        }
      }
    });
  }

  // --- PROFILE 3: ESP-IDF (Repex Firmware) & Embedded C/C++ ---
  const cmakePath = path.join(projectDir, "CMakeLists.txt");
  const sdkconfigPath = path.join(projectDir, "sdkconfig");
  const pioIniPath = path.join(projectDir, "platformio.ini");
  const isEspIdf =
    fs.existsSync(sdkconfigPath) ||
    (fs.existsSync(cmakePath) &&
      /project\.cmake|idf_component_register|ESP_PLATFORM/i.test(fs.readFileSync(cmakePath, "utf8")));

  if (isEspIdf) {
    detectedProfiles.push("esp-idf");
    extraProfileTasks.push(async () => {
      totalChecksExecuted++;
      const idfCheck = await runCommandAsync("idf.py --version", projectDir, { silent: true });
      if (idfCheck.success) {
        if (!options.quick) {
          const buildRes = await runCommandAsync("idf.py build", projectDir, { timeout: 600000 });
          if (buildRes.success) {
            logPass("[esp-idf] Compilación real de firmware (idf.py build): OK.");
          } else {
            logFail(`[esp-idf] Fallo compilando firmware (idf.py build):\n${buildRes.output.substring(0, 600)}`);
            totalFailures++;
          }
        } else {
          logPass(`[esp-idf] Toolchain ESP-IDF verificado (${idfCheck.output.trim()}).`);
        }
      } else {
        logFail(
          "[esp-idf] BLOCKED: Proyecto de firmware ESP-IDF detectado pero 'idf.py' no está disponible en el entorno. No se acepta un compilador genérico como sustituto del toolchain de Espressif."
        );
        totalFailures++;
      }
    });
  } else if (fs.existsSync(pioIniPath)) {
    detectedProfiles.push("embedded-cpp (PlatformIO)");
    extraProfileTasks.push(async () => {
      totalChecksExecuted++;
      if (!options.quick) {
        const pioRes = await runCommandAsync("pio run", projectDir, { timeout: 300000 });
        if (pioRes.success) logPass("[embedded-cpp] PlatformIO build (pio run): OK.");
        else {
          logFail(`[embedded-cpp] Fallo en pio run:\n${pioRes.output.substring(0, 500)}`);
          totalFailures++;
        }
      }
    });
  } else if (fs.existsSync(cmakePath)) {
    detectedProfiles.push("c-cpp (CMake)");
    extraProfileTasks.push(async () => {
      totalChecksExecuted++;
      if (fs.existsSync(path.join(projectDir, "build"))) {
        const cmakeRes = await runCommandAsync("cmake --build build", projectDir, { timeout: 300000 });
        if (cmakeRes.success) logPass("[c-cpp] cmake --build build: OK.");
        else {
          logFail(`[c-cpp] Fallo en cmake --build:\n${cmakeRes.output.substring(0, 500)}`);
          totalFailures++;
        }
      } else if (strictness === "strict") {
        logFail("[c-cpp] [Nivel STRICT] CMakeLists.txt detectado pero no existe directorio build/ para verificar compilación.");
        totalFailures++;
      } else {
        logWarn("[c-cpp] CMakeLists.txt detectado sin directorio build/ configurado.");
      }
    });
  }

  // --- PROFILE 4: Rust ---
  const cargoPath = path.join(projectDir, "Cargo.toml");
  if (fs.existsSync(cargoPath)) {
    detectedProfiles.push("rust");
    extraProfileTasks.push(async () => {
      totalChecksExecuted++;
      const checkRes = await runCommandAsync("cargo check", projectDir, { timeout: 300000 });
      if (checkRes.success) logPass("[rust] cargo check: OK.");
      else {
        logFail(`[rust] Fallo en cargo check:\n${checkRes.output.substring(0, 500)}`);
        totalFailures++;
      }
    });
    if (!options.skipTests && !options.quick) {
      extraProfileTasks.push(async () => {
        totalChecksExecuted++;
        const testRes = await runCommandAsync("cargo test", projectDir, { timeout: 300000 });
        const ranMatch = testRes.output.match(/running\s+([1-9]\d*)\s+test/i);
        if (testRes.success && ranMatch) {
          totalTestSuitesExecuted++;
          logPass(`[rust] cargo test (${ranMatch[1]} tests): OK.`);
        } else {
          logFail(`[rust] Fallo o 0 tests ejecutados en cargo test:\n${testRes.output.substring(0, 500)}`);
          totalFailures++;
        }
      });
    }
  }

  // --- PROFILE 5: Go ---
  const goModPath = path.join(projectDir, "go.mod");
  if (fs.existsSync(goModPath)) {
    detectedProfiles.push("go");
    extraProfileTasks.push(async () => {
      totalChecksExecuted++;
      const vetRes = await runCommandAsync("go vet ./...", projectDir);
      if (vetRes.success) logPass("[go] go vet ./...: OK.");
      else {
        logFail(`[go] Fallo en go vet:\n${vetRes.output.substring(0, 500)}`);
        totalFailures++;
      }
    });
    if (!options.skipTests && !options.quick) {
      extraProfileTasks.push(async () => {
        totalChecksExecuted++;
        const testRes = await runCommandAsync("go test -v ./...", projectDir);
        const hasRunEvidence = /===\s+RUN\s+|---\s+PASS:/i.test(testRes.output);
        if (testRes.success && hasRunEvidence) {
          totalTestSuitesExecuted++;
          logPass("[go] go test ./...: OK.");
        } else {
          logFail(`[go] Fallo o 0 tests ejecutados en go test:\n${testRes.output.substring(0, 500)}`);
          totalFailures++;
        }
      });
    }
  }

  // --- PROFILE 6: Java (Maven / Gradle) ---
  const pomPath = path.join(projectDir, "pom.xml");
  const gradlePath = path.join(projectDir, "build.gradle");
  const gradleKtsPath = path.join(projectDir, "build.gradle.kts");
  if (fs.existsSync(pomPath)) {
    detectedProfiles.push("java (Maven)");
    extraProfileTasks.push(async () => {
      totalChecksExecuted++;
      const mvnCmd = options.skipTests || options.quick ? "mvn test-compile -B" : "mvn test -B";
      const res = await runCommandAsync(mvnCmd, projectDir, { timeout: 300000 });
      if (res.success) {
        if (!options.skipTests && !options.quick) {
          const mvnTestsMatch = res.output.match(/Tests run:\s*([1-9]\d*)/i);
          if (mvnTestsMatch && !/No tests to run/i.test(res.output)) {
            totalTestSuitesExecuted++;
            logPass(`[java] ${mvnCmd} (${mvnTestsMatch[1]} tests): OK.`);
          } else {
            logFail(`[java] Maven finalizó con código 0 pero ejecutó 0 tests.`);
            totalFailures++;
          }
        } else {
          logPass(`[java] ${mvnCmd}: OK.`);
        }
      } else {
        logFail(`[java] Fallo en ${mvnCmd}:\n${res.output.substring(0, 500)}`);
        totalFailures++;
      }
    });
  } else if (fs.existsSync(gradlePath) || fs.existsSync(gradleKtsPath)) {
    detectedProfiles.push("java (Gradle)");
    extraProfileTasks.push(async () => {
      totalChecksExecuted++;
      const gradlew =
        process.platform === "win32" && fs.existsSync(path.join(projectDir, "gradlew.bat")) ? "gradlew.bat" : "gradle";
      const gradleCmd = options.skipTests || options.quick ? `${gradlew} compileJava` : `${gradlew} test --info`;
      const res = await runCommandAsync(gradleCmd, projectDir, { timeout: 300000 });
      if (res.success) {
        if (!options.skipTests && !options.quick) {
          // P1 Fix: Verify Gradle actually executed >= 1 test via XML reports or stdout
          let gradleTestsCount = 0;
          const xmlDir = path.join(projectDir, "build", "test-results", "test");
          if (fs.existsSync(xmlDir)) {
            for (const f of fs.readdirSync(xmlDir)) {
              if (f.endsWith(".xml")) {
                const xml = fs.readFileSync(path.join(xmlDir, f), "utf8");
                const m = xml.match(/\btests="(\d+)"/);
                if (m) gradleTestsCount += Number(m[1]);
              }
            }
          }
          const stdoutMatch = res.output.match(/([1-9]\d*)\s+tests?\s+completed/i);
          if (stdoutMatch) gradleTestsCount = Math.max(gradleTestsCount, Number(stdoutMatch[1]));

          const noSource = /:test\s+NO-SOURCE/i.test(res.output);
          if (gradleTestsCount > 0 && !noSource) {
            totalTestSuitesExecuted++;
            logPass(`[java] ${gradleCmd} (${gradleTestsCount} tests): OK.`);
          } else {
            logFail(`[java] Gradle finalizó con código 0 pero no ejecutó ninguna prueba real (tests=${gradleTestsCount}).`);
            totalFailures++;
          }
        } else {
          logPass(`[java] ${gradleCmd}: OK.`);
        }
      } else {
        logFail(`[java] Fallo en ${gradleCmd}:\n${res.output.substring(0, 500)}`);
        totalFailures++;
      }
    });
  }

  // --- PROFILE 7: PowerShell / Antigravity Acceptance Suite ---
  const acceptanceScript = path.join(projectDir, "scripts", "run-acceptance-tests.ps1");
  if (fs.existsSync(acceptanceScript) && !options.skipTests && !options.quick) {
    detectedProfiles.push("powershell-acceptance");
    extraProfileTasks.push(async () => {
      totalChecksExecuted++;
      const res = await runCommandAsync(
        `powershell -NoProfile -ExecutionPolicy Bypass -File "${acceptanceScript}"`,
        projectDir,
        { timeout: 120000 }
      );
      if (res.success && !/FAIL:/i.test(res.output) && /PASS/i.test(res.output)) {
        totalTestSuitesExecuted++;
        logPass("[powershell-acceptance] Suite run-acceptance-tests.ps1: OK.");
      } else {
        logFail(`[powershell-acceptance] Fallo en run-acceptance-tests.ps1:\n${res.output.substring(0, 500)}`);
        totalFailures++;
      }
    });
  }

  if (extraProfileTasks.length > 0) {
    await runParallelTasks(extraProfileTasks, 4);
  }

  // --- Custom Checks from .verify-gate.json ---
  if (Array.isArray(projectConfig.customChecks)) {
    for (const chk of projectConfig.customChecks) {
      if (!chk.command) continue;
      if (options.quick && chk.skipOnQuick) continue;
      totalChecksExecuted++;
      const isTrivialCustom = /^(?:echo\b|true\b|exit\s+0|node\s+-e\s+["']process\.exit\(0\)["'])/i.test(
        chk.command.trim()
      );
      const res = runCommand(chk.command, projectDir);
      if (res.success) {
        if (chk.isTest && !isTrivialCustom && res.output.trim().length > 0) {
          totalTestSuitesExecuted++;
        }
        logPass(`[custom:${chk.name || chk.command}] OK.`);
      } else {
        logFail(`[custom:${chk.name || chk.command}] Falló:\n${res.output.substring(0, 500)}`);
        totalFailures++;
      }
    }
  }


  // --- Cerrojo Determinista de Triaje OSS / GitHub MCP ---
  if (isGit && !options.skipDrift) {
    const ossAudit = verifyOssTriageCompliance(projectDir, allModifiedFiles, strictness, isGit);
    if (ossAudit.triggered) {
      if (ossAudit.issues.length > 0) {
        for (const iss of ossAudit.issues) {
          logFail("[" + iss.code + "] " + iss.detail);
          totalFailures++;
        }
      } else {
        logPass("[Triaje OSS / GitHub] Verificado (Nivel " + ossAudit.level + ") con fuente y licencia permitida documentadas.");
      }
    }
  }

  // --- Regla Determinista Anti-N+1 Postgres / Supabase ---
  if (stackSync.hasPostgres || stackSync.hasSupabase) {
    const n1Issues = verifyPostgresNPlusOneCompliance(projectDir, allModifiedFiles);
    if (n1Issues.length > 0) {
      for (const iss of n1Issues) {
        logFail(`[POSTGRES-N-PLUS-1] ${iss.file}:${iss.line}: ${iss.detail}`);
        totalFailures++;
      }
    } else if (allModifiedFiles.size > 0) {
      logPass("[Postgres Anti-N+1] Cero queries secuenciales en bucles for/while detectadas.");
    }
  }

  if (!stackSync.libs || (!stackSync.hasWeb && !stackSync.hasReact && !stackSync.has3D && !stackSync.hasMobile)) {
    stackSync = syncStackDirectives(projectDir, { writeFiles: options.syncDocs });
  }

  // --- Regla Determinista: Integridad de exports CommonJS en JS plano [JS-EXPORT-MISSING] ---
  const jsExportIssues = verifyJsRequireExports(projectDir, allModifiedFiles);
  if (jsExportIssues.length > 0) {
    for (const iss of jsExportIssues) {
      logFail(`${iss.file}: ${iss.detail}`);
      totalFailures++;
    }
  }

  // --- Regla Determinista: Diálogos Nativos y Primitivas Motion Obligatorias ---
  if (stackSync.hasWeb || stackSync.hasMobile) {
    const dialogIssues = verifyNativeDialogCompliance(projectDir, allModifiedFiles, stackSync);
    if (dialogIssues.length > 0) {
      for (const iss of dialogIssues) {
        logFail(`[NATIVE-DIALOG-BLOCKED] ${iss.file}:${iss.line}: ${iss.detail}`);
        totalFailures++;
      }
    }
  }

  if (stackSync.hasWeb && !stackSync.hasReactNative) {
    const tokenIssues = verifyDesignTokensCompliance(projectDir, allModifiedFiles);
    if (tokenIssues.length > 0) {
      for (const iss of tokenIssues) {
        logFail(`[DESIGN-TOKENS-MISSING] ${iss.file}: ${iss.detail}`);
        totalFailures++;
      }
    }

    const motionIssues = verifyReactMotionPrimitives(projectDir, allModifiedFiles, stackSync, projectConfig);
    if (motionIssues.length > 0) {
      for (const iss of motionIssues) {
        logFail(`${iss.file}: ${iss.detail}`);
        totalFailures++;
      }
    }

    const minimalismIssues = verifyUiMinimalismCompliance(projectDir, allModifiedFiles);
    if (minimalismIssues.length > 0) {
      for (const iss of minimalismIssues) {
        logFail(`${iss.file}: ${iss.detail}`);
        totalFailures++;
      }
    }
  }

  if (stackSync.hasReactNative) {
    const mobileUiIssues = verifyMobileUiCompliance(projectDir, allModifiedFiles);
    if (mobileUiIssues.length > 0) {
      for (const iss of mobileUiIssues) {
        logFail(`${iss.file}: ${iss.detail}`);
        totalFailures++;
      }
    }
  }

  // --- Regla Determinista: Co-evolución de Modo Demo Modular ---
  if (projectConfig && projectConfig.demoMode && projectConfig.demoMode.enabled === true) {
    const demoCoevIssues = verifyDemoCoevolutionCompliance(projectDir, allModifiedFiles, projectConfig);
    if (demoCoevIssues.length > 0) {
      for (const iss of demoCoevIssues) {
        logFail(`${iss.file}: ${iss.detail}`);
        totalFailures++;
      }
    } else if (allModifiedFiles.size > 0) {
      logPass("[Demo Co-evolution] Módulos demo sincronizados con features de datos de usuario.");
    }
  }

  // --- Fase 2 Determinista: Anti-Duplicación [DUPLICATE-FEATURE-RISK] y Restricciones de Runtime ---
  const archIndexForGate = loadArchitectureIndex(projectDir);
  if (archIndexForGate) {
    const dupIssues = verifyDuplicateFeatureRisk(projectDir, newlyAddedFiles, archIndexForGate);
    if (dupIssues.length > 0) {
      for (const iss of dupIssues) {
        logFail(`${iss.file}: ${iss.detail}`);
        totalFailures++;
      }
    } else if (newlyAddedFiles.length > 0) {
      logPass("[Anti-Duplicación] Sin colisiones de nombre-rol ni árboles demo paralelos.");
    }

    const runtimeIssues = verifyRuntimeConstraints(projectDir, allModifiedFiles, archIndexForGate);
    if (runtimeIssues.length > 0) {
      for (const iss of runtimeIssues) {
        logFail(`[${iss.code}] ${iss.file}: ${iss.detail}`);
        totalFailures++;
      }
    }
  }

  // --- Reglas Deterministas de Stack (Supabase RLS, Python safety, 3D WebGL, Firmware ISR) ---
  const rlsIssues = verifySupabaseRlsCompliance(projectDir, allModifiedFiles);
  for (const iss of rlsIssues) {
    logFail(`[${iss.code}] ${iss.file}: ${iss.detail}`);
    totalFailures++;
  }
  const pyIssues = verifyPythonSafetyCompliance(projectDir, allModifiedFiles);
  for (const iss of pyIssues) {
    logFail(`[${iss.code}] ${iss.file}: ${iss.detail}`);
    totalFailures++;
  }
  const threeIssues = verifyThreeJsCompliance(projectDir, allModifiedFiles);
  for (const iss of threeIssues) {
    logFail(`[${iss.code}] ${iss.file}: ${iss.detail}`);
    totalFailures++;
  }
  const fwIssues = verifyFirmwareIsrCompliance(projectDir, allModifiedFiles);
  for (const iss of fwIssues) {
    logFail(`[${iss.code}] ${iss.file}: ${iss.detail}`);
    totalFailures++;
  }

  // --- Cerrojo Determinista de Auditoría de Reglas [DETERMINISM-AUDIT] ---
  if (isGit && !options.skipDrift) {
    const detAudit = verifyRuleDeterminismAudit(projectDir, allModifiedFiles);
    if (detAudit.triggered) {
      if (detAudit.issues.length > 0) {
        for (const iss of detAudit.issues) {
          logFail(`[${iss.code}] ${iss.detail}`);
          totalFailures++;
        }
      } else {
        logPass("[Determinism Audit] Nueva/modificada regla auditada con [DETERMINISM-AUDIT].");
      }
    }
  }

  // --- Cerrojo Determinista de Auditoría Independiente y QA Separado (STRICT / --pr) ---
  if (isGit && !options.skipDrift) {
    const sepAudit = verifyIndependentAuditAndQaReceipts(projectDir, allModifiedFiles, strictness);
    if (sepAudit.triggered) {
      if (sepAudit.issues.length > 0) {
        for (const iss of sepAudit.issues) {
          logFail(`[${iss.code}] ${iss.detail}`);
          totalFailures++;
        }
      } else {
        logPass("[Separación de Roles STRICT] Independent Code Auditor + QA Test Writer verificados y vigentes.");
      }
    }
  }

  // --- Evaluación de Hard Constraints declarativas (.verify-gate.json -> customRules) ---
  if (Array.isArray(projectConfig.customRules) && projectConfig.customRules.length > 0) {
    const customIssues = verifyCustomHardRules(projectDir, Array.from(allModifiedFiles), projectConfig.customRules, projectConfig);
    const customFails = customIssues.filter((i) => i.severity !== "warn");
    const customWarns = customIssues.filter((i) => i.severity === "warn");

    for (const w of customWarns) {
      logWarn(`[Hard Constraint - ${w.id}] ${w.file}: ${w.detail}`);
    }
    if (customFails.length > 0) {
      for (const f of customFails) {
        logFail(`[Hard Constraint - ${f.id}] ${f.file}: ${f.detail}`);
        totalFailures++;
      }
    } else {
      logPass(`[Hard Constraints] ${projectConfig.customRules.length} regla(s) declarativa(s) de .verify-gate.json verificada(s) sin infracciones.`);
    }
  }

  const uiCandidates = Array.from(allModifiedFiles).filter((f) =>
    /\.(jsx|tsx|vue|svelte|html)$/i.test(f)
  );
  if (uiCandidates.length > 0 && projectConfig.enforceUiPhysicsRegex === true) {
    const uiIssues = verifyUiPhysicsContinuity(projectDir, uiCandidates);
    if (uiIssues.length > 0) {
      for (const issue of uiIssues) {
        logFail(`[Física de UI - Cero Teletransportación] ${issue.file}: ${issue.detail}`);
        totalFailures++;
      }
    } else {
      logPass(`[Física de UI] ${uiCandidates.length} archivo(s) de UI auditados: transiciones continuas y envoltura de estado verificadas.`);
    }
  }

  const uiRuntimeCandidates = Array.from(allModifiedFiles).filter((f) =>
    /\.(jsx|tsx|vue|svelte|css|scss|html)$/i.test(f)
  );
  const featureMapExists = fs.existsSync(path.join(projectDir, "docs", "FEATURE_MAP.md"));
  const shouldRequireUiE2e =
    strictness !== "basic" &&
    uiRuntimeCandidates.length > 0 &&
    (projectConfig.requireUiE2e === true || (strictness === "strict" && (featureMapExists || stackSync.hasReact)));

  if (shouldRequireUiE2e) {
    const pkgPath = path.join(projectDir, "package.json");
    let pkgScripts = {};
    if (fs.existsSync(pkgPath)) {
      try {
        pkgScripts = JSON.parse(fs.readFileSync(pkgPath, "utf8")).scripts || {};
      } catch (_) {}
    }

    const probeScript = path.join(__dirname, "ui-physics-probe.cjs");
    const distHtml = path.join(projectDir, "dist", "index.html");
    const cfgProbeTarget = projectConfig.uiEntryUrl
      ? ["--url", String(projectConfig.uiEntryUrl)]
      : projectConfig.uiTestFile && fs.existsSync(path.join(projectDir, String(projectConfig.uiTestFile)))
      ? ["--file", path.join(projectDir, String(projectConfig.uiTestFile))]
      : !pkgScripts["test:e2e"] && fs.existsSync(distHtml)
      ? ["--file", distHtml]
      : null;

    if (cfgProbeTarget && fs.existsSync(probeScript)) {
      try {
        const probeArgs = [probeScript, ...cfgProbeTarget, "--dir", projectDir, "--write-receipt"];
        if (projectConfig.uiMobileProbe === true) probeArgs.push("--mobile");
        const probeOut = execFileSync(process.execPath, probeArgs, {
          cwd: projectDir,
          encoding: "utf8",
          timeout: 60000,
          shell: false
        });
        logPass(`[UI Physics Runtime] ui-physics-probe.cjs superado (0 teleports, 0 superposiciones, 0 errores).\n${probeOut.split(/\r?\n/).slice(-3).join(" ")}`);
        totalTestSuitesExecuted++;
      } catch (probeErr) {
        const pOut = ((probeErr.stdout || "") + "\n" + (probeErr.stderr || "")).trim();
        logFail(`[UI Physics Runtime] ui-physics-probe.cjs detectó violaciones reales de física o consola:\n${pOut.slice(0, 800)}`);
        totalFailures++;
      }
    } else if (typeof pkgScripts["test:e2e"] === "string" && pkgScripts["test:e2e"].trim()) {
      const e2eCmd = process.platform === "win32" ? "npm.cmd" : "npm";
      const e2eRun = spawnSync(e2eCmd, ["run", "test:e2e"], {
        cwd: projectDir,
        encoding: "utf8",
        timeout: 180000,
        shell: process.platform === "win32"
      });
      if (e2eRun.status === 0) {
        logPass(`[UI Runtime E2E] Suite "npm run test:e2e" superada tras cambios en ${uiRuntimeCandidates.length} archivo(s) de UI.`);
        totalTestSuitesExecuted++;
      } else {
        logFail(`[UI Runtime E2E] "npm run test:e2e" falló (exit ${e2eRun.status}). Corrija las regresiones visuales/E2E antes de cerrar.`);
        totalFailures++;
      }
    } else {
      const receiptCandidates = [
        path.join(projectDir, ".verify-e2e-receipt.json"),
        path.join(projectDir, "docs", ".verify-e2e-receipt.json")
      ];
      const receiptPath = receiptCandidates.find((p) => fs.existsSync(p));
      if (!receiptPath) {
        logFail(
          `[UI Runtime E2E - Falta Evidencia] Se modificaron ${uiRuntimeCandidates.length} archivo(s) de UI (${uiRuntimeCandidates
            .slice(0, 4)
            .join(", ")}) sin verificación física runtime. Ejecute \`node ~/.gemini/config/scripts/ui-physics-probe.cjs --url <http://localhost:PORT> --dir "${projectDir}" --write-receipt\` (o configure uiEntryUrl/test:e2e).`
        );
        totalFailures++;
      } else {
        let receipt = null;
        try {
          receipt = JSON.parse(fs.readFileSync(receiptPath, "utf8").replace(/^\uFEFF/, ""));
        } catch (err) {
          logFail(`[UI Runtime E2E] Recibo inválido en ${path.relative(projectDir, receiptPath)}: ${err.message}`);
          totalFailures++;
        }
        if (receipt) {
          const verifiedMs = Date.parse(receipt.verifiedAt || "");
          let latestUiMtimeMs = 0;
          let latestUiFile = "";
          for (const relUi of uiRuntimeCandidates) {
            const absUi = path.join(projectDir, relUi);
            if (fs.existsSync(absUi)) {
              const st = fs.statSync(absUi);
              if (st.mtimeMs > latestUiMtimeMs) {
                latestUiMtimeMs = st.mtimeMs;
                latestUiFile = relUi;
              }
            }
          }
          const okStatus = String(receipt.status || "").toUpperCase() === "PASS" || receipt.passed === true;
          const okUrl = typeof receipt.url === "string" && /^https?:\/\//i.test(receipt.url.trim());
          const okConsole = Number(receipt.consoleErrors) === 0;
          const okRoutes = Array.isArray(receipt.routesChecked) && receipt.routesChecked.length > 0;
          const requireProbeSource = stackSync.hasReact || projectConfig.requirePhysicsProbe === true;
          const okProbeSource = !requireProbeSource || (
            receipt.generatedBy === "ui-physics-probe.cjs" &&
            Number(receipt.teleportViolations || 0) === 0 &&
            Number(receipt.exitOverlapViolations || 0) === 0 &&
            Number(receipt.exitMissingViolations || 0) === 0 &&
            Number(receipt.restartGlitchViolations || 0) === 0 &&
            Number(receipt.stallViolations || 0) === 0 &&
            Number(receipt.typewriterShiftViolations || 0) === 0 &&
            Number(receipt.persistenceViolations || 0) === 0
          );

          if (!okStatus || !okUrl || !okConsole || !okRoutes || Number.isNaN(verifiedMs)) {
            logFail(
              `[UI Runtime E2E] Recibo incompleto en ${path.relative(projectDir, receiptPath)}: requiere status="PASS", url http(s), verifiedAt ISO, consoleErrors=0 y routesChecked non-empty.`
            );
            totalFailures++;
          } else if (!okProbeSource) {
            logFail(
              `[UI Physics Runtime] El recibo E2E debe ser generado por ui-physics-probe.cjs (generatedBy="ui-physics-probe.cjs", 0 teleports, 0 superposiciones, 0 reinicios/stalls). Ejecute ui-physics-probe.cjs --write-receipt.`
            );
            totalFailures++;
          } else if (latestUiMtimeMs > verifiedMs) {
            logFail(
              `[UI-E2E-STALE] El archivo UI "${latestUiFile}" fue modificado después de la última verificación (${receipt.verifiedAt}). Re-ejecute ui-physics-probe.cjs y actualice ${path.relative(projectDir, receiptPath)}.`
            );
            totalFailures++;
          } else {
            logPass(
              `[UI Runtime E2E] Evidencia runtime vigente (${receipt.url}, ${receipt.routesChecked.length} ruta(s), 0 errores de consola).`
            );
            totalTestSuitesExecuted++;
          }
        }
      }
    }
  }

  // --- Android ADB Runtime Gate (solo proyectos Mobile al modificar pantallas UI; Opción 1 con --skip-android-probe) ---
  if (stackSync.hasMobile && !options.quick) {
    const mobileUiFiles = Array.from(allModifiedFiles).filter((f) => {
      const n = f.replace(/\\/g, "/");
      return /\.(tsx|jsx|kt|java)$/i.test(n) && !/(?:\.test\.|\.spec\.|__tests__|components\/ui\/AppModal\.tsx$)/i.test(n);
    });
    if (mobileUiFiles.length > 0) {
      if (options.skipAndroidProbe) {
        logWarn("[ANDROID-UI-PROBE-SKIPPED] Verificación runtime en celular omitida por --skip-android-probe (no se validó en dispositivo ADB).");
      } else {
        const androidReceiptPath = path.join(projectDir, ".verify-android-receipt.json");
        let latestMobMtime = 0;
        let latestMobFile = "";
        for (const mf of mobileUiFiles) {
          const fullMf = path.join(projectDir, mf);
          if (fs.existsSync(fullMf)) {
            const mt = fs.statSync(fullMf).mtimeMs;
            if (mt > latestMobMtime) {
              latestMobMtime = mt;
              latestMobFile = mf;
            }
          }
        }
        const readAndroidReceipt = () => {
          if (!fs.existsSync(androidReceiptPath)) return null;
          try {
            return JSON.parse(fs.readFileSync(androidReceiptPath, "utf8"));
          } catch (_) {
            return null;
          }
        };
        let aReceipt = readAndroidReceipt();
        const isFreshPass = (r) =>
          Boolean(
            r &&
              r.generatedBy === "android-ui-probe.cjs" &&
              r.status === "PASS" &&
              r.nativeAlertDialogDetected === false &&
              Date.parse(r.verifiedAt || "") >= latestMobMtime
          );

        if (!isFreshPass(aReceipt)) {
          const androidProbeScript = [
            path.join(__dirname, "android-ui-probe.cjs"),
            path.join(os.homedir(), ".gemini", "config", "scripts", "android-ui-probe.cjs")
          ].find((p) => fs.existsSync(p));
          if (androidProbeScript) {
            const probeRun = spawnSync(process.execPath, [androidProbeScript, "--dir", projectDir, "--write-receipt"], {
              encoding: "utf8",
              timeout: 25000
            });
            aReceipt = readAndroidReceipt();
            if (!isFreshPass(aReceipt)) {
              const reasonLine = (probeRun.stderr || probeRun.stdout || "").trim().split(/\r?\n/)[0] || "Dispositivo Android no disponible por ADB";
              logFail(
                `[ANDROID-UI-PROBE-REQUIRED] No se pudo completar la verificación runtime en celular por ADB (${reasonLine}). Conectá el celular por ADB y ejecutá android-ui-probe.cjs --write-receipt, o usá --skip-android-probe si estás sin dispositivo.`
              );
              totalFailures++;
            } else {
              logPass(
                `[Android ADB Runtime] Verificado en ${aReceipt.deviceSerial} (janky=${aReceipt.jankyPct}%, p95=${aReceipt.p95Ms}ms, 0 AlertDialog nativos).`
              );
              totalTestSuitesExecuted++;
            }
          } else {
            logFail(
              `[ANDROID-UI-PROBE-REQUIRED] Falta evidencia .verify-android-receipt.json vigente para "${latestMobFile}". Conectá el celular por ADB o pasá --skip-android-probe.`
            );
            totalFailures++;
          }
        } else {
          logPass(
            `[Android ADB Runtime] Evidencia vigente en ${aReceipt.deviceSerial} (janky=${aReceipt.jankyPct}%, p95=${aReceipt.p95Ms}ms, 0 AlertDialog nativos).`
          );
          totalTestSuitesExecuted++;
        }
      }
    }
  }

  if (detectedProfiles.length > 0) {
    console.log(`  ${colors.gray}Perfiles activos detectados: ${detectedProfiles.join(", ")}${colors.reset}`);
  } else {
    logWarn("Ningún perfil de compilación estándar detectado en la raíz.");
  }

  // Strict mode enforcement: require at least one real test suite if code profiles exist
  if (strictness === "strict" && detectedProfiles.length > 0 && totalTestSuitesExecuted === 0) {
    logFail(
      `[Nivel STRICT] El proyecto (${detectedProfiles.join(
        ", "
      )}) no ejecutó ninguna suite de pruebas reales con aserciones verificables. En nivel strict es obligatorio contar con tests reales.`
    );
    totalFailures++;
  }

  const docsDirForLock = path.join(projectDir, "docs");
  const strictLockFile = fs.existsSync(docsDirForLock)
    ? path.join(docsDirForLock, "GATE_STRICT_PENDING.lock")
    : path.join(os.tmpdir(), `agy-strict-${require("crypto").createHash("sha256").update(path.resolve(projectDir)).digest("hex").slice(0, 16)}.lock`);

  if (totalFailures === 0) {
    // Auto-refresh docs/ARCHITECTURE_INDEX.json after a green gate (never before duplicate check)
    if (fs.existsSync(path.join(projectDir, "docs", "ARCHITECTURE_INDEX.json"))) {
      try {
        const scanner = loadArchScanner();
        if (scanner && typeof scanner.scanProjectArchitecture === "function") {
          scanner.scanProjectArchitecture(projectDir, { dryRun: false, writeDocs: true });
        }
      } catch (_) {}
    }
    if (currentStateFingerprint) {
      try {
        fs.writeFileSync(
          gateCacheFile,
          JSON.stringify({ fingerprint: currentStateFingerprint, passed: true, timestamp: Date.now() }),
          "utf8"
        );
      } catch (_) {}
    }
    const lockFile = path.join(projectDir, "docs", "GATE_BLOCKED.lock");
    if (fs.existsSync(lockFile)) {
      try {
        fs.unlinkSync(lockFile);
      } catch (_) {}
    }
    if (strictness === "strict" && fs.existsSync(strictLockFile)) {
      try {
        fs.unlinkSync(strictLockFile);
      } catch (_) {}
    }
  } else if (strictness === "strict") {
    try {
      fs.writeFileSync(
        strictLockFile,
        `[${new Date().toISOString()}] STRICT GATE FAILED (${totalFailures} failures) in ${projectDir}\n`,
        "utf8"
      );
    } catch (_) {}
  }

  globalTotalFailures += totalFailures;
}

async function runMainGate() {
  const wsTasks = options.projectDirs.map((dir) => () => verifySingleProject(dir));
  await runParallelTasks(wsTasks, 4);

// -----------------------------------------------------------------------------
// SUMMARY & VERDICT
// -----------------------------------------------------------------------------
console.log(`\n${colors.bold}${colors.cyan}====================================================${colors.reset}`);
if (globalTotalFailures === 0) {
  console.log(
    `${colors.green}${colors.bold}✔ [VERDICT: GATE PASSED] Todas las comprobaciones en ${options.projectDirs.length} workspace(s) fueron superadas.${colors.reset}`
  );
  console.log(`Código verificado, libre de secretos y memoria documental sincronizada.`);
  console.log(`${colors.bold}${colors.cyan}====================================================${colors.reset}\n`);
  process.exit(0);
} else {
  console.log(
    `${colors.red}${colors.bold}✖ [VERDICT: GATE FAILED] Se detectaron ${globalTotalFailures} fallo(s) crítico(s).${colors.reset}`
  );
  console.log(
    `${colors.yellow}Regla innegociable: El agente NO puede declarar terminada la tarea, hacer commit ni abrir PR hasta resolver estos fallos.${colors.reset}`
  );
  console.log(`${colors.bold}${colors.cyan}====================================================${colors.reset}\n`);
  process.exit(1);
}
}

runMainGate().catch((err) => {
  console.error("[FAIL] Excepción fatal en verify-gate.cjs:", err.message);
  process.exit(1);
});
