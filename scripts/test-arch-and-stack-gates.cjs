#!/usr/bin/env node
/**
 * test-arch-and-stack-gates.cjs - Real Runtime QA Test Suite for IA Factory v5.3.0
 *
 * Exercises scan-project-arch.cjs, session-brief.cjs, and verify-gate.cjs against
 * real temporary Git repositories in os.tmpdir() using spawnSync (zero tautological
 * readFileSync source substring assertions).
 */

const { execFileSync, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const SCRIPTS_DIR = __dirname;
const SCAN_ARCH = path.join(SCRIPTS_DIR, "scan-project-arch.cjs");
const SESSION_BRIEF = path.join(SCRIPTS_DIR, "session-brief.cjs");
const VERIFY_GATE = path.join(SCRIPTS_DIR, "verify-gate.cjs");

let passed = 0;
let failed = 0;
const failures = [];

function assertTest(name, condition, detail = "") {
  if (condition) {
    console.log(`  [PASS] [RUNTIME-UNIT] ${name}`);
    passed++;
  } else {
    console.error(`  [FAIL] [RUNTIME-UNIT] ${name}${detail ? "\n    Detail: " + detail : ""}`);
    failed++;
    failures.push({ name, detail });
  }
}

function getLocalTodayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function makeStateMd(modulesText = "package.json, src/index.ts", extra = "") {
  const today = getLocalTodayIsoDate();
  return [
    "# Estado Vivo del Proyecto",
    "",
    `Última actualización: ${today}T12:00:00Z`,
    "",
    "## 1. Estado Actual",
    `Repositorio de prueba QA. Módulos: ${modulesText}.`,
    extra,
    "",
    "## 2. Pruebas",
    "- Suite QA en ejecución.",
    ""
  ].join("\n");
}

function writeFileRel(root, rel, content) {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, "utf8");
}

function initTempGitRepo(prefix, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  execFileSync("git", ["init", "-b", "dev"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["config", "user.name", "QA Runner"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["config", "user.email", "qa@example.com"], { cwd: dir, stdio: "ignore" });

  writeFileRel(dir, "AGENTS.md", "# Temp QA Repo\n");
  writeFileRel(dir, "docs/STATE.md", makeStateMd());
  writeFileRel(
    dir,
    ".verify-gate.json",
    JSON.stringify({ level: "standard", ...(opts.gateConfig || {}) }, null, 2)
  );
  if (opts.pkg !== false) {
    writeFileRel(
      dir,
      "package.json",
      JSON.stringify(
        opts.pkg || {
          name: "temp-qa-app",
          version: "1.0.0",
          scripts: { test: "node test.cjs" }
        },
        null,
        2
      )
    );
    writeFileRel(
      dir,
      "test.cjs",
      'const assert = require("assert");\nassert.strictEqual(1 + 1, 2);\nconsole.log("1 passing");\n'
    );
  }
  return dir;
}

function gitCommitAll(dir, msg = "chore: baseline") {
  execFileSync("git", ["add", "-A"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["commit", "-m", msg], { cwd: dir, stdio: "ignore" });
}

function runScript(scriptPath, argsList, cwd, extraEnv = {}) {
  const res = spawnSync(process.execPath, [scriptPath, ...argsList], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, AGY_DISABLE_GITLEAKS: "1", ...extraEnv },
    timeout: 120000
  });
  return {
    exitCode: res.status,
    stdout: res.stdout || "",
    stderr: res.stderr || "",
    output: (res.stdout || "") + "\n" + (res.stderr || "")
  };
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
}

console.log("====================================================================");
console.log("   QA TEST SUITE: scan-project-arch, session-brief & verify-gate    ");
console.log("====================================================================\n");

// =============================================================================
// 1. scan-project-arch.cjs
// =============================================================================
console.log("--- [Suite 1] scan-project-arch.cjs ---");

// 1a: spa-vite + supabase, layout dirs, demoAssets, demoMountedInRouter === false
{
  const repo = initTempGitRepo("agy-qa-scan-spa-", {
    pkg: {
      name: "gym-spa",
      version: "1.0.0",
      dependencies: {
        react: "^18.3.1",
        "react-dom": "^18.3.1",
        "@supabase/supabase-js": "^2.45.0"
      },
      devDependencies: { vite: "^5.4.0" },
      scripts: { test: "node test.cjs" }
    }
  });
  try {
    writeFileRel(repo, "index.html", "<!doctype html><html><body><div id='root'></div></body></html>");
    writeFileRel(repo, "vercel.json", JSON.stringify({ rewrites: [{ source: "/(.*)", destination: "/index.html" }] }, null, 2));
    writeFileRel(repo, "src/App.tsx", 'import { Route } from "react-router-dom";\nexport function App() { return <Route path="/" element={<div />} />; }\n');
    writeFileRel(repo, "src/pages/dashboard/Members.tsx", "export function Members() { return <div />; }\n");
    writeFileRel(repo, "src/store/useGymDataStore.ts", "import { create } from 'zustand';\nexport const useGymDataStore = create(() => ({}));\n");
    writeFileRel(repo, "src/lib/supabaseClient.ts", "export const supabase = {};\n");
    writeFileRel(repo, "src/context/AuthContext.tsx", "import { createContext } from 'react';\nexport const AuthContext = createContext(null);\n");
    writeFileRel(repo, "src/components/Button-buy.tsx", "export function ButtonBuy() { return <button>Buy</button>; }\n");
    writeFileRel(repo, "src/components/Card.tsx", "export function Card() { return <div />; }\n");
    writeFileRel(repo, "src/components/Badge.tsx", "export function Badge() { return <span />; }\n");
    writeFileRel(repo, "demo/DemoApp.tsx", "export function DemoApp() { return <div>Demo</div>; }\n");
    writeFileRel(repo, "src/routes/demo.tsx", "export default function DemoRoute() { return <div>Demo Route</div>; }\n");

    // Stale FEATURE_MAP.md referencing non-existent src/features/home/ and missing demo inventory
    writeFileRel(
      repo,
      "docs/FEATURE_MAP.md",
      "# Mapa de Funcionalidades\n\n| Feature | Ruta | Carpeta |\n| --- | --- | --- |\n| Inicio | `/` | `src/features/home/` |\n"
    );
    // Valid human COMPONENTS.md (more than 3 non-empty lines, no missing paths)
    const humanComponents = [
      "# Catálogo Humano de Componentes",
      "",
      "Mantener todos los botones con nombres semánticos claros.",
      "Reutilizar estilos compartidos del sistema de diseño.",
      "Consultar este documento antes de crear nuevos módulos UI."
    ].join("\n");
    writeFileRel(repo, "docs/COMPONENTS.md", humanComponents);

    const scanRes = runScript(SCAN_ARCH, ["--dir", repo], repo);
    assertTest("1a. scan-project-arch exits 0 on Vite SPA + Supabase repo", scanRes.exitCode === 0, scanRes.output);

    const idxPath = path.join(repo, "docs", "ARCHITECTURE_INDEX.json");
    assertTest("1b. ARCHITECTURE_INDEX.json is written", fs.existsSync(idxPath));
    const idx = readJson(idxPath);

    assertTest(
      "1c. Detects spa-vite and supabase runtimes",
      idx.runtimes.includes("spa-vite") && idx.runtimes.includes("supabase"),
      `runtimes=${JSON.stringify(idx.runtimes)}`
    );
    assertTest(
      "1d. Pure SPA vercel.json (rewrites only) is NOT classified as vercel-serverless",
      !idx.runtimes.includes("vercel-serverless"),
      `runtimes=${JSON.stringify(idx.runtimes)}`
    );
    const expectedDirs = ["pages", "store", "lib", "context", "components"];
    assertTest(
      "1e. Detects layout dirs (pages, store, lib, context, components)",
      expectedDirs.every((d) => idx.layout.includes(d)),
      `layout=${JSON.stringify(idx.layout)}`
    );
    assertTest(
      "1f. Detects demoAssets including demo/DemoApp.tsx and src/routes/demo.tsx",
      idx.demoAssets.includes("demo/DemoApp.tsx") && idx.demoAssets.includes("src/routes/demo.tsx"),
      `demoAssets=${JSON.stringify(idx.demoAssets)}`
    );
    assertTest(
      "1g. Sets demoMountedInRouter === false when src/App.tsx does not mount /demo",
      idx.demoMountedInRouter === false,
      `demoMountedInRouter=${idx.demoMountedInRouter}`
    );
    assertTest(
      "1h. Emits CLIENT-ONLY-NO-NODE-BUILTIN constraint for spa-vite",
      idx.runtimeConstraints.some((c) => c.id === "CLIENT-ONLY-NO-NODE-BUILTIN"),
      `constraints=${JSON.stringify(idx.runtimeConstraints)}`
    );

    const updatedFeatureMap = fs.readFileSync(path.join(repo, "docs", "FEATURE_MAP.md"), "utf8");
    assertTest(
      "1i. Replaces stale docs/FEATURE_MAP.md and logs [ARCH-DOC-REPLACED]",
      scanRes.stdout.includes("[ARCH-DOC-REPLACED] docs/FEATURE_MAP.md") &&
        !updatedFeatureMap.includes("src/features/home/") &&
        updatedFeatureMap.includes("demo/DemoApp.tsx") &&
        idx.docValidation["docs/FEATURE_MAP.md"].action === "replaced",
      `stdout=${scanRes.stdout}\nfeatureMap=${updatedFeatureMap}`
    );

    const updatedComponents = fs.readFileSync(path.join(repo, "docs", "COMPONENTS.md"), "utf8");
    assertTest(
      "1j. Keeps valid human docs/COMPONENTS.md text and appends <!-- arch-scan:start --> block",
      updatedComponents.includes("Mantener todos los botones con nombres semánticos claros.") &&
        updatedComponents.includes("<!-- arch-scan:start -->") &&
        updatedComponents.includes("<!-- arch-scan:end -->") &&
        updatedComponents.includes("Button-buy.tsx") &&
        idx.docValidation["docs/COMPONENTS.md"].action === "appended-verified-block",
      `docValidation=${JSON.stringify(idx.docValidation["docs/COMPONENTS.md"])}\ncomponents=${updatedComponents}`
    );

    // 2. session-brief.cjs with ARCHITECTURE_INDEX.json
    console.log("\n--- [Suite 2] session-brief.cjs ---");
    gitCommitAll(repo, "chore: spa baseline");
    const briefRes = runScript(SESSION_BRIEF, ["--dir", repo], repo);
    assertTest("2a. session-brief exits 0", briefRes.exitCode === 0, briefRes.output);
    assertTest(
      "2b. Prints Runtime:, Arch layout:, and Demo: lines from ARCHITECTURE_INDEX.json",
      /^Runtime:\s*.*spa-vite/m.test(briefRes.stdout) &&
        /^Arch layout:\s*.*pages/m.test(briefRes.stdout) &&
        /^Demo:\s*.*demo\/DemoApp\.tsx.*mountedInRouter=false/m.test(briefRes.stdout),
      briefRes.stdout
    );
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
}

// 1k: aws-lambda detection from serverless.yml
{
  const repo = initTempGitRepo("agy-qa-scan-sls-", {
    pkg: { name: "sls-api", version: "1.0.0", scripts: { test: "node test.cjs" } }
  });
  try {
    writeFileRel(repo, "serverless.yml", "service: my-api\nprovider:\n  name: aws\n  runtime: nodejs20.x\n");
    writeFileRel(repo, "src/fn.js", "module.exports.ping = async () => ({ statusCode: 200 });\n");
    const scanRes = runScript(SCAN_ARCH, ["--dir", repo, "--json"], repo);
    assertTest("1k. scan-project-arch exits 0 on serverless.yml repo", scanRes.exitCode === 0, scanRes.output);
    const idx = JSON.parse(scanRes.stdout);
    assertTest(
      "1l. Detects aws-lambda from serverless.yml and emits NO-PERSISTENT-SOCKETS",
      idx.runtimes.includes("aws-lambda") && idx.runtimeConstraints.some((c) => c.id === "NO-PERSISTENT-SOCKETS"),
      JSON.stringify({ runtimes: idx.runtimes, constraints: idx.runtimeConstraints })
    );
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
}

// 1m: aws-lambda detection from exports.handler
{
  const repo = initTempGitRepo("agy-qa-scan-handler-", {
    pkg: { name: "lambda-fn", version: "1.0.0", scripts: { test: "node test.cjs" } }
  });
  try {
    writeFileRel(repo, "handler.js", "exports.handler = async (event) => ({ statusCode: 200, body: 'ok' });\n");
    const scanRes = runScript(SCAN_ARCH, ["--dir", repo, "--json"], repo);
    assertTest("1m. scan-project-arch exits 0 on exports.handler repo", scanRes.exitCode === 0, scanRes.output);
    const idx = JSON.parse(scanRes.stdout);
    assertTest(
      "1n. Detects aws-lambda from exports.handler and emits NO-PERSISTENT-SOCKETS",
      idx.runtimes.includes("aws-lambda") && idx.runtimeConstraints.some((c) => c.id === "NO-PERSISTENT-SOCKETS"),
      JSON.stringify({ runtimes: idx.runtimes, constraints: idx.runtimeConstraints })
    );
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
}

// =============================================================================
// 3. verify-gate.cjs: Demo Anti-Leak, Co-evolution & Exemptions
// =============================================================================
console.log("\n--- [Suite 3] verify-gate.cjs: Demo Mode Gates ---");

{
  const repo = initTempGitRepo("agy-qa-demo-leak-", {
    pkg: {
      name: "demo-leak-app",
      version: "1.0.0",
      dependencies: { react: "^18.3.1", "react-dom": "^18.3.1" },
      devDependencies: { vite: "^5.4.0" },
      scripts: { test: "node test.cjs" }
    }
  });
  try {
    writeFileRel(repo, "src/index.ts", "export const app = true;\n");
    gitCommitAll(repo);

    // 3a: isDemoModeActive()
    writeFileRel(repo, "src/pages/Home.tsx", "export function Home() { return isDemoModeActive() ? 'demo' : 'real'; }\n");
    let res = runScript(VERIFY_GATE, ["--dir", repo, "--level", "standard", "--skip-drift", "--skip-tests"], repo);
    assertTest(
      "3a. Blocks [DEMO_LEAK_BLOCKED] on isDemoModeActive()",
      res.exitCode !== 0 && res.output.includes("[DEMO_LEAK_BLOCKED]") && res.output.includes("NO-DEMO-SWITCH-IN-UI"),
      res.output
    );
    fs.unlinkSync(path.join(repo, "src/pages/Home.tsx"));

    // 3b: src/lib/demoOfflineDb.ts (DEMO-FILE-OUTSIDE-SANDBOX)
    writeFileRel(repo, "src/lib/demoOfflineDb.ts", "export const db = {};\n");
    res = runScript(VERIFY_GATE, ["--dir", repo, "--level", "standard", "--skip-drift", "--skip-tests"], repo);
    assertTest(
      "3b. Blocks [DEMO_LEAK_BLOCKED] DEMO-FILE-OUTSIDE-SANDBOX on src/lib/demoOfflineDb.ts",
      res.exitCode !== 0 && res.output.includes("[DEMO_LEAK_BLOCKED]") && res.output.includes("DEMO-FILE-OUTSIDE-SANDBOX"),
      res.output
    );
    fs.unlinkSync(path.join(repo, "src/lib/demoOfflineDb.ts"));

    // 3c: importing @/lib/demoMode from src/context/AuthContext.tsx
    writeFileRel(
      repo,
      "src/context/AuthContext.tsx",
      'import { mode } from "@/lib/demoMode";\nexport const AuthContext = mode;\n'
    );
    res = runScript(VERIFY_GATE, ["--dir", repo, "--level", "standard", "--skip-drift", "--skip-tests"], repo);
    assertTest(
      "3c. Blocks [DEMO_LEAK_BLOCKED] NO-DEMO-IMPORT-IN-SRC on importing @/lib/demoMode in AuthContext.tsx",
      res.exitCode !== 0 && res.output.includes("[DEMO_LEAK_BLOCKED]") && res.output.includes("NO-DEMO-IMPORT-IN-SRC"),
      res.output
    );
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
}

// 3d & 3e: [DEMO-COEVOLUTION-REQUIRED] using ARCHITECTURE_INDEX.json layout dirs
{
  const repo = initTempGitRepo("agy-qa-demo-coev-", {
    gateConfig: { demoMode: { enabled: true, allowInMain: true } },
    pkg: {
      name: "coev-app",
      version: "1.0.0",
      dependencies: { react: "^18.3.1", "react-dom": "^18.3.1", "@supabase/supabase-js": "^2.45.0" },
      devDependencies: { vite: "^5.4.0" },
      scripts: { test: "node test.cjs" }
    }
  });
  try {
    writeFileRel(repo, "src/pages/dashboard/Members.tsx", "export function Members() { return null; }\n");
    writeFileRel(repo, "src/store/useGymDataStore.ts", "export const useGymDataStore = () => ({});\n");
    runScript(SCAN_ARCH, ["--dir", repo], repo);
    gitCommitAll(repo);

    // Modify Members.tsx with supabase.from call without demo module
    writeFileRel(
      repo,
      "src/pages/dashboard/Members.tsx",
      "import { supabase } from '../lib/supabase';\nexport async function Members() { return supabase.from('members').select('*'); }\n"
    );
    let res = runScript(VERIFY_GATE, ["--dir", repo, "--level", "standard", "--skip-drift", "--skip-tests"], repo);
    assertTest(
      "3d. Detects [DEMO-COEVOLUTION-REQUIRED] on src/pages/dashboard/Members.tsx",
      res.exitCode !== 0 && res.output.includes("[DEMO-COEVOLUTION-REQUIRED]") && res.output.includes("Members.tsx"),
      res.output
    );

    // Reset Members.tsx and modify useGymDataStore.ts with localStorage
    execFileSync("git", ["checkout", "--", "src/pages/dashboard/Members.tsx"], { cwd: repo, stdio: "ignore" });
    writeFileRel(
      repo,
      "src/store/useGymDataStore.ts",
      "export function loadGym() { return localStorage.getItem('gym_data'); }\n"
    );
    res = runScript(VERIFY_GATE, ["--dir", repo, "--level", "standard", "--skip-drift", "--skip-tests"], repo);
    assertTest(
      "3e. Detects [DEMO-COEVOLUTION-REQUIRED] on src/store/useGymDataStore.ts",
      res.exitCode !== 0 && res.output.includes("[DEMO-COEVOLUTION-REQUIRED]") && res.output.includes("useGymDataStore.ts"),
      res.output
    );
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
}

// 3f: Exempt src/routes/demo.tsx and src/components/DemoToggleLink.tsx from datos-reales customRules
{
  const repo = initTempGitRepo("agy-qa-demo-exempt-", {
    gateConfig: {
      demoMode: { enabled: true, allowInMain: true },
      customRules: [
        {
          id: "datos-reales-no-mock",
          filePattern: "^src/.*\\.(ts|tsx)$",
          forbidPattern: "MOCK_DATA",
          description: "No mock data in production UI"
        }
      ]
    },
    pkg: {
      name: "exempt-app",
      version: "1.0.0",
      dependencies: { react: "^18.3.1", "react-dom": "^18.3.1" },
      devDependencies: { vite: "^5.4.0" },
      scripts: { test: "node test.cjs" }
    }
  });
  try {
    writeFileRel(repo, "src/index.ts", "export const ok = true;\n");
    gitCommitAll(repo);

    writeFileRel(
      repo,
      "src/routes/demo.tsx",
      "export default function DemoRoute() { const data = MOCK_DATA; return <div>{data}</div>; }\n"
    );
    writeFileRel(
      repo,
      "src/components/DemoToggleLink.tsx",
      "export function DemoToggleLink() { const flag = MOCK_DATA; return <a href='/demo'>{flag}</a>; }\n"
    );
    let res = runScript(VERIFY_GATE, ["--dir", repo, "--level", "standard", "--skip-drift", "--skip-tests"], repo);
    assertTest(
      "3f. Exempts src/routes/demo.tsx and src/components/DemoToggleLink.tsx from datos-reales customRules",
      res.exitCode === 0 && !res.output.includes("datos-reales-no-mock"),
      res.output
    );

    // Control check: non-exempt file MUST trigger datos-reales-no-mock
    writeFileRel(
      repo,
      "src/pages/RealPage.tsx",
      "export function RealPage() { return <div>{MOCK_DATA}</div>; }\n"
    );
    res = runScript(VERIFY_GATE, ["--dir", repo, "--level", "standard", "--skip-drift", "--skip-tests"], repo);
    assertTest(
      "3f-control. Non-exempt src/pages/RealPage.tsx STILL fails datos-reales-no-mock",
      res.exitCode !== 0 && res.output.includes("datos-reales-no-mock") && res.output.includes("RealPage.tsx"),
      res.output
    );
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
}

// =============================================================================
// 4. Anti-Duplication Phase 2 [DUPLICATE-FEATURE-RISK]
// =============================================================================
console.log("\n--- [Suite 4] Anti-Duplication Phase 2 [DUPLICATE-FEATURE-RISK] ---");

{
  const repo = initTempGitRepo("agy-qa-antidup-", {
    pkg: {
      name: "antidup-app",
      version: "1.0.0",
      dependencies: { react: "^18.3.1", "react-dom": "^18.3.1" },
      devDependencies: { vite: "^5.4.0" },
      scripts: { test: "node test.cjs" }
    }
  });
  try {
    writeFileRel(repo, "src/components/Button-buy.tsx", "export function ButtonBuy() { return <button>Buy</button>; }\n");
    writeFileRel(repo, "demo/DemoApp.tsx", "export function DemoApp() { return <div>Demo</div>; }\n");
    runScript(SCAN_ARCH, ["--dir", repo], repo);
    gitCommitAll(repo);

    // 4a: Different role suffix PASSES
    writeFileRel(repo, "src/components/Button-add-to-cart.tsx", "export function ButtonAddToCart() { return <button>Add</button>; }\n");
    let res = runScript(VERIFY_GATE, ["--dir", repo, "--level", "standard", "--skip-drift", "--skip-tests"], repo);
    assertTest(
      "4a. PASSES when adding Button-add-to-cart.tsx alongside Button-buy.tsx",
      res.exitCode === 0 && !res.output.includes("[DUPLICATE-FEATURE-RISK]"),
      res.output
    );
    fs.unlinkSync(path.join(repo, "src/components/Button-add-to-cart.tsx"));

    // 4b: Bare stem collision Button.tsx FAILS
    writeFileRel(repo, "src/components/Button.tsx", "export function Button() { return <button>Generic</button>; }\n");
    res = runScript(VERIFY_GATE, ["--dir", repo, "--level", "standard", "--skip-drift", "--skip-tests"], repo);
    assertTest(
      "4b. FAILS [DUPLICATE-FEATURE-RISK] when adding bare stem src/components/Button.tsx",
      res.exitCode !== 0 && res.output.includes("[DUPLICATE-FEATURE-RISK]") && res.output.includes("Button-buy.tsx"),
      res.output
    );
    fs.unlinkSync(path.join(repo, "src/components/Button.tsx"));

    // 4c: Duplicate Button-buy.tsx canonical key in another folder FAILS
    writeFileRel(repo, "src/components/ui/Button-buy.tsx", "export function ButtonBuyDup() { return <button>Buy2</button>; }\n");
    res = runScript(VERIFY_GATE, ["--dir", repo, "--level", "standard", "--skip-drift", "--skip-tests"], repo);
    assertTest(
      "4c. FAILS [DUPLICATE-FEATURE-RISK] when adding duplicate Button-buy.tsx canonicalKey",
      res.exitCode !== 0 && res.output.includes("[DUPLICATE-FEATURE-RISK]") && res.output.includes("button-buy"),
      res.output
    );
    fs.unlinkSync(path.join(repo, "src/components/ui/Button-buy.tsx"));
    fs.rmdirSync(path.join(repo, "src/components/ui"));

    // 4d: Second demo module src/lib/demoData.ts when demoAssets already exists FAILS
    writeFileRel(repo, "src/lib/demoData.ts", "export const demoItems = [];\n");
    res = runScript(VERIFY_GATE, ["--dir", repo, "--level", "standard", "--skip-drift", "--skip-tests"], repo);
    assertTest(
      "4d. FAILS [DUPLICATE-FEATURE-RISK] when adding src/lib/demoData.ts while demoAssets already exist",
      res.exitCode !== 0 && res.output.includes("[DUPLICATE-FEATURE-RISK]"),
      res.output
    );
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
}

// =============================================================================
// 5. Runtime Constraints [RUNTIME-CONSTRAINT-VIOLATION]
// =============================================================================
console.log("\n--- [Suite 5] Runtime Constraints [RUNTIME-CONSTRAINT-VIOLATION] ---");

// 5a: WebSocketServer in aws-lambda
{
  const repo = initTempGitRepo("agy-qa-rt-lambda-", {
    pkg: { name: "rt-lambda", version: "1.0.0", scripts: { test: "node test.cjs" } }
  });
  try {
    writeFileRel(repo, "serverless.yml", "service: rt-lambda\nprovider:\n  name: aws\n");
    writeFileRel(repo, "handler.js", "exports.handler = async () => ({ statusCode: 200 });\n");
    runScript(SCAN_ARCH, ["--dir", repo], repo);
    gitCommitAll(repo);

    writeFileRel(repo, "ws.js", "const wss = new WebSocketServer({ port: 8080 });\nmodule.exports = wss;\n");
    const res = runScript(VERIFY_GATE, ["--dir", repo, "--level", "standard", "--skip-drift", "--skip-tests"], repo);
    assertTest(
      "5a. FAILS [RUNTIME-CONSTRAINT-VIOLATION] on WebSocketServer in aws-lambda repo",
      res.exitCode !== 0 && res.output.includes("[RUNTIME-CONSTRAINT-VIOLATION]") && res.output.includes("NO-PERSISTENT-SOCKETS"),
      res.output
    );
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
}

// 5b: node:fs in src/foo.ts in spa-vite
{
  const repo = initTempGitRepo("agy-qa-rt-spa-", {
    pkg: {
      name: "rt-spa",
      version: "1.0.0",
      dependencies: { react: "^18.3.1", "react-dom": "^18.3.1" },
      devDependencies: { vite: "^5.4.0" },
      scripts: { test: "node test.cjs" }
    }
  });
  try {
    writeFileRel(repo, "index.html", "<!doctype html><html><body></body></html>");
    writeFileRel(repo, "src/index.ts", "export const init = true;\n");
    runScript(SCAN_ARCH, ["--dir", repo], repo);
    gitCommitAll(repo);

    writeFileRel(repo, "src/foo.ts", "import fs from 'node:fs';\nexport const read = () => fs.readFileSync('a');\n");
    const res = runScript(VERIFY_GATE, ["--dir", repo, "--level", "standard", "--skip-drift", "--skip-tests"], repo);
    assertTest(
      "5b. FAILS [RUNTIME-CONSTRAINT-VIOLATION] on import fs from 'node:fs' in spa-vite src/foo.ts",
      res.exitCode !== 0 && res.output.includes("[RUNTIME-CONSTRAINT-VIOLATION]") && res.output.includes("CLIENT-ONLY-NO-NODE-BUILTIN"),
      res.output
    );
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
}

// =============================================================================
// 6. Stack Deterministic Gates (RLS, Python, Three.js, Firmware)
// =============================================================================
console.log("\n--- [Suite 6] Stack Deterministic Gates ---");

{
  const repo = initTempGitRepo("agy-qa-stack-gates-");
  try {
    writeFileRel(repo, "src/index.js", "module.exports = {};\n");
    gitCommitAll(repo);

    // 6a: RLS-MISSING
    writeFileRel(repo, "supabase/migrations/001_orders.sql", "CREATE TABLE public.orders (id uuid PRIMARY KEY, total numeric);\n");
    let res = runScript(VERIFY_GATE, ["--dir", repo, "--level", "standard", "--skip-drift", "--skip-tests"], repo);
    assertTest(
      "6a. Triggers [RLS-MISSING] on CREATE TABLE public.orders without ENABLE ROW LEVEL SECURITY",
      res.exitCode !== 0 && res.output.includes("[RLS-MISSING]"),
      res.output
    );

    // 6b: RLS PASS when ENABLE ROW LEVEL SECURITY is present
    writeFileRel(
      repo,
      "supabase/migrations/001_orders.sql",
      "CREATE TABLE public.orders (id uuid PRIMARY KEY, total numeric);\nALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;\n"
    );
    res = runScript(VERIFY_GATE, ["--dir", repo, "--level", "standard", "--skip-drift", "--skip-tests"], repo);
    assertTest(
      "6b. PASSES when ENABLE ROW LEVEL SECURITY is present for public.orders",
      res.exitCode === 0 && !res.output.includes("[RLS-MISSING]"),
      res.output
    );

    // 6c: RLS-ESCALATION-RISK
    writeFileRel(
      repo,
      "supabase/migrations/001_orders.sql",
      "CREATE POLICY allow_all_update ON public.profiles FOR UPDATE USING (true);\n"
    );
    res = runScript(VERIFY_GATE, ["--dir", repo, "--level", "standard", "--skip-drift", "--skip-tests"], repo);
    assertTest(
      "6c. Triggers [RLS-ESCALATION-RISK] on permissive FOR UPDATE USING (true) policy on public.profiles",
      res.exitCode !== 0 && res.output.includes("[RLS-ESCALATION-RISK]"),
      res.output
    );
    fs.unlinkSync(path.join(repo, "supabase/migrations/001_orders.sql"));

    // 6d: PY-UNSAFE-CODE (eval, pickle.loads, subprocess.run shell=True)
    for (const [label, code] of [
      ["eval(...)", "def calc(x):\n    return eval(x)\n"],
      ["pickle.loads(...)", "import pickle\ndef load(b):\n    return pickle.loads(b)\n"],
      ["subprocess.run(..., shell=True)", "import subprocess\ndef run(c):\n    return subprocess.run(c, shell=True)\n"]
    ]) {
      writeFileRel(repo, "app/worker.py", code);
      res = runScript(VERIFY_GATE, ["--dir", repo, "--level", "standard", "--skip-drift", "--skip-tests"], repo);
      assertTest(
        `6d. Triggers [PY-UNSAFE-CODE] on ${label}`,
        res.exitCode !== 0 && res.output.includes("[PY-UNSAFE-CODE]"),
        res.output
      );
      fs.unlinkSync(path.join(repo, "app/worker.py"));
    }

    // 6e: THREE-GPU-LEAK
    writeFileRel(
      repo,
      "src/scene/MeshBox.ts",
      "import * as THREE from 'three';\nexport function makeGeo() { return new THREE.BufferGeometry(); }\n"
    );
    res = runScript(VERIFY_GATE, ["--dir", repo, "--level", "standard", "--skip-drift", "--skip-tests"], repo);
    assertTest(
      "6e. Triggers [THREE-GPU-LEAK] on new THREE.BufferGeometry() without .dispose()",
      res.exitCode !== 0 && res.output.includes("[THREE-GPU-LEAK]"),
      res.output
    );
    fs.unlinkSync(path.join(repo, "src/scene/MeshBox.ts"));

    // 6f: THREE-FRAME-SETSTATE
    writeFileRel(
      repo,
      "src/scene/SpinBox.tsx",
      "import { useFrame } from '@react-three/fiber';\nexport function SpinBox() { useFrame(() => { setAngle(1); }); return null; }\n"
    );
    res = runScript(VERIFY_GATE, ["--dir", repo, "--level", "standard", "--skip-drift", "--skip-tests"], repo);
    assertTest(
      "6f. Triggers [THREE-FRAME-SETSTATE] on setState inside useFrame()",
      res.exitCode !== 0 && res.output.includes("[THREE-FRAME-SETSTATE]"),
      res.output
    );
    fs.unlinkSync(path.join(repo, "src/scene/SpinBox.tsx"));

    // 6g: FW-ISR-BLOCKING
    writeFileRel(
      repo,
      "firmware/main.cpp",
      "IRAM_ATTR void onTimer() {\n  delay(10);\n}\n"
    );
    res = runScript(VERIFY_GATE, ["--dir", repo, "--level", "standard", "--skip-drift", "--skip-tests"], repo);
    assertTest(
      "6g. Triggers [FW-ISR-BLOCKING] on delay(10) inside IRAM_ATTR void onTimer()",
      res.exitCode !== 0 && res.output.includes("[FW-ISR-BLOCKING]"),
      res.output
    );
    fs.unlinkSync(path.join(repo, "firmware/main.cpp"));
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
}

// =============================================================================
// 7. Rule Determinism Audit ([DETERMINISM-AUDIT-REQUIRED] & [GEMINI-MD-TOO-LARGE])
// =============================================================================
console.log("\n--- [Suite 7] Rule Determinism Audit ---");

{
  const repo = initTempGitRepo("agy-qa-det-audit-");
  try {
    writeFileRel(repo, "preferences/web-ui.md", "# Web UI\n");
    writeFileRel(repo, "rules/GEMINI.md", "# Core Rules\n");
    gitCommitAll(repo);

    // 7a: Modify preferences/web-ui.md without [DETERMINISM-AUDIT]
    writeFileRel(repo, "preferences/web-ui.md", "# Web UI\n- Avoid nested scrollbars.\n");
    writeFileRel(repo, "docs/STATE.md", makeStateMd("preferences/web-ui.md"));
    let res = runScript(VERIFY_GATE, ["--dir", repo, "--level", "standard", "--skip-tests"], repo);
    assertTest(
      "7a. Triggers [DETERMINISM-AUDIT-REQUIRED] when preferences/web-ui.md is modified without [DETERMINISM-AUDIT]",
      res.exitCode !== 0 && res.output.includes("[DETERMINISM-AUDIT-REQUIRED]"),
      res.output
    );

    // Reset preferences/web-ui.md and make rules/GEMINI.md > 6144 bytes
    execFileSync("git", ["checkout", "--", "preferences/web-ui.md"], { cwd: repo, stdio: "ignore" });
    writeFileRel(repo, "rules/GEMINI.md", "# Rules\n" + "A".repeat(6200) + "\n");
    writeFileRel(
      repo,
      "docs/STATE.md",
      makeStateMd("rules/GEMINI.md", "\n[DETERMINISM-AUDIT]\nTipo-Posible: solo-ia\n")
    );
    res = runScript(VERIFY_GATE, ["--dir", repo, "--level", "standard", "--skip-tests"], repo);
    assertTest(
      "7b. Triggers [GEMINI-MD-TOO-LARGE] when rules/GEMINI.md exceeds 6144 bytes",
      res.exitCode !== 0 && res.output.includes("[GEMINI-MD-TOO-LARGE]"),
      res.output
    );
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
}

// =============================================================================
// 8. Auditor Cycle 1 Regression Tests (#1–#6)
// =============================================================================
console.log("\n--- [Suite 8] Auditor Cycle 1 Regression Tests (#1–#6) ---");

// #1: Committed new duplicate file on a feature branch triggers [DUPLICATE-FEATURE-RISK] vs baseBranch
{
  const repo = initTempGitRepo("agy-qa-c1-dup-branch-", {
    gateConfig: { baseBranch: "dev" },
    pkg: {
      name: "c1-dup-branch",
      version: "1.0.0",
      dependencies: { react: "^18.3.1", "react-dom": "^18.3.1" },
      devDependencies: { vite: "^5.4.0" },
      scripts: { test: "node test.cjs" }
    }
  });
  try {
    writeFileRel(repo, "src/components/Button-buy.tsx", "export function ButtonBuy() { return <button>Buy</button>; }\n");
    runScript(SCAN_ARCH, ["--dir", repo], repo);
    gitCommitAll(repo, "chore: base on dev");

    execFileSync("git", ["checkout", "-b", "feature/dup-check"], { cwd: repo, stdio: "ignore" });
    writeFileRel(repo, "src/components/Button.tsx", "export function Button() { return <button>Dup</button>; }\n");
    gitCommitAll(repo, "feat: add colliding bare Button");

    const res = runScript(
      VERIFY_GATE,
      ["--dir", repo, "--base", "dev", "--level", "standard", "--skip-drift", "--skip-tests"],
      repo
    );
    assertTest(
      "8.1 (#1). Committed new duplicate file on feature branch triggers [DUPLICATE-FEATURE-RISK] vs baseBranch",
      res.exitCode !== 0 && res.output.includes("[DUPLICATE-FEATURE-RISK]") && res.output.includes("Button.tsx"),
      res.output
    );
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
}

// #2: validateExistingDoc ignores example paths inside fenced code blocks and keeps valid human docs
{
  const repo = initTempGitRepo("agy-qa-c1-fences-", {
    pkg: {
      name: "c1-fences",
      version: "1.0.0",
      dependencies: { react: "^18.3.1", "react-dom": "^18.3.1" },
      devDependencies: { vite: "^5.4.0" },
      scripts: { test: "node test.cjs" }
    }
  });
  try {
    writeFileRel(repo, "src/components/RealCard.tsx", "export function RealCard() { return <div />; }\n");
    writeFileRel(repo, "src/components/RealBadge.tsx", "export function RealBadge() { return <span />; }\n");
    writeFileRel(repo, "src/components/RealButton.tsx", "export function RealButton() { return <button />; }\n");
    const humanArch = [
      "# Arquitectura Real",
      "",
      "Esta es la documentación humana válida del sistema.",
      "Ejemplo ilustrativo en bloque de código:",
      "```md",
      "Por ejemplo: `src/fake/example-does-not-exist.ts` y `lib/hypothetical.js`",
      "```",
      "Mantener los componentes reales dentro de `src/components/RealCard.tsx`."
    ].join("\n");
    writeFileRel(repo, "docs/ARCHITECTURE.md", humanArch);

    const scanRes = runScript(SCAN_ARCH, ["--dir", repo], repo);
    const afterArch = fs.readFileSync(path.join(repo, "docs", "ARCHITECTURE.md"), "utf8");
    const idx = readJson(path.join(repo, "docs", "ARCHITECTURE_INDEX.json"));
    assertTest(
      "8.2 (#2). validateExistingDoc ignores example paths inside fenced code blocks and preserves valid human doc",
      scanRes.exitCode === 0 &&
        !scanRes.stdout.includes("[ARCH-DOC-REPLACED] docs/ARCHITECTURE.md") &&
        afterArch.includes("Esta es la documentación humana válida del sistema.") &&
        afterArch.includes("<!-- arch-scan:start -->") &&
        idx.docValidation["docs/ARCHITECTURE.md"].action === "appended-verified-block",
      `docValidation=${JSON.stringify(idx.docValidation["docs/ARCHITECTURE.md"])}\nstdout=${scanRes.stdout}`
    );
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
}

// #3, #4, #5: Python, Three.js, and SQL Auditor Cycle 1 regressions
{
  const repo = initTempGitRepo("agy-qa-c1-stack-");
  try {
    writeFileRel(repo, "src/index.js", "module.exports = {};\n");
    gitCommitAll(repo);

    // #3: Python model.eval() and string "avoid eval()" must NOT trigger [PY-UNSAFE-CODE]
    writeFileRel(
      repo,
      "app/safe_model.py",
      'DOC = "avoid eval() in production"\ndef predict(model, x):\n    model.eval()\n    return x\n'
    );
    let res = runScript(VERIFY_GATE, ["--dir", repo, "--level", "standard", "--skip-drift", "--skip-tests"], repo);
    assertTest(
      "8.3 (#3). Python model.eval() and string 'avoid eval()' do NOT trigger [PY-UNSAFE-CODE]",
      res.exitCode === 0 && !res.output.includes("[PY-UNSAFE-CODE]"),
      res.output
    );
    fs.unlinkSync(path.join(repo, "app/safe_model.py"));

    // #4a: Three.js mesh.color.setRGB(1,0,0) inside useFrame does NOT trigger [THREE-FRAME-SETSTATE]
    writeFileRel(
      repo,
      "src/scene/ColorBox.tsx",
      "import { useFrame } from '@react-three/fiber';\nexport function ColorBox({ mesh }: any) { useFrame(() => { mesh.color.setRGB(1, 0, 0); }); return null; }\n"
    );
    res = runScript(VERIFY_GATE, ["--dir", repo, "--level", "standard", "--skip-drift", "--skip-tests"], repo);
    assertTest(
      "8.4a (#4). Three.js mesh.color.setRGB(1,0,0) inside useFrame does NOT trigger [THREE-FRAME-SETSTATE]",
      res.exitCode === 0 && !res.output.includes("[THREE-FRAME-SETSTATE]"),
      res.output
    );
    fs.unlinkSync(path.join(repo, "src/scene/ColorBox.tsx"));

    // #4b: setState OUTSIDE the closed useFrame braces does NOT trigger [THREE-FRAME-SETSTATE]
    writeFileRel(
      repo,
      "src/scene/OutsideStateBox.tsx",
      "import { useFrame } from '@react-three/fiber';\nexport function OutsideStateBox() { useFrame(() => { return; }); const fn = () => setCount(1); return <button onClick={fn} />; }\n"
    );
    res = runScript(VERIFY_GATE, ["--dir", repo, "--level", "standard", "--skip-drift", "--skip-tests"], repo);
    assertTest(
      "8.4b (#4). setState outside closed useFrame braces does NOT trigger [THREE-FRAME-SETSTATE]",
      res.exitCode === 0 && !res.output.includes("[THREE-FRAME-SETSTATE]"),
      res.output
    );
    fs.unlinkSync(path.join(repo, "src/scene/OutsideStateBox.tsx"));

    // #5a: CREATE TABLE app.orders without RLS reports [RLS-MISSING] on app.orders (not "app")
    writeFileRel(
      repo,
      "supabase/migrations/010_app_orders.sql",
      "CREATE TABLE app.orders (id uuid PRIMARY KEY);\n"
    );
    res = runScript(VERIFY_GATE, ["--dir", repo, "--level", "standard", "--skip-drift", "--skip-tests"], repo);
    assertTest(
      "8.5a (#5). CREATE TABLE app.orders without RLS reports [RLS-MISSING] on app.orders (not 'app')",
      res.exitCode !== 0 && res.output.includes("[RLS-MISSING]") && res.output.includes("app.orders") && !/Tabla "app" creada/i.test(res.output),
      res.output
    );

    // #5b: Two separate policies (profiles FOR SELECT + logs FOR INSERT WITH CHECK (true)) do NOT false-positive [RLS-ESCALATION-RISK]
    writeFileRel(
      repo,
      "supabase/migrations/010_app_orders.sql",
      "CREATE POLICY read_profiles ON public.profiles FOR SELECT USING (true);\nCREATE POLICY insert_logs ON public.logs FOR INSERT WITH CHECK (true);\n"
    );
    res = runScript(VERIFY_GATE, ["--dir", repo, "--level", "standard", "--skip-drift", "--skip-tests"], repo);
    assertTest(
      "8.5b (#5). Separate policies (profiles FOR SELECT + logs FOR INSERT WITH CHECK (true)) do NOT trigger [RLS-ESCALATION-RISK]",
      res.exitCode === 0 && !res.output.includes("[RLS-ESCALATION-RISK]"),
      res.output
    );

    // #5c: profiles FOR ALL USING (true) DOES trigger [RLS-ESCALATION-RISK]
    writeFileRel(
      repo,
      "supabase/migrations/010_app_orders.sql",
      "CREATE POLICY danger_all ON public.profiles FOR ALL USING (true);\n"
    );
    res = runScript(VERIFY_GATE, ["--dir", repo, "--level", "standard", "--skip-drift", "--skip-tests"], repo);
    assertTest(
      "8.5c (#5). profiles FOR ALL USING (true) DOES trigger [RLS-ESCALATION-RISK]",
      res.exitCode !== 0 && res.output.includes("[RLS-ESCALATION-RISK]"),
      res.output
    );
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
}

// #6: Generic export function handler(req) { return req; } does NOT tag project as aws-lambda
{
  const repo = initTempGitRepo("agy-qa-c1-generic-handler-", {
    pkg: { name: "generic-web", version: "1.0.0", scripts: { test: "node test.cjs" } }
  });
  try {
    writeFileRel(repo, "src/handler.ts", "export function handler(req: any) { return req; }\n");
    const scanRes = runScript(SCAN_ARCH, ["--dir", repo, "--json"], repo);
    assertTest("8.6a (#6). scan-project-arch exits 0 on generic handler.ts repo", scanRes.exitCode === 0, scanRes.output);
    const idx = JSON.parse(scanRes.stdout);
    assertTest(
      "8.6b (#6). Generic export function handler(req) does NOT tag project as aws-lambda",
      !idx.runtimes.includes("aws-lambda"),
      JSON.stringify({ runtimes: idx.runtimes, constraints: idx.runtimeConstraints })
    );
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
}

// =============================================================================
// Suite 9: Abstract Factory Hardening (ephemeral-state + canonical helper)
// =============================================================================
console.log("\n--- [Suite 9] Abstract Factory Hardening ---");
{
  const { ensureGitignoreHasEphemeralEntries, isEphemeralFactoryFile } = require(path.join(SCRIPTS_DIR, "ephemeral-state.cjs"));
  const repo = initTempGitRepo("agy-qa-eph-", {
    pkg: { name: "eph-app", version: "1.0.0", scripts: { test: "node test.cjs" } }
  });
  try {
    // 9a: Idempotent merge preserves existing entries and adds missing ephemeral entries
    writeFileRel(repo, ".gitignore", "node_modules/\n# custom comment\nmy-custom-dir/\n");
    const r1 = ensureGitignoreHasEphemeralEntries(repo);
    const r2 = ensureGitignoreHasEphemeralEntries(repo);
    const giText = fs.readFileSync(path.join(repo, ".gitignore"), "utf8");
    assertTest(
      "9a. ensureGitignoreHasEphemeralEntries merges missing entries idempotently without losing user lines",
      r1.added.length > 0 && r2.added.length === 0 && giText.includes("my-custom-dir/") && giText.includes(".verify-audit-receipt.json") && isEphemeralFactoryFile("docs/GATE_BLOCKED.lock"),
      JSON.stringify({ r1, r2 })
    );

    // 9b: verify-gate.cjs blocks staged ephemeral receipt [EPHEMERAL-STATE-COMMITTED]
    writeFileRel(repo, ".verify-audit-receipt.json", JSON.stringify({ status: "APPROVED" }));
    execFileSync("git", ["add", "-f", ".verify-audit-receipt.json"], { cwd: repo });
    const gRes = runScript(VERIFY_GATE, ["--dir", repo, "--skip-drift"], repo);
    assertTest(
      "9b. verify-gate blocks [EPHEMERAL-STATE-COMMITTED] when receipt is staged",
      gRes.exitCode !== 0 && gRes.output.includes("EPHEMERAL-STATE-COMMITTED"),
      gRes.output
    );

    // 9d: staging `git rm --cached` of a previously committed receipt clears the block (no remediation deadlock)
    execFileSync("git", ["checkout", "-b", "feature/cleanup-eph"], { cwd: repo, stdio: "ignore" });
    execFileSync("git", ["commit", "--no-verify", "-m", "[Chore](Test): seed receipt"], { cwd: repo, stdio: "ignore" });
    execFileSync("git", ["rm", "--cached", ".verify-audit-receipt.json"], { cwd: repo, stdio: "ignore" });
    const cleanupRes = runScript(VERIFY_GATE, ["--dir", repo, "--base", "main", "--skip-drift"], repo);
    assertTest(
      "9d. verify-gate does NOT deadlock on git rm --cached cleanup of a committed receipt",
      !cleanupRes.output.includes("EPHEMERAL-STATE-COMMITTED"),
      cleanupRes.output
    );
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
}

{
  // 9c: pre-tool-guard.cjs blocks manual `git worktree add` with [CANONICAL-HELPER-REQUIRED]
  const preGuard = path.join(SCRIPTS_DIR, "pre-tool-guard.cjs");
  const payload = JSON.stringify({
    toolCall: { name: "run_command", args: { CommandLine: "git worktree add ../manual-wt -b feature/x dev" } }
  });
  const res = spawnSync(process.execPath, [preGuard], { input: payload, encoding: "utf8", timeout: 10000 });
  let parsed = {};
  try { parsed = JSON.parse((res.stdout || "").trim()); } catch (_) {}
  assertTest(
    "9c. pre-tool-guard blocks manual git worktree add with [CANONICAL-HELPER-REQUIRED]",
    parsed.decision === "deny" && String(parsed.reason || "").includes("CANONICAL-HELPER-REQUIRED"),
    res.stdout
  );
}

// =============================================================================
// Summary
// =============================================================================
console.log("\n====================================================================");
console.log(`   SUMMARY: ${passed} passed, ${failed} failed (total ${passed + failed})`);
console.log("====================================================================");

if (failed > 0) {
  console.error("\nFailed tests:");
  for (const f of failures) {
    console.error(`  - ${f.name}`);
  }
  process.exit(1);
}
process.exit(0);
