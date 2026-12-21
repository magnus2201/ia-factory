#!/usr/bin/env node
/**
 * test-ia-factory-adversarial.cjs - Independent Adversarial Runtime Test Suite (ADV-01 .. ADV-14)
 *
 * Executes real production scripts and modules in isolated temp directories/subprocesses
 * with zero readFileSync tautologies. Exits 0 if all 14 tests pass, 1 if any fail.
 */

const assert = require("assert");
const { execFileSync, spawnSync } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

const SCRIPTS_DIR = __dirname;
const PACKAGE_DIR = path.resolve(SCRIPTS_DIR, "..");
const PRE_GUARD = path.join(SCRIPTS_DIR, "pre-tool-guard.cjs");
const STOP_GUARD = path.join(SCRIPTS_DIR, "stop-gate-guard.cjs");
const VERIFY_GATE = path.join(SCRIPTS_DIR, "verify-gate.cjs");
const CKPT_MGR = path.join(SCRIPTS_DIR, "checkpoint-manager.cjs");
const FREE_WORKER_MCP = path.join(PACKAGE_DIR, "mcp", "free-worker-mcp.cjs");

let passed = 0;
let failed = 0;
const tempDirs = [];

function makeTempDir(prefix = "agy-adv-") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function getLocalTodayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function makeValidStateMd(todayStr, mentionedModules = "src/index.js, package.json") {
  return `# Estado Vivo del Proyecto (Session Continuity)

Última actualización: ${todayStr}T12:00:00-03:00

## 1. Estado Actual
Repositorio de prueba operando bajo arquitectura certificada. Módulos activos: ${mentionedModules}.

## 2. Funcionalidades Terminadas
- [x] Configuración base y pruebas reales implementadas en ${mentionedModules}.

## 3. Trabajo en Curso
- Validación adversarial de ${mentionedModules}.

## 4. Tareas Pendientes
- [ ] Completar despliegue final.

## 5. Bloqueos
- Ninguno activo en este momento.

## 6. Últimos Cambios Relevantes
- Actualización verificada sobre ${mentionedModules}.

## 7. Pruebas Ejecutadas y Resultados
- Suite unitaria ejecutada con resultado PASS (exit code 0).

## 8. Próximo Paso Recomendado
Continuar con la revisión de PR hacia la rama dev.
`;
}

function initTempGitRepo(prefix = "agy-adv-repo-") {
  const dir = makeTempDir(prefix);
  execFileSync("git", ["init", "-b", "dev"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["config", "user.name", "Antigravity QA"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["config", "user.email", "qa@example.com"], { cwd: dir, stdio: "ignore" });

  fs.mkdirSync(path.join(dir, "docs"), { recursive: true });
  fs.mkdirSync(path.join(dir, "src"), { recursive: true });

  const today = getLocalTodayIsoDate();
  fs.writeFileSync(path.join(dir, "docs", "STATE.md"), makeValidStateMd(today), "utf8");
  fs.writeFileSync(path.join(dir, "AGENTS.md"), "# Proyecto Test\nVer `docs/STATE.md`.\n", "utf8");
  fs.writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify({ name: "adv-test-repo", version: "1.0.0", scripts: { test: "node test.js" } }, null, 2),
    "utf8"
  );
  fs.writeFileSync(path.join(dir, "test.js"), "if (1 + 1 !== 2) process.exit(1);\n", "utf8");
  fs.writeFileSync(path.join(dir, "src", "index.js"), "module.exports = { ok: true };\n", "utf8");

  execFileSync("git", ["add", "."], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["commit", "-m", "[Init](Repo): Base test repository"], { cwd: dir, stdio: "ignore" });
  return dir;
}

function runPreGuard(payloadObj, cwd, extraEnv = {}) {
  const input = typeof payloadObj === "string" ? payloadObj : JSON.stringify(payloadObj);
  const res = spawnSync(process.execPath, [PRE_GUARD], {
    input,
    cwd: cwd || PACKAGE_DIR,
    encoding: "utf8",
    env: { ...process.env, ...extraEnv },
    timeout: 30000
  });
  let parsed = {};
  try {
    parsed = JSON.parse((res.stdout || "").trim());
  } catch (_) {}
  return { ...parsed, _exitCode: res.status, _raw: res.stdout, _stderr: res.stderr };
}

function runStopGuard(payloadObj, extraEnv = {}) {
  const input = typeof payloadObj === "string" ? payloadObj : JSON.stringify(payloadObj);
  const res = spawnSync(process.execPath, [STOP_GUARD], {
    input,
    encoding: "utf8",
    env: { ...process.env, ...extraEnv },
    timeout: 60000
  });
  let parsed = {};
  try {
    parsed = JSON.parse((res.stdout || "").trim());
  } catch (_) {}
  return { ...parsed, _exitCode: res.status, _raw: res.stdout, _stderr: res.stderr };
}

function runGate(argsList, cwd, extraEnv = {}) {
  const res = spawnSync(process.execPath, [VERIFY_GATE, ...argsList], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ...extraEnv },
    timeout: 120000
  });
  return {
    exitCode: res.status,
    output: (res.stdout || "") + "\n" + (res.stderr || "")
  };
}

async function runTest(id, description, fn) {
  try {
    await fn();
    console.log(`  ✔ [PASS] ${id}: ${description}`);
    passed++;
  } catch (err) {
    console.error(`  ✖ [FAIL] ${id}: ${description}\n    -> ${err && err.stack ? err.stack : err}`);
    failed++;
  }
}

async function main() {
  console.log("=== IA Factory Adversarial Runtime Test Suite (ADV-01 .. ADV-14) ===");

  // ADV-01 (stop-gate-guard)
  await runTest("ADV-01", "Strict lock in os.tmpdir() when docs/ is absent elevates stop-gate-guard to strict", () => {
    const dir = initTempGitRepo("agy-adv01-");
    fs.rmSync(path.join(dir, "docs"), { recursive: true, force: true });
    const hash = crypto.createHash("sha256").update(path.resolve(dir)).digest("hex").slice(0, 16);
    const tmpLock = path.join(os.tmpdir(), `agy-strict-${hash}.lock`);
    try {
      const gateRes = runGate(["--dir", dir, "--level", "strict"], dir);
      assert.notStrictEqual(gateRes.exitCode, 0, "Expected verify-gate --level strict to fail when docs/ is absent");
      assert.ok(fs.existsSync(tmpLock), `Expected strict lock in os.tmpdir(): ${tmpLock}`);

      const stopRes = runStopGuard({
        terminationReason: "NO_TOOL_CALL",
        executionNum: 1,
        fullyIdle: true,
        workspacePaths: [dir]
      });
      assert.strictEqual(stopRes._exitCode, 0, `Expected exit 0, got ${stopRes._exitCode}`);
      assert.strictEqual(stopRes.decision, "continue", `Expected decision=continue, got ${JSON.stringify(stopRes)}`);
      assert.strictEqual(stopRes.status, "RETRY_REQUIRED", `Expected status=RETRY_REQUIRED, got ${JSON.stringify(stopRes)}`);
    } finally {
      if (fs.existsSync(tmpLock)) fs.unlinkSync(tmpLock);
    }
  });

  // ADV-02 (stop-gate-guard)
  await runTest("ADV-02", "Unexpected error / failure on executionNum=5 (>maxStopRetries) returns decision=stop, status=BLOCKED", () => {
    const bogusPath = path.join(os.tmpdir(), `nonexistent-adv02-${Date.now()}`);
    const stopRes = runStopGuard({
      terminationReason: "NO_TOOL_CALL",
      executionNum: 5,
      fullyIdle: true,
      workspacePaths: [bogusPath]
    });
    assert.strictEqual(stopRes._exitCode, 0, `Expected exit 0, got ${stopRes._exitCode}`);
    assert.strictEqual(stopRes.decision, "stop", `Expected decision=stop, got ${JSON.stringify(stopRes)}`);
    assert.strictEqual(stopRes.status, "BLOCKED", `Expected status=BLOCKED, got ${JSON.stringify(stopRes)}`);
  });

  // ADV-03 (verify-gate)
  await runTest("ADV-03", "UI E2E script with docs/FEATURE_MAP.md and modified src/App.tsx in strict mode executes test:e2e without ReferenceError", () => {
    const dir = initTempGitRepo("agy-adv03-");
    const today = getLocalTodayIsoDate();
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify(
        {
          name: "adv03-ui-repo",
          version: "1.0.0",
          scripts: {
            test: "node test.js",
            "test:e2e": "node -e \"process.exit(0)\""
          }
        },
        null,
        2
      ),
      "utf8"
    );
    fs.writeFileSync(path.join(dir, "docs", "FEATURE_MAP.md"), "# Feature Map\n- `/` -> `[data-testid=\"save-btn\"]`\n", "utf8");
    fs.writeFileSync(
      path.join(dir, "docs", "STATE.md"),
      makeValidStateMd(today, "src/App.tsx, package.json, docs/FEATURE_MAP.md"),
      "utf8"
    );
    fs.writeFileSync(
      path.join(dir, "src", "App.tsx"),
      "export function App() {\n  return <button className=\"transition-colors duration-150 hover:bg-blue-500 active:scale-[0.98]\">Save</button>;\n}\n",
      "utf8"
    );
    execFileSync("git", ["add", "."], { cwd: dir, stdio: "ignore" });
    execFileSync("git", ["commit", "-m", "[Feat](UI): Add initial App component"], { cwd: dir, stdio: "ignore" });

    // Modify src/App.tsx so it is in allModifiedFiles
    fs.writeFileSync(
      path.join(dir, "src", "App.tsx"),
      "export function App() {\n  return <button data-testid=\"save-btn\" className=\"transition-colors duration-150 hover:bg-blue-600 active:scale-[0.98]\">Save</button>;\n}\n",
      "utf8"
    );

    const futureIso = new Date(Date.now() + 60000).toISOString();
    fs.writeFileSync(
      path.join(dir, ".verify-audit-receipt.json"),
      JSON.stringify({
        auditor: "Independent Code Auditor",
        conversationId: "adv03-audit-conv",
        status: "APPROVED",
        verifiedAt: futureIso,
        filesAudited: ["src/App.tsx"]
      }, null, 2),
      "utf8"
    );
    fs.writeFileSync(
      path.join(dir, ".verify-qa-receipt.json"),
      JSON.stringify({
        qaWriter: "Independent QA Test Writer",
        conversationId: "adv03-qa-conv",
        status: "PASS",
        verifiedAt: futureIso,
        testsAddedOrVerified: ["test:e2e"]
      }, null, 2),
      "utf8"
    );

    const gateRes = runGate(["--dir", dir, "--level", "strict"], dir);
    assert.ok(
      !/ReferenceError:\s*spawnSync is not defined/i.test(gateRes.output),
      `spawnSync ReferenceError detected:\n${gateRes.output}`
    );
    assert.ok(
      gateRes.output.includes('[UI Runtime E2E] Suite "npm run test:e2e" superada'),
      `Expected test:e2e pass log, got:\n${gateRes.output}`
    );
  });

  // ADV-04 (verify-gate)
  await runTest("ADV-04", "Renamed file (git mv src/Clean.tsx src/Dirty.tsx + alert) triggers NATIVE-DIALOG-BLOCKED", () => {
    const dir = initTempGitRepo("agy-adv04-");
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify(
        {
          name: "adv04-web-repo",
          version: "1.0.0",
          dependencies: { react: "^18.0.0" },
          scripts: { test: "node test.js" }
        },
        null,
        2
      ),
      "utf8"
    );
    fs.writeFileSync(
      path.join(dir, "src", "Clean.tsx"),
      "export function Clean() { return <div>Clean</div>; }\n",
      "utf8"
    );
    execFileSync("git", ["add", "."], { cwd: dir, stdio: "ignore" });
    execFileSync("git", ["commit", "-m", "[Feat](UI): Add Clean component"], { cwd: dir, stdio: "ignore" });

    execFileSync("git", ["mv", "src/Clean.tsx", "src/Dirty.tsx"], { cwd: dir, stdio: "ignore" });
    fs.writeFileSync(
      path.join(dir, "src", "Dirty.tsx"),
      "export function Dirty() { alert(\"x\"); return <div>Dirty</div>; }\n",
      "utf8"
    );

    const gateRes = runGate(["--dir", dir], dir);
    assert.notStrictEqual(gateRes.exitCode, 0, "Expected verify-gate to fail on renamed file with alert()");
    assert.ok(
      gateRes.output.includes("NATIVE-DIALOG-BLOCKED"),
      `Expected NATIVE-DIALOG-BLOCKED in output:\n${gateRes.output}`
    );
  });

  // ADV-05 (verify-gate - opt-in UI Physics regex)
  await runTest("ADV-05", "UI Physics (opt-in enforceUiPhysicsRegex) <button className='hover:bg-blue-500'> without transition triggers violation", () => {
    const dir = initTempGitRepo("agy-adv05-");
    fs.writeFileSync(
      path.join(dir, ".verify-gate.json"),
      JSON.stringify({ level: "standard", enforceUiPhysicsRegex: true }, null, 2),
      "utf8"
    );
    fs.writeFileSync(
      path.join(dir, "src", "SaveBtn.tsx"),
      "export function SaveBtn({ doSave }: { doSave: () => void }) {\n  return <button onClick={() => doSave()} className=\"hover:bg-blue-500\">Save</button>;\n}\n",
      "utf8"
    );
    const gateRes = runGate(["--dir", dir], dir);
    assert.notStrictEqual(gateRes.exitCode, 0, "Expected verify-gate to fail on missing button transition");
    assert.ok(
      gateRes.output.includes("[Física de UI - Cero Teletransportación]"),
      `Expected [Física de UI - Cero Teletransportación] in output:\n${gateRes.output}`
    );
  });

  // ADV-06 (verify-gate - opt-in UI Physics regex)
  await runTest("ADV-06", "UI Physics (opt-in enforceUiPhysicsRegex) {isOpen && <div className='p-4'>Hi</div>} without framer-motion triggers violation", () => {
    const dir = initTempGitRepo("agy-adv06-");
    fs.writeFileSync(
      path.join(dir, ".verify-gate.json"),
      JSON.stringify({ level: "standard", enforceUiPhysicsRegex: true }, null, 2),
      "utf8"
    );
    fs.writeFileSync(
      path.join(dir, "src", "Panel.tsx"),
      "export function Panel({ isOpen }: { isOpen: boolean }) {\n  return <div>{isOpen && <div className=\"p-4\">Hi</div>}</div>;\n}\n",
      "utf8"
    );
    const gateRes = runGate(["--dir", dir], dir);
    assert.notStrictEqual(gateRes.exitCode, 0, "Expected verify-gate to fail on un-animated conditional mount");
    assert.ok(
      gateRes.output.includes("[Física de UI - Cero Teletransportación]"),
      `Expected [Física de UI - Cero Teletransportación] in output:\n${gateRes.output}`
    );
  });

  // ADV-07 (pre-tool-guard)
  await runTest("ADV-07", "Under ACTIVE_SCOPE.json (allowedPaths: ['src/a.ts']), 'git status > nul.txt' returns deny", () => {
    const dir = initTempGitRepo("agy-adv07-");
    fs.writeFileSync(
      path.join(dir, "docs", "ACTIVE_SCOPE.json"),
      JSON.stringify({ allowedPaths: ["src/a.ts"] }, null, 2),
      "utf8"
    );
    const res = runPreGuard(
      { workspacePaths: [dir], toolCall: { name: "run_command", args: { CommandLine: "git status > nul.txt", Cwd: dir } } },
      dir
    );
    assert.strictEqual(res.decision, "deny", `Expected deny, got ${JSON.stringify(res)}`);
  });

  // ADV-08 (pre-tool-guard)
  await runTest("ADV-08", "Under ACTIVE_SCOPE.json, 'node ./evil/verify-gate.cjs' and 'node -r ./evil.js verify-gate.cjs' both return deny", () => {
    const dir = initTempGitRepo("agy-adv08-");
    fs.writeFileSync(
      path.join(dir, "docs", "ACTIVE_SCOPE.json"),
      JSON.stringify({ allowedPaths: ["src/a.ts"] }, null, 2),
      "utf8"
    );
    const res1 = runPreGuard(
      { workspacePaths: [dir], toolCall: { name: "run_command", args: { CommandLine: "node ./evil/verify-gate.cjs", Cwd: dir } } },
      dir
    );
    assert.strictEqual(res1.decision, "deny", `Expected deny for evil/verify-gate.cjs, got ${JSON.stringify(res1)}`);

    const res2 = runPreGuard(
      { workspacePaths: [dir], toolCall: { name: "run_command", args: { CommandLine: "node -r ./evil.js verify-gate.cjs", Cwd: dir } } },
      dir
    );
    assert.strictEqual(res2.decision, "deny", `Expected deny for node -r ./evil.js, got ${JSON.stringify(res2)}`);
  });

  // ADV-09 (pre-tool-guard)
  await runTest("ADV-09", "Under ACTIVE_SCOPE.json, 'git checkout HEAD -- README.md' and 'git diff --output=README.md' both return deny", () => {
    const dir = initTempGitRepo("agy-adv09-");
    fs.writeFileSync(
      path.join(dir, "docs", "ACTIVE_SCOPE.json"),
      JSON.stringify({ allowedPaths: ["src/a.ts"] }, null, 2),
      "utf8"
    );
    const res1 = runPreGuard(
      { workspacePaths: [dir], toolCall: { name: "run_command", args: { CommandLine: "git checkout HEAD -- README.md", Cwd: dir } } },
      dir
    );
    assert.strictEqual(res1.decision, "deny", `Expected deny for git checkout HEAD -- README.md, got ${JSON.stringify(res1)}`);

    const res2 = runPreGuard(
      { workspacePaths: [dir], toolCall: { name: "run_command", args: { CommandLine: "git diff --output=README.md", Cwd: dir } } },
      dir
    );
    assert.strictEqual(res2.decision, "deny", `Expected deny for git diff --output=README.md, got ${JSON.stringify(res2)}`);
  });

  // ADV-10 (pre-tool-guard)
  await runTest("ADV-10", "git commit -m\"invalid lowercase\" (no space after -m) returns deny with Commit Format error", () => {
    const dir = initTempGitRepo("agy-adv10-");
    const res = runPreGuard(
      { workspacePaths: [dir], toolCall: { name: "run_command", args: { CommandLine: "git commit -m\"invalid lowercase\"", Cwd: dir } } },
      dir
    );
    assert.strictEqual(res.decision, "deny", `Expected deny, got ${JSON.stringify(res)}`);
    assert.ok(
      /commit format|formato|inválido|\[action\]/i.test(res.reason || ""),
      `Expected Commit Format error in reason, got: ${res.reason}`
    );
  });

  // ADV-11 (pre-tool-guard + free-worker-mcp)
  await runTest("ADV-11", "SSRF via http://[::ffff:127.0.0.1]/ and http://[::ffff:7f00:1]/ denied by pre-tool-guard AND rejected with SSRF_BLOCKED", async () => {
    const dir = initTempGitRepo("agy-adv11-");
    const urls = ["http://[::ffff:127.0.0.1]/", "http://[::ffff:7f00:1]/"];
    for (const u of urls) {
      const guardRes = runPreGuard(
        {
          workspacePaths: [dir],
          toolCall: {
            name: "call_mcp_tool",
            args: {
              ServerName: "free-worker",
              ToolName: "offload_scrape_extract",
              Arguments: { url: u, extraction_goal: "test" }
            }
          }
        },
        dir
      );
      assert.strictEqual(guardRes.decision, "deny", `pre-tool-guard should deny ${u}, got ${JSON.stringify(guardRes)}`);
    }

    const prevAllow = process.env.FREE_WORKER_ALLOW_LOCAL_SCRAPE;
    delete process.env.FREE_WORKER_ALLOW_LOCAL_SCRAPE;
    try {
      const freeWorker = require(FREE_WORKER_MCP);
      for (const u of urls) {
        let rejected = false;
        try {
          await freeWorker.validateHttpUrl(u);
        } catch (err) {
          rejected = /SSRF_BLOCKED/.test(String(err && err.message));
        }
        assert.ok(rejected, `free-worker-mcp validateHttpUrl should reject ${u} with SSRF_BLOCKED`);
      }
    } finally {
      if (prevAllow !== undefined) process.env.FREE_WORKER_ALLOW_LOCAL_SCRAPE = prevAllow;
    }
  });

  // ADV-12 (free-worker-mcp)
  await runTest("ADV-12", "SSRF via HTTP 302 redirect to 169.254.169.254 / 127.0.0.1 is rejected with SSRF_BLOCKED", async () => {
    const prevAllow = process.env.FREE_WORKER_ALLOW_LOCAL_SCRAPE;
    const prevCache = process.env.FREE_WORKER_CACHE_ENABLED;
    const prevFetch = global.fetch;
    delete process.env.FREE_WORKER_ALLOW_LOCAL_SCRAPE;
    process.env.FREE_WORKER_CACHE_ENABLED = "0";

    try {
      const freeWorker = require(FREE_WORKER_MCP);
      global.fetch = async () => ({
        ok: false,
        status: 302,
        headers: {
          get: (name) => (String(name).toLowerCase() === "location" ? "http://169.254.169.254/latest/meta-data/" : null)
        },
        text: async () => ""
      });

      let rejectedErr = null;
      try {
        await freeWorker.toolOffloadScrapeExtract({
          url: "https://93.184.216.34/redirect-test",
          extraction_goal: "test"
        });
      } catch (err) {
        rejectedErr = err;
      }
      assert.ok(rejectedErr, "Expected toolOffloadScrapeExtract to reject 302 redirect to metadata IP");
      assert.ok(
        /SSRF_BLOCKED/.test(String(rejectedErr.message || rejectedErr)),
        `Expected SSRF_BLOCKED error on 302 redirect, got: ${rejectedErr.message}`
      );
    } finally {
      global.fetch = prevFetch;
      if (prevAllow !== undefined) process.env.FREE_WORKER_ALLOW_LOCAL_SCRAPE = prevAllow;
      if (prevCache !== undefined) process.env.FREE_WORKER_CACHE_ENABLED = prevCache;
      else delete process.env.FREE_WORKER_CACHE_ENABLED;
    }
  });

  // ADV-13 (free-worker-mcp)
  await runTest("ADV-13", "redactSecrets redacts both stripe sk_live_ token and DB password s3cr3t", () => {
    const freeWorker = require(FREE_WORKER_MCP);
    const fakeStripe = ["sk", "live", "51ABC12345678901234567890"].join("_");
    const fakeDbUrl = ["postgres://admin", "s3cr3t@db.host:5432/app"].join(":");
    const input = `stripe=${fakeStripe} db=${fakeDbUrl}`;
    const out = freeWorker.redactSecrets(input);
    assert.ok(!out.includes(fakeStripe), `Stripe token was not redacted: ${out}`);
    assert.ok(!out.includes("s3cr3t"), `DB password s3cr3t was not redacted: ${out}`);
  });

  // ADV-14 (checkpoint-manager)
  await runTest("ADV-14", "Two checkpoints in same second get distinct IDs/sidecar dirs and rollback removes post-checkpoint files", () => {
    const dir = initTempGitRepo("agy-adv14-");
    const fileA = path.join(dir, "src", "index.js");
    fs.writeFileSync(fileA, "module.exports = { v: 1 };\n", "utf8");

    const out1 = execFileSync(process.execPath, [CKPT_MGR, "create", "same-label", "--dir", dir], {
      encoding: "utf8"
    });
    const out2 = execFileSync(process.execPath, [CKPT_MGR, "create", "same-label", "--dir", dir], {
      encoding: "utf8"
    });

    const m1 = out1.match(/ckpt-[0-9T-]+-[a-z0-9-]+/i);
    const m2 = out2.match(/ckpt-[0-9T-]+-[a-z0-9-]+/i);
    assert.ok(m1 && m2, `Could not parse checkpoint IDs:\n1: ${out1}\n2: ${out2}`);
    assert.notStrictEqual(m1[0], m2[0], `Expected distinct checkpoint IDs, both were ${m1[0]}`);

    const postFile = path.join(dir, "post-checkpoint-temp.txt");
    fs.writeFileSync(postFile, "should be removed on rollback\n", "utf8");
    fs.writeFileSync(fileA, "module.exports = { v: 999 };\n", "utf8");

    execFileSync(process.execPath, [CKPT_MGR, "rollback", m1[0], "--dir", dir], {
      encoding: "utf8"
    });

    assert.ok(!fs.existsSync(postFile), "Post-checkpoint file still exists after rollback");
    assert.strictEqual(
      fs.readFileSync(fileA, "utf8"),
      "module.exports = { v: 1 };\n",
      "Existing file was not restored to checkpoint v1 state"
    );
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed (total ${passed + failed})`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
}).finally(() => {
  for (const d of tempDirs) {
    try {
      fs.rmSync(d, { recursive: true, force: true });
    } catch (_) {}
  }
});
