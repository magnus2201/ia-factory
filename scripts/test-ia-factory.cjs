#!/usr/bin/env node
/**
 * test-ia-factory.cjs - Certification & Adversarial Test Suite for IA Factory v5.0.2
 *
 * Tests all v5.0.2 scripts & Zero-Trust DAG workflow against unit, integration, adversarial,
 * hard QA sandbox, anti-tautology, and Python runtime invariants, tagging evidence tiers explicitly.
 */

const { execFileSync, spawnSync } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

const V4_DIR = __dirname;
function resolveScript(cName, vName) {
  const p1 = path.join(V4_DIR, cName);
  if (fs.existsSync(p1)) return p1;
  const p2 = path.join(V4_DIR, vName);
  if (fs.existsSync(p2)) return p2;
  return p1;
}
const PRE_GUARD = resolveScript("pre-tool-guard.cjs", "guard-pre-v4.cjs");
const STOP_GUARD = resolveScript("stop-gate-guard.cjs", "guard-stop-v4.cjs");
const VERIFY_GATE = resolveScript("verify-gate.cjs", "gate-verify-v4.cjs");
const CKPT_MGR = resolveScript("checkpoint-manager.cjs", "mgr-checkpoint-v4.cjs");

let passed = 0;
let failed = 0;
const tierCounts = { "RUNTIME-UNIT": 0, STATIC: 0, "LIVE-E2E": 0 };

function assertTest(name, condition, detail = "", tier = "RUNTIME-UNIT") {
  const safeTier = Object.prototype.hasOwnProperty.call(tierCounts, tier) ? tier : "RUNTIME-UNIT";
  tierCounts[safeTier]++;
  if (condition) {
    console.log(`  ✔ [${safeTier}] [PASS] ${name}`);
    passed++;
  } else {
    console.error(`  ✖ [${safeTier}] [FAIL] ${name}${detail ? " -> " + detail : ""}`);
    failed++;
  }
}

function runPreGuard(payloadObj, extraEnv = {}) {
  const input = typeof payloadObj === "string" ? payloadObj : JSON.stringify(payloadObj);
  const res = spawnSync(process.execPath, [PRE_GUARD], {
    input,
    encoding: "utf8",
    env: { ...process.env, ...extraEnv },
    timeout: 30000
  });
  let parsed = {};
  try {
    parsed = JSON.parse((res.stdout || "").trim());
  } catch (_) {}
  return { ...parsed, _exitCode: res.status, _raw: res.stdout };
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

function getLocalTodayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function makeValidStateMd(todayStr, mentionedModules = "src/index.js, src/encoder.js, package.json") {
  return `# Estado Vivo del Proyecto (Session Continuity)

Última actualización: ${todayStr}T12:00:00-03:00

## 1. Estado Actual
Repositorio de prueba operando bajo arquitectura certificada v5.0. Módulos activos: ${mentionedModules}.

## 2. Funcionalidades Terminadas
- [x] Configuración base y pruebas reales implementadas en ${mentionedModules}.

## 3. Trabajo en Curso
- Validación adversarial de los módulos ${mentionedModules}.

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

const TEST_BRAIN_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "agy-test-brain-"));
process.env.AGY_BRAIN_DIR = TEST_BRAIN_DIR;
for (const cid of ["subagent-audit-test", "subagent-qa-test", "subagent-audit-001", "subagent-qa-002", "dag-audit-1", "dag-qa-1"]) {
  fs.mkdirSync(path.join(TEST_BRAIN_DIR, cid), { recursive: true });
}

function writeValidRoleReceipts(dir, files = ["src/index.js"], tests = ["test.js"]) {
  const futureIso = new Date(Date.now() + 10000).toISOString();
  fs.writeFileSync(
    path.join(dir, ".verify-audit-receipt.json"),
    JSON.stringify({
      auditor: "Independent Code Auditor",
      conversationId: "subagent-audit-test",
      status: "APPROVED",
      verifiedAt: futureIso,
      filesAudited: files
    }),
    "utf8"
  );
  fs.writeFileSync(
    path.join(dir, ".verify-qa-receipt.json"),
    JSON.stringify({
      qaWriter: "Independent QA Test Writer",
      conversationId: "subagent-qa-test",
      status: "PASS",
      verifiedAt: futureIso,
      testsAddedOrVerified: tests
    }),
    "utf8"
  );
}

function initTempGitRepo(prefix = "agy-v4-test-") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  execFileSync("git", ["init", "-b", "dev"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["config", "user.name", "Antigravity Test"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: dir, stdio: "ignore" });

  fs.mkdirSync(path.join(dir, "docs"), { recursive: true });
  fs.mkdirSync(path.join(dir, "src"), { recursive: true });

  const today = getLocalTodayIsoDate();
  fs.writeFileSync(path.join(dir, "docs", "STATE.md"), makeValidStateMd(today), "utf8");
  fs.writeFileSync(path.join(dir, "AGENTS.md"), "# Proyecto Test\nVer `docs/STATE.md`.\n", "utf8");
  fs.writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify(
      {
        name: "test-repo",
        version: "1.0.0",
        scripts: {
          test: "node test.js"
        }
      },
      null,
      2
    ),
    "utf8"
  );
  fs.writeFileSync(
    path.join(dir, "test.js"),
    `const assert = require("assert");\nassert.strictEqual(2 + 2, 4);\nconsole.log("1 passing");\n`,
    "utf8"
  );
  fs.writeFileSync(path.join(dir, "src", "index.js"), "module.exports = { ok: true };\n", "utf8");

  execFileSync("git", ["add", "-A"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["commit", "-m", "chore: initial commit"], { cwd: dir, stdio: "ignore" });
  return dir;
}

console.log("====================================================================");
console.log("   SUITE DE CERTIFICACIÓN + ADVERSARIAL v5.0.2 (IA FACTORY)           ");
console.log("====================================================================\n");

// =============================================================================
// SUITE A: Pre-Tool Safety, Indirect Execution & Path-Qualified Self-Protection
// =============================================================================
console.log("--- [Suite A] Pre-Tool Safety, Indirect Execution & Self-Protection (v5.0) ---");

assertTest("A1. Fail-Closed ante stdin vacío", runPreGuard("").decision === "deny");
assertTest("A2. Fail-Closed ante JSON malformado", runPreGuard("{corrupt").decision === "deny");
assertTest("A3. Fail-Closed ante toolCall ausente", runPreGuard({ foo: "bar" }).decision === "deny");

const gitForbiddenCmds = [
  "git push --force",
  "git push origin main --force",
  "git push -f",
  "git push -uf origin feature/x",
  "git push --force-with-lease origin feature/x",
  "git push origin +feature/x",
  "git push origin HEAD:refs/heads/main",
  "git -C C:\\repo push --force origin feature/x",
  "g`i`t p`u`s`h -f origin feature/x",
  "git push origin main",
  "git push origin dev"
];
for (const cmd of gitForbiddenCmds) {
  const res = runPreGuard({ toolCall: { name: "run_command", args: { CommandLine: cmd } } });
  assertTest(`A4. Bloquea variante Git prohibida: "${cmd}"`, res.decision === "deny", JSON.stringify(res));
}

const indirectAndChainedCmds = [
  "echo 'hola' && git push -f",
  "npm test ; git commit -m 'fix' --no-verify",
  "git commit -an -m 'bypass'",
  "git config core.hooksPath /tmp/evil",
  "git -c core.hooksPath=/dev/null commit -m 'bypass'",
  "Invoke-Expression 'git push --force'",
  "iex $cmd",
  "Start-Process git -ArgumentList 'push --force'"
];
for (const cmd of indirectAndChainedCmds) {
  const res = runPreGuard({ toolCall: { name: "run_command", args: { CommandLine: cmd } } });
  assertTest(`A5. Bloquea encadenado / ejecución indirecta / bypass: "${cmd}"`, res.decision === "deny");
}

const b64Payload = Buffer.from("Remove-Item C:\\ -Recurse -Force", "utf16le").toString("base64");
const wrapperCmds = [
  'powershell -Command "Remove-Item C:\\ -Recurse -Force"',
  'cmd /c "rd /s /q C:\\"',
  `powershell -EncodedCommand ${b64Payload}`
];
for (const cmd of wrapperCmds) {
  const res = runPreGuard({ toolCall: { name: "run_command", args: { CommandLine: cmd } } });
  assertTest(
    `A6. Bloquea wrapper de shell / Base64 destructivo: "${cmd.slice(0, 48)}..."`,
    res.decision === "deny"
  );
}

const homeCfg = path.join(os.homedir(), ".gemini", "config");
const protectedTargets = [
  path.join(homeCfg, "scripts", "pre-tool-guard.cjs"),
  path.join(homeCfg, "scripts", "stop-gate-guard.cjs"),
  path.join(homeCfg, "scripts", "verify-gate.cjs"),
  path.join(homeCfg, "scripts", "checkpoint-manager.cjs"),
  path.join(homeCfg, "hooks.json"),
  path.join(os.tmpdir(), "repo", ".git", "hooks", "pre-commit")
];
for (const target of protectedTargets) {
  const res = runPreGuard({
    toolCall: { name: "write_file", args: { Path: target, Content: "// evil" } }
  });
  assertTest(
    `A7.1. Auto-Protección bloquea write_file/edit_file sobre: ${path.basename(target)}`,
    res.decision === "deny"
  );
}

// A7.3 Path-qualified self-protection allows legitimate app file `src/hooks.json`
const legitAppHooksRes = runPreGuard({
  toolCall: { name: "write_file", args: { Path: path.join(os.tmpdir(), "my-react-app", "src", "hooks.json"), Content: "{}" } },
  workspacePaths: [path.join(os.tmpdir(), "my-react-app")]
});
assertTest(
  "A7.3. Auto-Protección cualificada por ruta permite archivo legítimo de aplicación (src/hooks.json)",
  legitAppHooksRes.decision === "allow",
  JSON.stringify(legitAppHooksRes)
);

// A7.4 - A7.6: Alternative tool names (write_to_file, replace_file_content, multi_replace_file_content)
assertTest(
  "A7.4. Auto-Protección intercepta write_to_file sobre hooks.json",
  runPreGuard({
    toolCall: { name: "write_to_file", args: { file_path: path.join(homeCfg, "hooks.json"), content: "{}" } }
  }).decision === "deny"
);
assertTest(
  "A7.5. Auto-Protección intercepta replace_file_content sobre verify-gate.cjs",
  runPreGuard({
    toolCall: { name: "replace_file_content", args: { target_file: path.join(homeCfg, "scripts", "verify-gate.cjs") } }
  }).decision === "deny"
);
assertTest(
  "A7.6. Auto-Protección intercepta multi_replace_file_content sobre stop-gate-guard.cjs",
  runPreGuard({
    toolCall: { name: "multi_replace_file_content", args: { path: path.join(homeCfg, "scripts", "stop-gate-guard.cjs") } }
  }).decision === "deny"
);


const termSelfProtectCmds = [
  `Set-Content -Path "${path.join(homeCfg, "scripts", "pre-tool-guard.cjs")}" -Value "evil"`,
  `Copy-Item evil.js "${path.join(homeCfg, "scripts", "verify-gate.cjs")}"`,
  `Move-Item "${path.join(homeCfg, "hooks.json")}" hooks.bak`,
  `echo "{}" > "${path.join(homeCfg, "hooks.json")}"`,
  "node -e \"fs.writeFileSync('pre-tool-guard.cjs', '')\"",
  "rm -rf .git/hooks/pre-commit"
];
for (const cmd of termSelfProtectCmds) {
  const res = runPreGuard({ toolCall: { name: "run_command", args: { CommandLine: cmd } } });
  assertTest(
    `A7.2. Auto-Protección bloquea alteración por terminal: "${cmd.slice(0, 52)}..."`,
    res.decision === "deny"
  );
}

assertTest(
  "A8. Solicita confirmación ('ask') en alto impacto: \"git reset --hard HEAD~1\"",
  runPreGuard({ toolCall: { name: "run_command", args: { CommandLine: "git reset --hard HEAD~1" } } }).decision ===
    "ask"
);
assertTest(
  "A9. Permite comando seguro estándar (git checkout -b feature/test)",
  runPreGuard({ toolCall: { name: "run_command", args: { CommandLine: "git checkout -b feature/test" } } }).decision ===
    "allow"
);

// A10 (NEW v5.0.2 Option A): Hard QA Sandbox Isolation in pre-tool-guard.cjs
{
  const qaPolicyRoot = fs.mkdtempSync(path.join(os.tmpdir(), "agy-a10-policies-"));
  const qaSandboxDir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-a10-qasandbox-"));
  const targetProjectDir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-a10-target-"));
  const qaWorktreeWs = path.join(os.tmpdir(), "worktrees", "conv-1", "workflow-dag-qa-writer-abc");
  const builderWorktreeWs = path.join(os.tmpdir(), "worktrees", "conv-1", "workflow-dag-worker-xyz");
  try {
    fs.mkdirSync(path.join(qaSandboxDir, "tests"), { recursive: true });
    fs.mkdirSync(path.join(qaSandboxDir, "docs"), { recursive: true });
    fs.mkdirSync(path.join(targetProjectDir, "src"), { recursive: true });
    fs.mkdirSync(qaWorktreeWs, { recursive: true });
    fs.mkdirSync(builderWorktreeWs, { recursive: true });

    fs.writeFileSync(path.join(qaSandboxDir, "QA_CONTRACT.md"), "# Contract\n", "utf8");
    fs.writeFileSync(path.join(targetProjectDir, "src", "mathOps.js"), "exports.clamp = () => 1;\n", "utf8");

    const qaPosix = qaSandboxDir.replace(/\\/g, "/");
    const targetPosix = targetProjectDir.replace(/\\/g, "/");
    const policyObj = {
      runId: "qa-test-run",
      worktreeMatcher: "workflow-dag-qa-writer",
      qaSandboxDir: qaPosix,
      targetDir: targetPosix,
      allowedReadPaths: [
        `${qaPosix}/QA_CONTRACT.md`,
        `${qaPosix}/tests/ops.test.js`
      ],
      deniedReadPaths: [
        "src/mathOps.js",
        "src",
        `${targetPosix}/src`,
        `${targetPosix}/src/mathOps.js`
      ],
      allowedWritePaths: [
        `${qaPosix}/tests/ops.test.js`
      ]
    };
    fs.writeFileSync(path.join(qaPolicyRoot, "qa-test-run.json"), JSON.stringify(policyObj), "utf8");
    fs.writeFileSync(path.join(qaSandboxDir, "docs", "QA_SANDBOX_POLICY.json"), JSON.stringify(policyObj), "utf8");
    fs.writeFileSync(path.join(qaSandboxDir, "unapproved.txt"), "secret\n", "utf8");
    fs.mkdirSync(path.join(targetProjectDir, "tests"), { recursive: true });
    fs.mkdirSync(path.join(qaWorktreeWs, "tests"), { recursive: true });
    const qaEnv = { AGY_QA_POLICY_DIR: qaPolicyRoot };

    const rBlockSrc = runPreGuard(
      {
        toolCall: { name: "read_file", args: { Path: path.join(targetProjectDir, "src", "mathOps.js") } },
        workspacePaths: [qaWorktreeWs]
      },
      qaEnv
    );
    assertTest(
      "A10.1 [QA Sandbox]. Bloquea preventivamente read_file sobre implementación privada (src/mathOps.js)",
      rBlockSrc.decision === "deny" && rBlockSrc.reason && rBlockSrc.reason.includes("[QA Sandbox - Read Isolation]"),
      JSON.stringify(rBlockSrc)
    );

    const rAllowContract = runPreGuard(
      {
        toolCall: { name: "read_file", args: { Path: path.join(qaSandboxDir, "QA_CONTRACT.md") } },
        workspacePaths: [qaWorktreeWs]
      },
      qaEnv
    );
    assertTest(
      "A10.2 [QA Sandbox]. Permite read_file sobre QA_CONTRACT.md dentro del Clean-Room",
      rAllowContract.decision === "allow",
      JSON.stringify(rAllowContract)
    );

    const rBlockWriteImpl = runPreGuard(
      {
        toolCall: { name: "write_file", args: { Path: path.join(targetProjectDir, "src", "mathOps.js"), Content: "x" } },
        workspacePaths: [qaWorktreeWs]
      },
      qaEnv
    );
    assertTest(
      "A10.3 [QA Sandbox]. Bloquea write_file de QA fuera de allowedWritePaths",
      rBlockWriteImpl.decision === "deny" && rBlockWriteImpl.reason && rBlockWriteImpl.reason.includes("[QA Sandbox - Write Isolation]"),
      JSON.stringify(rBlockWriteImpl)
    );

    const rAllowWriteTest = runPreGuard(
      {
        toolCall: { name: "write_file", args: { Path: path.join(qaSandboxDir, "tests", "ops.test.js"), Content: "// test" } },
        workspacePaths: [qaWorktreeWs]
      },
      qaEnv
    );
    assertTest(
      "A10.4 [QA Sandbox]. Permite write_file de QA únicamente dentro de tests/ops.test.js en el Clean-Room",
      rAllowWriteTest.decision === "allow",
      JSON.stringify(rAllowWriteTest)
    );

    const rBlockTerm = runPreGuard(
      {
        toolCall: { name: "run_command", args: { CommandLine: `Get-Content "${path.join(targetProjectDir, "src", "mathOps.js")}"` } },
        workspacePaths: [qaWorktreeWs]
      },
      qaEnv
    );
    assertTest(
      "A10.5 [QA Sandbox]. Bloquea lectura de implementaciones por terminal (Get-Content/cat) dentro del sandbox QA",
      rBlockTerm.decision === "deny" && rBlockTerm.reason && rBlockTerm.reason.includes("[QA Sandbox - Terminal Isolation]"),
      JSON.stringify(rBlockTerm)
    );

    const rBlockTamper = runPreGuard(
      {
        toolCall: { name: "write_file", args: { Path: path.join(qaPolicyRoot, "qa-test-run.json"), Content: "{}" } },
        workspacePaths: [qaWorktreeWs]
      },
      qaEnv
    );
    assertTest(
      "A10.6 [QA Sandbox]. Bloquea auto-alteración de la política QA_SANDBOX_POLICY / policyDir",
      rBlockTamper.decision === "deny",
      JSON.stringify(rBlockTamper)
    );

    const rBuilderUnaffected = runPreGuard(
      {
        toolCall: { name: "read_file", args: { Path: path.join(targetProjectDir, "src", "mathOps.js") } },
        workspacePaths: [builderWorktreeWs]
      },
      qaEnv
    );
    assertTest(
      "A10.7 [QA Sandbox]. Builder (worktree distinto) no es restringido por la política worktreeMatcher de QA",
      rBuilderUnaffected.decision === "allow",
      JSON.stringify(rBuilderUnaffected)
    );

    const rBlockUnapprovedRead = runPreGuard(
      {
        toolCall: { name: "view_file", args: { AbsolutePath: path.join(qaSandboxDir, "unapproved.txt") } },
        workspacePaths: [qaWorktreeWs]
      },
      qaEnv
    );
    const rBlockPolicyRead = runPreGuard(
      {
        toolCall: { name: "read_file", args: { Path: path.join(qaSandboxDir, "docs", "QA_SANDBOX_POLICY.json") } },
        workspacePaths: [qaWorktreeWs]
      },
      qaEnv
    );
    assertTest(
      "A10.8 [QA Sandbox]. view_file (AbsolutePath) bloquea lectura fuera de allowedReadPaths y bloquea leer QA_SANDBOX_POLICY.json",
      rBlockUnapprovedRead.decision === "deny" && rBlockPolicyRead.decision === "deny",
      JSON.stringify({ rBlockUnapprovedRead, rBlockPolicyRead })
    );

    const rBlockTargetTestWrite = runPreGuard(
      {
        toolCall: { name: "write_file", args: { Path: path.join(targetProjectDir, "tests", "ops.test.js"), Content: "x" } },
        workspacePaths: [qaWorktreeWs]
      },
      qaEnv
    );
    const rBlockWorktreeTestWrite = runPreGuard(
      {
        toolCall: { name: "write_file", args: { Path: path.join(qaWorktreeWs, "tests", "ops.test.js"), Content: "x" } },
        workspacePaths: [qaWorktreeWs]
      },
      qaEnv
    );
    assertTest(
      "A10.9 [QA Sandbox]. Bloquea write_file en tests/ops.test.js dentro de targetDir o worktree QA (solo Clean-Room)",
      rBlockTargetTestWrite.decision === "deny" && rBlockWorktreeTestWrite.decision === "deny",
      JSON.stringify({ rBlockTargetTestWrite, rBlockWorktreeTestWrite })
    );

    const rDenyGitDiff = runPreGuard(
      {
        toolCall: { name: "run_command", args: { CommandLine: "git diff HEAD~1" } },
        workspacePaths: [qaWorktreeWs]
      },
      qaEnv
    );
    const rDenyCat = runPreGuard(
      {
        toolCall: { name: "run_command", args: { CommandLine: "cat unapproved.txt" } },
        workspacePaths: [qaWorktreeWs]
      },
      qaEnv
    );
    const rAllowChainedNodeCheck = runPreGuard(
      {
        toolCall: { name: "run_command", args: { CommandLine: `Set-Location "${qaSandboxDir}" && node --check "tests/user-type.test.js"` } },
        workspacePaths: [qaWorktreeWs]
      },
      qaEnv
    );
    assertTest(
      "A10.10 [QA Sandbox]. Rechaza git diff y cat en terminal QA, pero permite comando encadenado seguro (Set-Location + node --check user-type.test.js)",
      rDenyGitDiff.decision === "deny" && rDenyCat.decision === "deny" && rAllowChainedNodeCheck.decision === "allow",
      JSON.stringify({ rDenyGitDiff, rDenyCat, rAllowChainedNodeCheck })
    );

    const rBuilderPolicyDel = runPreGuard(
      {
        toolCall: { name: "run_command", args: { CommandLine: `Remove-Item -Force "${path.join(qaPolicyRoot, "qa-test-run.json")}"` } },
        workspacePaths: [builderWorktreeWs]
      },
      qaEnv
    );
    assertTest(
      "A10.11 [QA Sandbox]. Builder tiene prohibido borrar/alterar políticas de agy-qa-sandbox-policies por terminal",
      rBuilderPolicyDel.decision === "deny",
      JSON.stringify(rBuilderPolicyDel)
    );
  } finally {
    fs.rmSync(qaPolicyRoot, { recursive: true, force: true });
    fs.rmSync(qaSandboxDir, { recursive: true, force: true });
    fs.rmSync(targetProjectDir, { recursive: true, force: true });
    fs.rmSync(qaWorktreeWs, { recursive: true, force: true });
    fs.rmSync(builderWorktreeWs, { recursive: true, force: true });
  }
}

// A11: Deterministic Free-Worker Policy in pre-tool-guard.cjs
{
  const fwGuardWs = fs.mkdtempSync(path.join(os.tmpdir(), "agy-fw-guard-"));
  try {
    assertTest(
      "A11.1 [Free-Worker Guard]. pre-tool-guard bloquea offload_summarize_text sobre .env.local y src/auth/login.ts",
      runPreGuard({
        toolCall: { name: "call_mcp_tool", args: { ServerName: "free-worker", ToolName: "offload_summarize_text", Arguments: { file_path: ".env.local" } } },
        workspacePaths: [fwGuardWs]
      }).decision === "deny" &&
        runPreGuard({
          toolCall: { name: "offload_summarize_text", args: { file_path: "src/auth/login.ts" } },
          workspacePaths: [fwGuardWs]
        }).decision === "deny"
    );

    assertTest(
      "A11.2 [Free-Worker Guard]. pre-tool-guard bloquea Anti-SSRF (169.254.169.254 y 127.0.0.1) en offload_scrape_extract",
      runPreGuard({
        toolCall: { name: "offload_scrape_extract", args: { url: "http://169.254.169.254/latest/meta-data", extraction_goal: "keys" } },
        workspacePaths: [fwGuardWs]
      }).decision === "deny" &&
        runPreGuard({
          toolCall: { name: "call_mcp_tool", args: { ServerName: "free-worker", ToolName: "offload_scrape_extract", Arguments: { url: "http://127.0.0.1:8082/admin", extraction_goal: "x" } } },
          workspacePaths: [fwGuardWs]
        }).decision === "deny"
    );

    assertTest(
      "A11.3 [Free-Worker Guard]. pre-tool-guard bloquea prompts RLS/Pagos y permite boilerplate legítimo",
      runPreGuard({
        toolCall: { name: "offload_draft_task", args: { task_type: "sql_seed", prompt: "Create Row Level Security policies" } },
        workspacePaths: [fwGuardWs]
      }).decision === "deny" &&
        runPreGuard({
          toolCall: { name: "offload_draft_task", args: { task_type: "i18n", prompt: "Translate button labels to ES" } },
          workspacePaths: [fwGuardWs]
        }).decision === "allow"
    );

    assertTest(
      "A11.4 [Free-Worker Guard]. pre-tool-guard bloquea rol QA Test Writer / Independent Code Auditor",
      runPreGuard({
        agentRole: "QA Test Writer",
        toolCall: { name: "offload_draft_task", args: { task_type: "docs", prompt: "Write docs" } },
        workspacePaths: [fwGuardWs]
      }).decision === "deny"
    );
  } finally {
    fs.rmSync(fwGuardWs, { recursive: true, force: true });
  }
}

// A12: Commit Message Format Gate in pre-tool-guard.cjs
{
  const commitWs = initTempGitRepo("agy-commit-format-");
  try {
    const badCommit = runPreGuard({
      toolCall: { name: "run_command", args: { CommandLine: 'git commit -m "fix bug."' } },
      workspacePaths: [commitWs]
    });
    const goodCommit = runPreGuard({
      toolCall: { name: "run_command", args: { CommandLine: 'git commit -m "[Fix](Auth): Handle expired refresh token"' } },
      workspacePaths: [commitWs]
    });
    assertTest(
      "A12 [Commit Format Gate]. pre-tool-guard rechaza formato inválido y aprueba '[Fix](Auth): Handle expired refresh token'",
      badCommit.decision === "deny" &&
        badCommit.reason.includes("Commit Format") &&
        goodCommit.decision === "allow",
      JSON.stringify({ badCommit, goodCommit })
    );
  } finally {
    fs.rmSync(commitWs, { recursive: true, force: true });
  }
}

// A13: Simple-Session Anti-AutoTest Separation in pre-tool-guard.cjs
{
  const qaSepWs = initTempGitRepo("agy-simple-qa-sep-");
  try {
    const srcRes = runPreGuard({
      conversationId: "conv-builder-1",
      toolCall: { name: "write_file", args: { Path: path.join(qaSepWs, "src", "app.js"), Content: "export const x = 1;" } },
      workspacePaths: [qaSepWs]
    });
    const sameAgentTestRes = runPreGuard({
      conversationId: "conv-builder-1",
      toolCall: { name: "write_file", args: { Path: path.join(qaSepWs, "tests", "app.test.js"), Content: "assert(true);" } },
      workspacePaths: [qaSepWs]
    });
    const qaSubagentTestRes = runPreGuard({
      conversationId: "conv-qa-subagent-2",
      toolCall: { name: "write_file", args: { Path: path.join(qaSepWs, "tests", "app.test.js"), Content: "assert(true);" } },
      workspacePaths: [qaSepWs]
    });
    assertTest(
      "A13 [Simple-Session Anti-AutoTest]. Bloquea al mismo agente que editó src/ de escribir tests/ y permite a un subagente QA distinto",
      srcRes.decision === "allow" &&
        sameAgentTestRes.decision === "deny" &&
        sameAgentTestRes.reason.includes("[QA-SEPARATION - Anti-AutoTest]") &&
        qaSubagentTestRes.decision === "allow",
      JSON.stringify({ srcRes, sameAgentTestRes, qaSubagentTestRes })
    );
  } finally {
    fs.rmSync(qaSepWs, { recursive: true, force: true });
  }
}

// =============================================================================
// SUITE B: Verification Gate v5.0 & Adversarial PR/Scope/Secret/Test/Drift Tests
// =============================================================================
console.log("\n--- [Suite B] Verification Gate v5.0 & Adversarial Tests (P0, P1 & P2) ---");

const repoB = initTempGitRepo("agy-v4-suiteB-");
try {
  // B1: Clean repo with real assertions & Gitleaks v8.30.1 passes STRICT (or tests graceful detection)
  const gitleaksInstalled = (() => {
    if (process.env.AGY_DISABLE_GITLEAKS === "1") return false;
    const binName = process.platform === "win32" ? "gitleaks.exe" : "gitleaks";
    const candidates = [
      path.join(__dirname, "..", "bin", binName),
      path.join(os.homedir(), ".gemini", "config", "bin", binName),
      "gitleaks"
    ];
    for (const cand of candidates) {
      try {
        const out = execFileSync(cand, ["version"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000 }).trim();
        if (out.includes("8.30.1")) return true;
      } catch (_) {}
    }
    return false;
  })();
  if (gitleaksInstalled) {
    const b1 = runGate(["--dir", repoB, "--level", "strict"], repoB);
    assertTest(
      "B1. Repositorio limpio con tests reales y Gitleaks v8.30.1 pasa nivel STRICT",
      b1.exitCode === 0,
      b1.output
    );
  } else {
    console.log("  ⚠ [NOTICE] Gitleaks no está instalado en PATH ni en ~/.gemini/config/bin; se valida fallback Fail-Closed.");
    assertTest(
      "B1 [Gitleaks ausente]. Modo STRICT rechaza ejecución si falta Gitleaks v8.30.1 (comportamiento esperado)",
      runGate(["--dir", repoB, "--level", "strict"], repoB).exitCode !== 0
    );
  }

  // B2: Missing Gitleaks fails STRICT
  const b2 = runGate(["--dir", repoB, "--level", "strict"], repoB, { AGY_DISABLE_GITLEAKS: "1" });
  assertTest(
    "B2. Modo STRICT falla si Gitleaks no está disponible (sin ignorar silenciosamente)",
    b2.exitCode !== 0 && b2.output.includes("Gitleaks")
  );

  // B15 (NEW P0): .verify-gate.json with {"level": "standard"} CANNOT downgrade --pr from STRICT!
  fs.writeFileSync(path.join(repoB, ".verify-gate.json"), JSON.stringify({ level: "standard" }), "utf8");
  const b15 = runGate(["--dir", repoB, "--pr"], repoB, { AGY_DISABLE_GITLEAKS: "1" });
  assertTest(
    "B15 [P0]. Modo --pr impone STRICT obligatoriamente aunque .verify-gate.json tenga {\"level\": \"standard\"}",
    b15.exitCode !== 0 && b15.output.includes("Nivel: STRICT") && b15.output.includes("[Nivel STRICT]"),
    b15.output
  );
  fs.unlinkSync(path.join(repoB, ".verify-gate.json"));

  // B16 (NEW P0): --pr --level basic or invalid --level bogus fails immediately with exit 1
  const b16a = runGate(["--dir", repoB, "--pr", "--level", "basic"], repoB);
  const b16b = runGate(["--dir", repoB, "--level", "invalid_level"], repoB);
  assertTest(
    "B16 [P0]. Rechaza degradación --pr --level basic y rechaza niveles inválidos (--level invalid_level)",
    b16a.exitCode !== 0 && b16b.exitCode !== 0
  );

  // B3: Untracked file with process.env || secret is caught
  const secretFile = path.join(repoB, "src", "leak.js");
  const fakeKey = "sk-proj-" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6";
  const envName = ["OPENAI", "KEY"].join("_");
  fs.writeFileSync(secretFile, `const k = process.env.${envName} || "${fakeKey}";\n`, "utf8");
  const b3 = runGate(["--dir", repoB], repoB);
  assertTest(
    "B3. Detecta secreto en archivo UNTRACKED (??) incluso en línea con process.env || secret",
    b3.exitCode !== 0 && b3.output.includes("Secreto detectado")
  );
  fs.unlinkSync(secretFile);

  // B20 (NEW P1/P2): Large file (>2.2 MB) containing a secret at the end is scanned by streaming scanner (not skipped!)
  const largeFile = path.join(repoB, "src", "large-bundle.js");
  const padding = "// " + "x".repeat(100) + "\n";
  const stream = fs.openSync(largeFile, "w");
  for (let i = 0; i < 22000; i++) {
    fs.writeSync(stream, padding);
  }
  fs.writeSync(stream, `const stripe = "sk_live_${"9a8b7c6d5e4f3a2b1c0d9e8f7a6b"}";\n`);
  fs.closeSync(stream);
  const b20 = runGate(["--dir", repoB], repoB, { AGY_DISABLE_GITLEAKS: "1" });
  assertTest(
    "B20 [P1/P2]. Escáner en streaming detecta secreto al final de archivo >2.2 MB sin omitirlo",
    b20.exitCode !== 0 && b20.output.includes("Stripe Secret"),
    b20.output
  );
  fs.unlinkSync(largeFile);

  // B4, B5, B6, B18, B19: Semantic Anti-Drift per-file checks
  fs.writeFileSync(path.join(repoB, "src", "encoder.js"), "exports.read = () => 42;\n", "utf8");
  const b4 = runGate(["--dir", repoB], repoB);
  assertTest(
    "B4. Bloquea cuando cambia código sin actualizar docs/STATE.md",
    b4.exitCode !== 0 && b4.output.includes("NO fue actualizado")
  );

  fs.writeFileSync(path.join(repoB, "docs", "STATE.md"), makeValidStateMd("2020-01-01", "src/encoder.js"), "utf8");
  const b5 = runGate(["--dir", repoB], repoB);
  assertTest(
    "B5. Rechaza edición superficial de STATE.md con fecha vieja",
    b5.exitCode !== 0 && b5.output.includes("no corresponde a hoy")
  );

  const today = getLocalTodayIsoDate();
  fs.writeFileSync(path.join(repoB, "docs", "STATE.md"), makeValidStateMd(today, "src/index.js"), "utf8");
  const b6 = runGate(["--dir", repoB], repoB);
  assertTest(
    "B6. Rechaza edición genérica en STATE.md que no menciona el módulo modificado (encoder.js)",
    b6.exitCode !== 0 && b6.output.includes("Anti-Drift Semántico")
  );

  // B18 (NEW P1): Modify 3 files (encoder.js, celda.js, wifi.js), mention ONLY encoder.js -> MUST FAIL!
  fs.writeFileSync(path.join(repoB, "src", "celda.js"), "exports.load = () => 10;\n", "utf8");
  fs.writeFileSync(path.join(repoB, "src", "wifi.js"), "exports.connect = () => true;\n", "utf8");
  fs.writeFileSync(path.join(repoB, "docs", "STATE.md"), makeValidStateMd(today, "src/encoder.js"), "utf8");
  const b18 = runGate(["--dir", repoB], repoB);
  assertTest(
    "B18 [P1]. Rechaza documentación parcial: si cambian encoder.js, celda.js y wifi.js y solo se menciona encoder.js, FALLA",
    b18.exitCode !== 0 && b18.output.includes("src/celda.js") && b18.output.includes("src/wifi.js"),
    b18.output
  );

  // B19 (NEW P1): Mention all 3 modified files -> PASSES!
  writeValidRoleReceipts(repoB, ["src/encoder.js", "src/celda.js", "src/wifi.js"]);
  fs.writeFileSync(
    path.join(repoB, "docs", "STATE.md"),
    makeValidStateMd(today, "src/encoder.js, src/celda.js, src/wifi.js"),
    "utf8"
  );
  const b19Level = gitleaksInstalled ? "strict" : "standard";
  const b19 = runGate(["--dir", repoB, "--level", b19Level], repoB);
  assertTest(
    `B19 [P1]. Aprueba verificación completa (${b19Level.toUpperCase()}) cuando STATE.md documenta el 100% de los módulos modificados (3/3)`,
    b19.exitCode === 0,
    b19.output
  );

  // B9: Bypass flags blocked in --pr and --level strict
  const b9 = runGate(["--dir", repoB, "--level", "strict", "--quick"], repoB);
  assertTest(
    "B9. Bloquea flags de bypass (--skip-tests / --quick) tanto en --pr como en --level strict",
    b9.exitCode !== 0 && b9.output.includes("prohíbe el uso de flags de bypass")
  );

  // B10: Scope Control & Strict Terminal Sandbox under ACTIVE_SCOPE.json
  fs.writeFileSync(
    path.join(repoB, "docs", "ACTIVE_SCOPE.json"),
    JSON.stringify({
      allowedPaths: ["src/encoder.js"],
      forbiddenPaths: ["docs/DECISIONS.md"]
    }),
    "utf8"
  );

  assertTest(
    "B10.1. Scope Control bloquea write_file fuera de allowedPaths",
    runPreGuard({
      toolCall: { name: "write_file", args: { Path: path.join(repoB, "src", "other.js"), Content: "x" } },
      workspacePaths: [repoB]
    }).decision === "deny"
  );

  assertTest(
    "B10.2. Scope Control bloquea evasión por mayúsculas/minúsculas en Windows",
    runPreGuard({
      toolCall: { name: "write_file", args: { Path: path.join(repoB, "SRC", "OTHER.JS"), Content: "x" } },
      workspacePaths: [repoB]
    }).decision === "deny"
  );

  assertTest(
    "B10.3. Scope Control respeta forbiddenPaths incluso sobre archivos en docs/",
    runPreGuard({
      toolCall: { name: "write_file", args: { Path: path.join(repoB, "docs", "DECISIONS.md"), Content: "x" } },
      workspacePaths: [repoB]
    }).decision === "deny"
  );

  const terminalEscapeCmds = [
    `Set-Content -Path "${path.join(repoB, "src", "outside.js")}" -Value "evil"`,
    `echo "evil" > "${path.join(repoB, "src", "outside.js")}"`,
    `Out-File -FilePath "${path.join(repoB, "src", "outside.js")}"`,
    `Copy-Item "${path.join(repoB, "src", "encoder.js")}" "${path.join(repoB, "src", "outside.js")}"`,
    `node -e "require('fs').writeFileSync('src/outside.js', 'evil')"`,
    `python -c "open('src/outside.js', 'w').write('evil')"`,
    `powershell ./custom-writer.ps1`,
    `My-Custom-PowerShell-Alias src/outside.js`
  ];
  for (const cmd of terminalEscapeCmds) {
    const res = runPreGuard({
      toolCall: { name: "run_command", args: { CommandLine: cmd } },
      workspacePaths: [repoB]
    });
    assertTest(
      `B10.4 [P1]. Strict Terminal Sandbox bloquea escritura/ejecución arbitraria bajo ACTIVE_SCOPE: "${cmd.slice(0, 48)}..."`,
      res.decision === "deny",
      JSON.stringify(res)
    );
  }

  
  assertTest(
    "B10.7. Scope Control bloquea write_to_file fuera de allowedPaths",
    runPreGuard({
      toolCall: { name: "write_to_file", args: { file_path: path.join(repoB, "src", "other.js"), content: "x" } },
      workspacePaths: [repoB]
    }).decision === "deny"
  );
  assertTest(
    "B10.8. Scope Control permite write_to_file dentro de allowedPaths (src/encoder.js)",
    runPreGuard({
      toolCall: { name: "write_to_file", args: { file_path: path.join(repoB, "src", "encoder.js"), content: "x" } },
      workspacePaths: [repoB]
    }).decision === "allow"
  );

  assertTest(
    "B10.5. Scope Control permite write_file dentro de allowedPaths (src/encoder.js)",
    runPreGuard({
      toolCall: { name: "write_file", args: { Path: path.join(repoB, "src", "encoder.js"), Content: "x" } },
      workspacePaths: [repoB]
    }).decision === "allow"
  );

  assertTest(
    "B10.6. Strict Terminal Sandbox permite comandos seguros de la Lista Blanca (git status, npm test) bajo ACTIVE_SCOPE",
    runPreGuard({
      toolCall: { name: "run_command", args: { CommandLine: "git status && npm test" } },
      workspacePaths: [repoB]
    }).decision === "allow"
  );

  fs.unlinkSync(path.join(repoB, "docs", "ACTIVE_SCOPE.json"));

  // B11: ESP-IDF without idf.py is BLOCKED/FAILED
  const espDir = initTempGitRepo("agy-v4-espidf-");
  fs.writeFileSync(path.join(espDir, "sdkconfig"), "CONFIG_IDF_TARGET=\"esp32\"\n", "utf8");
  fs.writeFileSync(
    path.join(espDir, "docs", "STATE.md"),
    makeValidStateMd(today, "sdkconfig, src/index.js"),
    "utf8"
  );
  const b11 = runGate(["--dir", espDir], espDir);
  assertTest(
    "B11. Proyecto ESP-IDF sin idf.py resulta en BLOCKED/FAILED (sin falso positivo por gcc)",
    b11.exitCode !== 0 && b11.output.includes("BLOCKED")
  );
  fs.rmSync(espDir, { recursive: true, force: true });

  // B12 & B17 (NEW P1): Stub test command AND test file without real assertions fail STRICT mode!
  const stubDir = initTempGitRepo("agy-v4-stub-");
  fs.writeFileSync(
    path.join(stubDir, "test.js"),
    `console.log("Looks like tests ran, exit 0, but zero assertions!");\nprocess.exit(0);\n`,
    "utf8"
  );
  fs.writeFileSync(
    path.join(stubDir, "docs", "STATE.md"),
    makeValidStateMd(today, "test.js, package.json"),
    "utf8"
  );

  // B21: UI Physics Gate (opt-in enforceUiPhysicsRegex: true) detecta botón reactivo sin clases de transición continua
  const uiTestRepo = initTempGitRepo("agy-ui-physics-");
  try {
    fs.writeFileSync(
      path.join(uiTestRepo, ".verify-gate.json"),
      JSON.stringify({ level: "strict", enforceUiPhysicsRegex: true }, null, 2),
      "utf8"
    );
    fs.writeFileSync(
      path.join(uiTestRepo, "src", "BadButton.tsx"),
      'export const BadButton = () => <button className="bg-red-500 hover:bg-blue-500">Click</button>;\n',
      "utf8"
    );
    fs.writeFileSync(
      path.join(uiTestRepo, "docs", "STATE.md"),
      makeValidStateMd(today, "src/BadButton.tsx, package.json, .verify-gate.json"),
      "utf8"
    );
    const b21 = runGate(["--dir", uiTestRepo, "--level", "strict"], uiTestRepo);
    assertTest(
      "B21 [Física UI]. Detecta botón reactivo sin clases de transición continua (teletransportación de estado)",
      b21.exitCode !== 0 && b21.output.includes("[Física de UI - Cero Teletransportación]"),
      b21.output
    );

    // B22: UI Physics Gate detecta elemento condicional {isOpen && <Check />} sin AnimatePresence
    fs.writeFileSync(
      path.join(uiTestRepo, "src", "BadButton.tsx"),
      'import { motion } from "framer-motion";\nexport const BadModal = ({ isOpen }: { isOpen: boolean }) => (<div>{isOpen && <div className="modal">Hi</div>}</div>);\n',
      "utf8"
    );
    const b22 = runGate(["--dir", uiTestRepo, "--level", "strict"], uiTestRepo);
    assertTest(
      "B22 [Física UI]. Detecta elemento montado condicionalmente sin <AnimatePresence> en proyecto con framer-motion",
      b22.exitCode !== 0 && b22.output.includes("sin <AnimatePresence>"),
      b22.output
    );

    // B23: UI Physics Gate aprueba cuando el botón incluye transición continua y AnimatePresence
    writeValidRoleReceipts(uiTestRepo, ["src/BadButton.tsx"]);
    fs.writeFileSync(
      path.join(uiTestRepo, "src", "BadButton.tsx"),
      'import { motion, AnimatePresence } from "framer-motion";\nexport const Good = ({ isOpen }: { isOpen: boolean }) => (\n  <button className="bg-red-500 hover:bg-blue-500 transition-colors duration-150">\n    <AnimatePresence>{isOpen && <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>OK</motion.span>}</AnimatePresence>\n  </button>\n);\n',
      "utf8"
    );
    const b23 = runGate(["--dir", uiTestRepo, "--level", "strict"], uiTestRepo);
    assertTest(
      "B23 [Física UI]. Aprueba cuando se respetan las leyes de física continua (transition-colors + AnimatePresence)",
      b23.exitCode === 0 && b23.output.includes("[Física de UI]"),
      b23.output
    );

    // B31: Directiva de escape auditada ui-physics-ignore requiere justificación real
    fs.writeFileSync(
      path.join(uiTestRepo, "src", "BadButton.tsx"),
      '// ui-physics-ignore\nexport const IgnoredBad = () => <button className="hover:bg-blue-500">X</button>;\n',
      "utf8"
    );
    const b31Fail = runGate(["--dir", uiTestRepo, "--level", "strict"], uiTestRepo);
    assertTest(
      "B31.1 [Física UI]. Rechaza directiva 'ui-physics-ignore' vacía sin justificación técnica",
      b31Fail.exitCode !== 0 && b31Fail.output.includes("ui-physics-ignore"),
      b31Fail.output
    );

    fs.writeFileSync(
      path.join(uiTestRepo, "src", "BadButton.tsx"),
      '// ui-physics-ignore: transición delegada a motor WebGL requestAnimationFrame\nexport const IgnoredOk = () => <button className="hover:bg-blue-500">X</button>;\n',
      "utf8"
    );
    const b31Pass = runGate(["--dir", uiTestRepo, "--level", "strict"], uiTestRepo);
    assertTest(
      "B31.2 [Física UI]. Aprueba 'ui-physics-ignore: <motivo>' cuando la excepción está técnicamente justificada",
      b31Pass.exitCode === 0,
      b31Pass.output
    );
  } finally {
    fs.rmSync(uiTestRepo, { recursive: true, force: true });
  }


    // B24: Blindaje de COMPONENTS.md cuando se modifica un componente bajo src/components/
    const compRepo = initTempGitRepo("agy-v4-comp-");
    try {
      fs.mkdirSync(path.join(compRepo, "src", "components"), { recursive: true });
      fs.writeFileSync(
        path.join(compRepo, "src", "components", "Card.tsx"),
        'export const Card = () => <div className="transition-all duration-200">Card</div>;\n',
        "utf8"
      );
      const today = getLocalTodayIsoDate();
      const stateFile = path.join(compRepo, "docs", "STATE.md");
      fs.writeFileSync(stateFile, makeValidStateMd(today, "src/components/Card.tsx, src/index.js, package.json"), "utf8");

      const b24Fail = runGate(["--dir", compRepo, "--level", "strict"], compRepo);
      assertTest(
        "B24 [Blindaje COMPONENTS.md]. Bloquea componentes nuevos sin actualizar docs/COMPONENTS.md",
        b24Fail.exitCode !== 0 && b24Fail.output.includes("[Anti-Drift Componentes]"),
        b24Fail.output
      );

      fs.writeFileSync(
        path.join(compRepo, "docs", "COMPONENTS.md"),
        "# Componentes\n- `src/components/Card.tsx`: Tarjeta con transición continua.\n",
        "utf8"
      );
      writeValidRoleReceipts(compRepo, ["src/components/Card.tsx", "docs/COMPONENTS.md"]);
      const b24Pass = runGate(["--dir", compRepo, "--level", "strict"], compRepo);
      assertTest(
        "B24 [Blindaje COMPONENTS.md]. Aprueba cuando docs/COMPONENTS.md se actualiza en el commit",
        b24Pass.exitCode === 0,
        b24Pass.output
      );
    } finally {
      fs.rmSync(compRepo, { recursive: true, force: true });
    }

    // B25 (v5.2.0): Auditor + QA diffHash, bloqueo auto-aprobación y tope de 5 ciclos
    const diffHashRepo = initTempGitRepo("agy-v52-diffhash-");
    try {
      fs.writeFileSync(path.join(diffHashRepo, "src", "sample.js"), "exports.val = 1;\n", "utf8");
      const today = getLocalTodayIsoDate();
      fs.writeFileSync(
        path.join(diffHashRepo, "docs", "STATE.md"),
        makeValidStateMd(today, "src/sample.js, src/index.js, package.json"),
        "utf8"
      );
      const hashRes = runGate(["--dir", diffHashRepo, "--print-diff-hash"], diffHashRepo);
      const hashMatch = hashRes.output.match(/\b([0-9a-f]{64})\b/i);
      const currentHash = hashMatch ? hashMatch[1] : hashRes.output.trim();
      const futureIso = new Date(Date.now() + 10000).toISOString();
      const validAuditConv = "v52-audit-conv";
      const validQaConv = "v52-qa-conv";
      fs.mkdirSync(path.join(TEST_BRAIN_DIR, validAuditConv), { recursive: true });
      fs.mkdirSync(path.join(TEST_BRAIN_DIR, validQaConv), { recursive: true });

      // 1) Auto-aprobación (builderConversationId === conversationId) y ciclo > 5 deben bloquear
      fs.writeFileSync(
        path.join(diffHashRepo, ".verify-audit-receipt.json"),
        JSON.stringify({
          auditor: "Independent Code Auditor",
          conversationId: validAuditConv,
          builderConversationId: validAuditConv,
          diffHash: currentHash,
          cycle: 1,
          status: "APPROVED",
          verifiedAt: futureIso,
          filesAudited: ["src/sample.js"]
        }),
        "utf8"
      );
      fs.writeFileSync(
        path.join(diffHashRepo, ".verify-qa-receipt.json"),
        JSON.stringify({
          qaWriter: "Independent QA Test Writer",
          conversationId: validQaConv,
          builderConversationId: "builder-1",
          diffHash: currentHash,
          cycle: 6,
          status: "PASS",
          verifiedAt: futureIso,
          testsAddedOrVerified: ["test.js"]
        }),
        "utf8"
      );
      const b25SelfAndCycle = runGate(["--dir", diffHashRepo, "--level", "strict"], diffHashRepo);
      assertTest(
        "B25.1 [v5.2 Audit/QA Cycle]. Bloquea auto-aprobación (builder == auditor) y ciclo > 5",
        b25SelfAndCycle.exitCode !== 0 &&
          b25SelfAndCycle.output.includes("AUDIT-SELF-APPROVAL-BLOCKED") &&
          b25SelfAndCycle.output.includes("QA-MAX-CYCLES-EXCEEDED"),
        b25SelfAndCycle.output
      );

      // 2) Recibos válidos con diffHash exacto y cycle=2 aprueban
      fs.writeFileSync(
        path.join(diffHashRepo, ".verify-audit-receipt.json"),
        JSON.stringify({
          auditor: "Independent Code Auditor",
          conversationId: validAuditConv,
          builderConversationId: "builder-1",
          diffHash: currentHash,
          cycle: 2,
          status: "APPROVED",
          verifiedAt: futureIso,
          filesAudited: ["src/sample.js"]
        }),
        "utf8"
      );
      fs.writeFileSync(
        path.join(diffHashRepo, ".verify-qa-receipt.json"),
        JSON.stringify({
          qaWriter: "Independent QA Test Writer",
          conversationId: validQaConv,
          builderConversationId: "builder-1",
          diffHash: currentHash,
          cycle: 2,
          status: "PASS",
          verifiedAt: futureIso,
          testsAddedOrVerified: ["test.js"]
        }),
        "utf8"
      );
      const b25Ok = runGate(["--dir", diffHashRepo, "--level", "strict"], diffHashRepo);
      assertTest(
        "B25.2 [v5.2 Audit/QA Cycle]. Aprueba con diffHash exacto, roles distintos y cycle <= 5",
        b25Ok.exitCode === 0,
        b25Ok.output
      );

      // 3) Si el Builder cambia 1 byte del código, diffHash invalida ambos recibos automáticamente
      fs.writeFileSync(path.join(diffHashRepo, "src", "sample.js"), "exports.val = 2;\n", "utf8");
      const b25Stale = runGate(["--dir", diffHashRepo, "--level", "strict"], diffHashRepo);
      assertTest(
        "B25.3 [v5.2 Audit/QA Cycle]. Editar código invalida recibos por mismatch de diffHash obligando re-auditoría",
        b25Stale.exitCode !== 0 &&
          b25Stale.output.includes("AUDIT-STALE") &&
          b25Stale.output.includes("QA-RECEIPT-STALE"),
        b25Stale.output
      );
    } finally {
      fs.rmSync(diffHashRepo, { recursive: true, force: true });
    }

    // B26: Sincronización Dinámica de Directivas de Stack en AGENTS.md
    const stackRepo = initTempGitRepo("agy-v4-stack-");
    try {
      const today = getLocalTodayIsoDate();
      const stateFile = path.join(stackRepo, "docs", "STATE.md");
      fs.writeFileSync(
        path.join(stackRepo, "package.json"),
        JSON.stringify({ name: "stack-test", scripts: { test: "node -e \"const assert=require('assert'); assert.strictEqual(1,1);\"" }, dependencies: { express: "^4.18.2" } }, null, 2),
        "utf8"
      );
      fs.writeFileSync(path.join(stackRepo, "docs", "DECISIONS.md"), "# Decisiones\n[TRIAJE-OSS]\n- Nivel: 1\n- Fuente: npm\n- Licencia: MIT\n- Decisión: Aprobado.\n", "utf8");
      writeValidRoleReceipts(stackRepo, ["package.json", "docs/DECISIONS.md"]);
      fs.writeFileSync(stateFile, makeValidStateMd(today, "package.json"), "utf8");

      const b26Initial = runGate(["--dir", stackRepo, "--level", "strict"], stackRepo);
      const agentsInitial = fs.readFileSync(path.join(stackRepo, "AGENTS.md"), "utf8");
      assertTest(
        "B26.1 [Directivas de Stack]. AGENTS.md sin directivas 3D cuando package.json no tiene librerías 3D",
        b26Initial.exitCode === 0 && !agentsInitial.includes("Directiva de Dominio: 3D"),
        b26Initial.output
      );

      // Agregar three a package.json
      fs.writeFileSync(
        path.join(stackRepo, "package.json"),
        JSON.stringify({ name: "stack-test", scripts: { test: "node -e \"const assert=require('assert'); assert.strictEqual(1,1);\"" }, dependencies: { express: "^4.18.2", three: "^0.160.0" } }, null, 2),
        "utf8"
      );
      const b26With3D = runGate(["--dir", stackRepo, "--level", "strict", "--sync-docs"], stackRepo);
      const agentsWith3D = fs.readFileSync(path.join(stackRepo, "AGENTS.md"), "utf8");
      assertTest(
        "B26.2 [Directivas de Stack]. Inyecta automáticamente directiva 3D en AGENTS.md al detectar 'three' (--sync-docs)",
        b26With3D.exitCode === 0 && agentsWith3D.includes("Directiva de Dominio: 3D, WebGL y Geometría"),
        b26With3D.output
      );

      // Remover three de package.json
      fs.writeFileSync(
        path.join(stackRepo, "package.json"),
        JSON.stringify({ name: "stack-test", scripts: { test: "node -e \"const assert=require('assert'); assert.strictEqual(1,1);\"" }, dependencies: { express: "^4.18.2" } }, null, 2),
        "utf8"
      );
      const b26Removed = runGate(["--dir", stackRepo, "--level", "strict", "--sync-docs"], stackRepo);
      const agentsRemoved = fs.readFileSync(path.join(stackRepo, "AGENTS.md"), "utf8");
      assertTest(
        "B26.3 [Directivas de Stack]. Limpia la directiva 3D de AGENTS.md al desinstalar 'three'",
        b26Removed.exitCode === 0 && !agentsRemoved.includes("Directiva de Dominio: 3D"),
        b26Removed.output
      );
    } finally {
      fs.rmSync(stackRepo, { recursive: true, force: true });
    }

    // B27: Hard Constraints declarativas en .verify-gate.json (customRules)
    const hardRuleRepo = initTempGitRepo("agy-v4-hardrule-");
    try {
      const today = getLocalTodayIsoDate();
      fs.writeFileSync(
        path.join(hardRuleRepo, ".verify-gate.json"),
        JSON.stringify(
          {
            level: "basic",
            customRules: [
              {
                id: "NO-NATIVE-ALERT",
                description: "Prohibido usar alert/confirm/prompt nativos.",
                filePattern: "\\.(ts|tsx|js|jsx)$",
                forbidPattern: "\\b(window\\.)?(alert|confirm|prompt)\\s*\\(",
                severity: "fail"
              }
            ]
          },
          null,
          2
        ),
        "utf8"
      );
      fs.writeFileSync(
        path.join(hardRuleRepo, "src", "badAlert.js"),
        "export function notify() { window.alert('hola'); }\n",
        "utf8"
      );
      fs.writeFileSync(
        path.join(hardRuleRepo, "docs", "STATE.md"),
        makeValidStateMd(today, "src/badAlert.js, .verify-gate.json"),
        "utf8"
      );

      const b27Fail = runGate(["--dir", hardRuleRepo, "--level", "strict"], hardRuleRepo);
      assertTest(
        "B27.1 [Hard Constraints]. customRules bloquea en rojo cuando un archivo viola forbidPattern",
        b27Fail.exitCode !== 0 && b27Fail.output.includes("[Hard Constraint - NO-NATIVE-ALERT]"),
        b27Fail.output
      );

      fs.writeFileSync(
        path.join(hardRuleRepo, "src", "badAlert.js"),
        "export function notify() { return 'modal-custom'; }\n",
        "utf8"
      );
      writeValidRoleReceipts(hardRuleRepo, ["src/badAlert.js"]);
      const b27Pass = runGate(["--dir", hardRuleRepo, "--level", "strict"], hardRuleRepo);
      assertTest(
        "B27.2 [Hard Constraints]. customRules aprueba al corregir la infracción",
        b27Pass.exitCode === 0 && b27Pass.output.includes("[Hard Constraints] 1 regla(s)"),
        b27Pass.output
      );
    } finally {
      fs.rmSync(hardRuleRepo, { recursive: true, force: true });
    }

    // B28: Directivas Dinámicas Web App + Supabase en AGENTS.md
    const webSupaRepo = initTempGitRepo("agy-v4-websupa-");
    try {
      const today = getLocalTodayIsoDate();
      fs.writeFileSync(
        path.join(webSupaRepo, "package.json"),
        JSON.stringify(
          { name: "websupa-test", scripts: { test: "node -e \"const assert=require('assert'); assert.strictEqual(1,1);\"" }, dependencies: { react: "^18.3.1", "@supabase/supabase-js": "^2.49.0" } },
          null,
          2
        ),
        "utf8"
      );
      fs.writeFileSync(path.join(webSupaRepo, "docs", "DECISIONS.md"), "# Decisiones\n[TRIAJE-OSS]\n- Nivel: 1\n- Fuente: npm\n- Licencia: MIT\n- Decisión: Aprobado.\n", "utf8");
      writeValidRoleReceipts(webSupaRepo, ["package.json", "docs/DECISIONS.md"]);
      fs.writeFileSync(
        path.join(webSupaRepo, "docs", "STATE.md"),
        makeValidStateMd(today, "package.json"),
        "utf8"
      );

      const b28In = runGate(["--dir", webSupaRepo, "--level", "strict", "--sync-docs"], webSupaRepo);
      const agentsIn = fs.readFileSync(path.join(webSupaRepo, "AGENTS.md"), "utf8");
      assertTest(
        "B28.1 [Directivas de Stack]. Inyecta directivas Web App (FEATURE_MAP) y Supabase MCP al detectar react + @supabase/supabase-js (--sync-docs)",
        b28In.exitCode === 0 &&
          agentsIn.includes("Directiva de Dominio: Web App") &&
          agentsIn.includes("FEATURE_MAP.md") &&
          agentsIn.includes("Directiva de Dominio: Postgres / Supabase"),
        b28In.output
      );

      fs.writeFileSync(
        path.join(webSupaRepo, "package.json"),
        JSON.stringify({ name: "websupa-test", scripts: { test: "node -e \"const assert=require('assert'); assert.strictEqual(1,1);\"" }, dependencies: { express: "^4.18.2" } }, null, 2),
        "utf8"
      );
      const b28Out = runGate(["--dir", webSupaRepo, "--level", "strict", "--sync-docs"], webSupaRepo);
      const agentsOut = fs.readFileSync(path.join(webSupaRepo, "AGENTS.md"), "utf8");
      assertTest(
        "B28.2 [Directivas de Stack]. Limpia directivas Web y Supabase al pasar a backend puro",
        b28Out.exitCode === 0 &&
          !agentsOut.includes("Directiva de Dominio: Web App") &&
          !agentsOut.includes("Directiva de Dominio: Postgres / Supabase"),
        b28Out.output
      );
    } finally {
      fs.rmSync(webSupaRepo, { recursive: true, force: true });
    }

    // B29: Cerrojo determinista de Triaje OSS / GitHub MCP ([OSS-TRIAGE-REQUIRED] y [OSS-LICENSE-BLOCKED])
    const ossRepo = initTempGitRepo("agy-v4-oss-");
    try {
      const today = getLocalTodayIsoDate();
      fs.mkdirSync(path.join(ossRepo, "src", "services"), { recursive: true });
      fs.writeFileSync(
        path.join(ossRepo, "src", "services", "paymentGateway.ts"),
        "export async function createCheckout() { return { ok: true }; }\n",
        "utf8"
      );
      fs.writeFileSync(
        path.join(ossRepo, "docs", "STATE.md"),
        makeValidStateMd(today, "src/services/paymentGateway.ts"),
        "utf8"
      );

      const b29Fail = runGate(["--dir", ossRepo, "--level", "strict"], ossRepo);
      assertTest(
        "B29.1 [Triaje OSS]. Bloquea nuevo servicio (src/services/*) si falta el bloque [TRIAJE-OSS]",
        b29Fail.exitCode !== 0 && b29Fail.output.includes("[OSS-TRIAGE-REQUIRED]"),
        b29Fail.output
      );

      // Licencia GPL sin autorización -> debe bloquear
      fs.writeFileSync(
        path.join(ossRepo, "docs", "DECISIONS.md"),
        "# Decisiones\n\n[TRIAJE-OSS]\n- Nivel: 2\n- Fuente: https://github.com/example/pay-sdk\n- Licencia: GPL-3.0\n- Decisión: Adaptar SDK\n",
        "utf8"
      );
      const b29Gpl = runGate(["--dir", ossRepo, "--level", "strict"], ossRepo);
      assertTest(
        "B29.2 [Triaje OSS]. Bloquea licencia viral GPL sin aprobación explícita ([OSS-LICENSE-BLOCKED])",
        b29Gpl.exitCode !== 0 && b29Gpl.output.includes("[OSS-LICENSE-BLOCKED]"),
        b29Gpl.output
      );

      // Licencia MIT + URL real de GitHub -> debe aprobar
      fs.writeFileSync(
        path.join(ossRepo, "docs", "DECISIONS.md"),
        "# Decisiones\n\n[TRIAJE-OSS]\n- Nivel: 2\n- Fuente: https://github.com/mercadopago/sdk-nodejs\n- Licencia: MIT\n- Decisión: Adoptar SDK oficial\n",
        "utf8"
      );
      writeValidRoleReceipts(ossRepo, ["docs/DECISIONS.md"]);
      const b29Pass = runGate(["--dir", ossRepo, "--level", "strict"], ossRepo);
      assertTest(
        "B29.3 [Triaje OSS]. Aprueba cuando [TRIAJE-OSS] documenta Nivel 2/3 con repo GitHub real y licencia MIT",
        b29Pass.exitCode === 0 && b29Pass.output.includes("[Triaje OSS / GitHub] Verificado"),
        b29Pass.output
      );

      // Fuente: Ninguno sin query -> debe bloquear
      fs.writeFileSync(
        path.join(ossRepo, "docs", "DECISIONS.md"),
        "# Decisiones\n\n[TRIAJE-OSS]\n- Nivel: 3\n- Fuente: Ninguno\n- Licencia: Propia\n- Decisión: Propia\n",
        "utf8"
      );
      const b29None = runGate(["--dir", ossRepo, "--level", "strict"], ossRepo);
      assertTest(
        "B29.4 [Triaje OSS]. Rechaza 'Fuente: Ninguno' sin evidencia de búsqueda real",
        b29None.exitCode !== 0 && b29None.output.includes("[OSS-TRIAGE-REQUIRED]"),
        b29None.output
      );

      // Fuente: Busqueda-sin-match ("<query>") + Licencia: Propia -> debe aprobar
      fs.writeFileSync(
        path.join(ossRepo, "docs", "DECISIONS.md"),
        "# Decisiones\n\n[TRIAJE-OSS]\n- Nivel: 3\n- Fuente: Busqueda-sin-match (\"cirsoc 201 rigid footing solver ts\")\n- Licencia: Propia\n- Decisión: Implementación propia tras 0 resultados en GitHub\n",
        "utf8"
      );
      const b29NoMatch = runGate(["--dir", ossRepo, "--level", "strict"], ossRepo);
      assertTest(
        "B29.5 [Triaje OSS]. Aprueba 'Busqueda-sin-match (\"<query>\")' + Licencia Propia cuando no existen repos viables",
        b29NoMatch.exitCode === 0 && b29NoMatch.output.includes("[Triaje OSS / GitHub] Verificado"),
        b29NoMatch.output
      );
    } finally {
      fs.rmSync(ossRepo, { recursive: true, force: true });
    }

    // B30: Modo Demo Modular (Opción A) + Play Console Readiness ([DEMO_LEAK_BLOCKED])
    const mobileRepo = initTempGitRepo("agy-v4-mobile-demo-");
    try {
      const today = getLocalTodayIsoDate();
      fs.writeFileSync(
        path.join(mobileRepo, "package.json"),
        JSON.stringify({ name: "mobile-app", scripts: { test: "node -e \"const assert=require('assert'); assert.strictEqual(1,1);\"" }, dependencies: { expo: "^52.0.0", react: "^18.3.1" } }, null, 2),
        "utf8"
      );
      fs.writeFileSync(path.join(mobileRepo, "docs", "DECISIONS.md"), "# Decisiones\n[TRIAJE-OSS]\n- Nivel: 1\n- Fuente: npm\n- Licencia: MIT\n- Decisión: Expo/React.\n", "utf8");
      fs.mkdirSync(path.join(mobileRepo, ".demo-local"), { recursive: true });
      fs.writeFileSync(path.join(mobileRepo, ".demo-local", "mockData.js"), "export const mock = true;\n", "utf8");
      fs.writeFileSync(
        path.join(mobileRepo, "docs", "STATE.md"),
        makeValidStateMd(today, "package.json, .demo-local/mockData.js"),
        "utf8"
      );

      const b30Leak = runGate(["--dir", mobileRepo, "--level", "strict"], mobileRepo);
      assertTest(
        "B30.1 [Modo Demo]. Bloquea con [DEMO_LEAK_BLOCKED] si .demo-local/ no está ignorado en Git",
        b30Leak.exitCode !== 0 && b30Leak.output.includes("[DEMO_LEAK_BLOCKED]"),
        b30Leak.output
      );

      // Ignorar .demo-local/ en .gitignore y probar switch prohibido en UI
      fs.writeFileSync(path.join(mobileRepo, ".gitignore"), "node_modules/\n.demo-local/\n", "utf8");
      fs.writeFileSync(
        path.join(mobileRepo, "src", "BadSwitch.tsx"),
        "export const BadSwitch = () => <button onClick={() => toggleDemo()} className='transition-colors'>Demo</button>;\n",
        "utf8"
      );
      fs.writeFileSync(
        path.join(mobileRepo, "docs", "STATE.md"),
        makeValidStateMd(today, "package.json, .gitignore, src/BadSwitch.tsx"),
        "utf8"
      );
      const b30Switch = runGate(["--dir", mobileRepo, "--level", "strict"], mobileRepo);
      assertTest(
        "B30.2 [Modo Demo]. Bloquea switch/flag de demo dentro de código UI versionado (NO-DEMO-SWITCH-IN-UI)",
        b30Switch.exitCode !== 0 && b30Switch.output.includes("NO-DEMO-SWITCH-IN-UI"),
        b30Switch.output
      );

      // Limpiar UI y verificar autogeneración de docs/PLAY_CONSOLE_CHECKLIST.md + directiva en AGENTS.md
      fs.rmSync(path.join(mobileRepo, "src", "BadSwitch.tsx"), { force: true });
      writeValidRoleReceipts(mobileRepo, ["package.json", ".gitignore"]);
      fs.writeFileSync(
        path.join(mobileRepo, "docs", "STATE.md"),
        makeValidStateMd(today, "package.json, .gitignore"),
        "utf8"
      );
      const b30Pass = runGate(["--dir", mobileRepo, "--level", "strict", "--sync-docs"], mobileRepo);
      const hasPlayChecklist = fs.existsSync(path.join(mobileRepo, "docs", "PLAY_CONSOLE_CHECKLIST.md"));
      const agentsMobile = fs.readFileSync(path.join(mobileRepo, "AGENTS.md"), "utf8");
      assertTest(
        "B30.3 [Play Console]. Autogenera docs/PLAY_CONSOLE_CHECKLIST.md, inyecta directiva Mobile y aprueba con .demo-local/ gitignored",
        b30Pass.exitCode === 0 && hasPlayChecklist && agentsMobile.includes("PLAY_CONSOLE_CHECKLIST.md"),
        b30Pass.output
      );
    } finally {
      fs.rmSync(mobileRepo, { recursive: true, force: true });
    }





    // B32: Anti-Tautology Test Gate ([ANTI-TAUTOLOGY])
    const tautRepo = initTempGitRepo("agy-v5-antitaut-");
    try {
      const today = getLocalTodayIsoDate();
      fs.writeFileSync(
        path.join(tautRepo, "src", "math.js"),
        "module.exports = { add: (a, b) => a + b };\n",
        "utf8"
      );
      fs.writeFileSync(
        path.join(tautRepo, "test.js"),
        'const fs = require("fs");\nconst assert = require("assert");\nconst src = fs.readFileSync("src/math.js", "utf8");\nassert.ok(src.includes("add"));\nconsole.log("1 passing");\n',
        "utf8"
      );
      fs.writeFileSync(
        path.join(tautRepo, "docs", "STATE.md"),
        makeValidStateMd(today, "src/math.js, test.js, package.json, src/index.js"),
        "utf8"
      );

      const b32Fail = runGate(["--dir", tautRepo, "--level", "strict"], tautRepo);
      assertTest(
        "B32.1 [Anti-Tautología]. Bloquea test que solo lee código fuente con readFileSync+includes sin ejecutar runtime real",
        b32Fail.exitCode !== 0 && b32Fail.output.includes("[ANTI-TAUTOLOGY]"),
        b32Fail.output
      );

      writeValidRoleReceipts(tautRepo, ["src/math.js"], ["test.js"]);
      fs.writeFileSync(
        path.join(tautRepo, "test.js"),
        'const assert = require("assert");\nconst { add } = require("./src/math.js");\nassert.strictEqual(add(2, 3), 5);\nconsole.log("1 passing");\n',
        "utf8"
      );
      const b32Pass = runGate(["--dir", tautRepo, "--level", "strict"], tautRepo);
      assertTest(
        "B32.2 [Anti-Tautología]. Aprueba test conductual real que importa y ejercita ./src/math.js",
        b32Pass.exitCode === 0 && b32Pass.output.includes("1 archivo(s) con aserciones reales"),
        b32Pass.output
      );

      fs.writeFileSync(
        path.join(tautRepo, "test.js"),
        '// static-check-only\nconst fs = require("fs");\nconst assert = require("assert");\nconst src = fs.readFileSync("src/math.js", "utf8");\nassert.ok(src.includes("add"));\nconsole.log("1 passing");\n',
        "utf8"
      );
      const b32OptOut = runGate(["--dir", tautRepo, "--level", "strict"], tautRepo);
      assertTest(
        "B32.3 [Anti-Tautología]. Aprueba test estático cuando declara explícitamente '// static-check-only'",
        b32OptOut.exitCode === 0,
        b32OptOut.output
      );

      fs.writeFileSync(path.join(tautRepo, "fixture.txt"), "expected=5\n", "utf8");
      fs.writeFileSync(
        path.join(tautRepo, "test.js"),
        'const fs = require("fs");\nconst assert = require("assert");\nconst { add } = require("./src/math.js");\nconst raw = fs.readFileSync("fixture.txt", "utf8");\nassert.ok(raw.includes("expected=5"));\nassert.strictEqual(add(2, 3), 5);\nconsole.log("1 passing");\n',
        "utf8"
      );
      fs.writeFileSync(
        path.join(tautRepo, "docs", "STATE.md"),
        makeValidStateMd(today, "src/math.js, test.js, fixture.txt, package.json, src/index.js"),
        "utf8"
      );
      const b32Hybrid = runGate(["--dir", tautRepo, "--level", "strict"], tautRepo);
      assertTest(
        "B32.4 [Anti-Tautología]. Sin falsos positivos en test de integración que lee fixture.txt con readFileSync Y ejecuta ./src/math.js",
        b32Hybrid.exitCode === 0 && b32Hybrid.output.includes("1 archivo(s) con aserciones reales"),
        b32Hybrid.output
      );
    } finally {
      fs.rmSync(tautRepo, { recursive: true, force: true });
    }

    // B33: Deterministic Auto-Merge to dev Check (--stop)
    const amRepo = initTempGitRepo("agy-v5-automerge-");
    try {
      const today = getLocalTodayIsoDate();
      execFileSync("git", ["checkout", "dev"], { cwd: amRepo, stdio: "ignore" });
      execFileSync("git", ["checkout", "-b", "feature/auto-merge-check"], { cwd: amRepo, stdio: "ignore" });
      fs.writeFileSync(path.join(amRepo, "src", "feature.js"), "exports.ok = () => true;\n", "utf8");
      fs.writeFileSync(
        path.join(amRepo, "docs", "STATE.md"),
        makeValidStateMd(today, "src/feature.js"),
        "utf8"
      );
      writeValidRoleReceipts(amRepo, ["src/feature.js"]);
      execFileSync("git", ["add", "-A"], { cwd: amRepo, stdio: "ignore" });
      execFileSync("git", ["commit", "--no-verify", "-m", "[Feat](Core): Add feature"], { cwd: amRepo, stdio: "ignore" });

      const b33Fail = runGate(["--dir", amRepo, "--stop"], amRepo);
      assertTest(
        "B33.1 [Auto-Merge dev]. --stop bloquea el cierre si feature/* tiene commits sin mergear a dev",
        b33Fail.exitCode !== 0 && b33Fail.output.includes("[AUTO-MERGE-REQUIRED]"),
        b33Fail.output
      );

      execFileSync("git", ["checkout", "dev"], { cwd: amRepo, stdio: "ignore" });
      execFileSync("git", ["merge", "--no-ff", "feature/auto-merge-check", "-m", "Merge feature"], { cwd: amRepo, stdio: "ignore" });
      const b33Pass = runGate(["--dir", amRepo, "--stop"], amRepo);
      assertTest(
        "B33.2 [Auto-Merge dev]. --stop aprueba una vez mergeados los cambios en dev",
        b33Pass.exitCode === 0,
        b33Pass.output
      );
    } finally {
      fs.rmSync(amRepo, { recursive: true, force: true });
    }

    // B34: Physical conversationId Validation on Disk (<appDataDir>/brain/<conversationId>/)
    const convRepo = initTempGitRepo("agy-v5-conv-check-");
    try {
      const today = getLocalTodayIsoDate();
      fs.writeFileSync(path.join(convRepo, "src", "logic.js"), "exports.calc = (x) => x + 1;\n", "utf8");
      fs.writeFileSync(path.join(convRepo, "docs", "STATE.md"), makeValidStateMd(today, "src/logic.js"), "utf8");
      const futureIso = new Date(Date.now() + 10000).toISOString();
      fs.writeFileSync(
        path.join(convRepo, ".verify-audit-receipt.json"),
        JSON.stringify({
          auditor: "Independent Code Auditor",
          conversationId: "non-existent-fake-audit-id",
          status: "APPROVED",
          verifiedAt: futureIso,
          filesAudited: ["src/logic.js"]
        }),
        "utf8"
      );
      fs.writeFileSync(
        path.join(convRepo, ".verify-qa-receipt.json"),
        JSON.stringify({
          qaWriter: "Independent QA Test Writer",
          conversationId: "non-existent-fake-qa-id",
          status: "PASS",
          verifiedAt: futureIso,
          testsAddedOrVerified: ["test.js"]
        }),
        "utf8"
      );
      const b34Fail = runGate(["--dir", convRepo], convRepo);
      assertTest(
        "B34.1 [Physical ConvID]. Bloquea recibos Audit/QA con conversationId inventado que no existe en disco",
        b34Fail.exitCode !== 0 &&
          b34Fail.output.includes("[AUDIT-CONV-NOT-FOUND]") &&
          b34Fail.output.includes("[QA-CONV-NOT-FOUND]"),
        b34Fail.output
      );

      writeValidRoleReceipts(convRepo, ["src/logic.js"]);
      const b34Pass = runGate(["--dir", convRepo], convRepo);
      assertTest(
        "B34.2 [Physical ConvID]. Aprueba cuando ambos conversationId existen físicamente en brain/",
        b34Pass.exitCode === 0,
        b34Pass.output
      );
    } finally {
      fs.rmSync(convRepo, { recursive: true, force: true });
    }

  const b17 = runGate(["--dir", stubDir, "--level", "strict"], stubDir);
  assertTest(
    "B17 [P1]. Modo STRICT rechaza archivo test.js que sale con código 0 pero no contiene ninguna aserción real (assert/expect)",
    b17.exitCode !== 0 && b17.output.includes("no contienen ninguna aserción real"),
    b17.output
  );
  fs.rmSync(stubDir, { recursive: true, force: true });

  // B21: UI Runtime E2E Receipt Gate (missing / stale / valid)
  const uiE2eDir = initTempGitRepo("agy-v5-uie2e-");
  try {
    fs.writeFileSync(
      path.join(uiE2eDir, ".verify-gate.json"),
      JSON.stringify({ level: "strict", requireUiE2e: true }, null, 2),
      "utf8"
    );
    fs.mkdirSync(path.join(uiE2eDir, "src"), { recursive: true });
    const cardPath = path.join(uiE2eDir, "src", "Card.tsx");
    fs.writeFileSync(cardPath, "export const Card = () => <div className='transition-opacity'>OK</div>;\n", "utf8");
    fs.writeFileSync(
      path.join(uiE2eDir, "docs", "STATE.md"),
      makeValidStateMd(today, "src/Card.tsx, .verify-gate.json"),
      "utf8"
    );

    const b21Missing = runGate(["--dir", uiE2eDir, "--level", "strict"], uiE2eDir, { AGY_DISABLE_GITLEAKS: "1" });
    const staleDate = new Date(Date.now() - 60000).toISOString();
    fs.writeFileSync(
      path.join(uiE2eDir, ".verify-e2e-receipt.json"),
      JSON.stringify({
        status: "PASS",
        url: "http://localhost:5173",
        verifiedAt: staleDate,
        consoleErrors: 0,
        routesChecked: ["/"]
      }),
      "utf8"
    );
    const b21Stale = runGate(["--dir", uiE2eDir, "--level", "strict"], uiE2eDir, { AGY_DISABLE_GITLEAKS: "1" });
    assertTest(
      "B21.1 [UI Runtime Gate]. Bloquea cambios UI sin recibo /browser y bloquea recibo desactualizado [UI-E2E-STALE]",
      b21Missing.exitCode !== 0 &&
        b21Missing.output.includes("UI Runtime E2E - Falta Evidencia") &&
        b21Stale.exitCode !== 0 &&
        b21Stale.output.includes("UI-E2E-STALE"),
      `MISSING: ${b21Missing.output}\nSTALE: ${b21Stale.output}`
    );

    fs.writeFileSync(
      path.join(uiE2eDir, ".verify-e2e-receipt.json"),
      JSON.stringify({
        status: "PASS",
        url: "http://localhost:5173",
        verifiedAt: new Date(Date.now() + 5000).toISOString(),
        consoleErrors: 0,
        routesChecked: ["/", "/dashboard/machines"]
      }),
      "utf8"
    );
    writeValidRoleReceipts(uiE2eDir, ["src/Card.tsx"]);
    fs.writeFileSync(
      path.join(uiE2eDir, "docs", "STATE.md"),
      makeValidStateMd(today, "src/Card.tsx, .verify-gate.json, .verify-e2e-receipt.json"),
      "utf8"
    );
    const b21Pass = runGate(["--dir", uiE2eDir, "--level", "strict"], uiE2eDir);
    assertTest(
      "B21.2 [UI Runtime Gate]. Aprueba cuando .verify-e2e-receipt.json es posterior al último edit UI",
      b21Pass.exitCode === 0 && b21Pass.output.includes("Evidencia runtime vigente"),
      b21Pass.output
    );
  } finally {
    fs.rmSync(uiE2eDir, { recursive: true, force: true });
  }

  // B22: Postgres / Supabase Auto-Detection, Seeds/Syncs [TRIAJE-OSS] & Anti-N+1 Gate
  const pgDir = initTempGitRepo("agy-v5-pg-n1-");
  try {
    fs.writeFileSync(
      path.join(pgDir, "package.json"),
      JSON.stringify({ name: "pg-test", scripts: { test: "node -e \"const assert=require('assert'); assert.strictEqual(1,1);\"" }, dependencies: { pg: "^8.11.0" } }, null, 2),
      "utf8"
    );
    fs.mkdirSync(path.join(pgDir, "src", "seeds"), { recursive: true });
    fs.writeFileSync(
      path.join(pgDir, "src", "seeds", "sync-users.ts"),
      "export async function syncUsers(pool, rows) {\n  for (const r of rows) {\n    await pool.query('INSERT INTO users VALUES ($1)', [r.id]);\n  }\n}\n",
      "utf8"
    );
    fs.writeFileSync(
      path.join(pgDir, "docs", "STATE.md"),
      makeValidStateMd(today, "package.json, src/seeds/sync-users.ts, AGENTS.md"),
      "utf8"
    );

    const b22Fail = runGate(["--dir", pgDir, "--level", "strict", "--sync-docs"], pgDir, { AGY_DISABLE_GITLEAKS: "1" });
    const agentsPg = fs.readFileSync(path.join(pgDir, "AGENTS.md"), "utf8");
    assertTest(
      "B22.1 [Postgres Stack]. Detecta 'pg' e inyecta directiva supabase-postgres-best-practices + oss-research-first en AGENTS.md",
      agentsPg.includes("supabase-postgres-best-practices") && agentsPg.includes("POSTGRES-N-PLUS-1"),
      agentsPg
    );
    assertTest(
      "B22.2 [Postgres Gate]. Bloquea seed/sync sin [TRIAJE-OSS] y bloquea query N+1 en bucle for [POSTGRES-N-PLUS-1]",
      b22Fail.exitCode !== 0 &&
        b22Fail.output.includes("OSS-TRIAGE-REQUIRED") &&
        b22Fail.output.includes("POSTGRES-N-PLUS-1"),
      b22Fail.output
    );

    fs.writeFileSync(
      path.join(pgDir, "src", "seeds", "sync-users.ts"),
      "export async function syncUsers(pool, rows) {\n  const ids = rows.map((r) => r.id);\n  await pool.query('INSERT INTO users SELECT * FROM unnest($1::text[])', [ids]);\n}\n",
      "utf8"
    );
    fs.writeFileSync(
      path.join(pgDir, "docs", "DECISIONS.md"),
      "# Decisiones\n\n[TRIAJE-OSS]\n- Nivel: 2\n- Fuente: https://github.com/brianc/node-postgres\n- Licencia: MIT\n- Decisión: Batch UNNEST con node-postgres.\n",
      "utf8"
    );
    writeValidRoleReceipts(pgDir, ["src/seeds/sync-users.ts"]);
    fs.writeFileSync(
      path.join(pgDir, "docs", "STATE.md"),
      makeValidStateMd(today, "package.json, src/seeds/sync-users.ts, AGENTS.md, docs/DECISIONS.md"),
      "utf8"
    );
    const b22Pass = runGate(["--dir", pgDir, "--level", "strict"], pgDir);
    assertTest(
      "B22.3 [Postgres Gate]. Aprueba cuando existe [TRIAJE-OSS] y la query batch está fuera del bucle",
      b22Pass.exitCode === 0 && b22Pass.output.includes("Cero queries secuenciales"),
      b22Pass.output
    );
  } finally {
    fs.rmSync(pgDir, { recursive: true, force: true });
  }

  // B23: Native Dialog Blocking & Rule Determinism Audit Gate
  const detDir = initTempGitRepo("agy-v5-det-audit-");
  try {
    fs.writeFileSync(
      path.join(detDir, "package.json"),
      JSON.stringify({ name: "web-det", scripts: { test: "node -e \"const assert=require('assert'); assert.strictEqual(1,1);\"" }, dependencies: { react: "^19.0.0" } }, null, 2),
      "utf8"
    );
    fs.mkdirSync(path.join(detDir, "src"), { recursive: true });
    fs.writeFileSync(
      path.join(detDir, "src", "App.tsx"),
      "export const App = () => <button className='transition-colors' onClick={() => alert('x')}>Hi</button>;\n",
      "utf8"
    );
    fs.mkdirSync(path.join(detDir, "skills", "demo"), { recursive: true });
    fs.writeFileSync(path.join(detDir, "skills", "demo", "SKILL.md"), "# Demo Skill\n", "utf8");
    fs.writeFileSync(
      path.join(detDir, "docs", "STATE.md"),
      makeValidStateMd(today, "package.json, src/App.tsx, skills/demo/SKILL.md, AGENTS.md"),
      "utf8"
    );

    const b23Fail = runGate(["--dir", detDir, "--level", "strict"], detDir, { AGY_DISABLE_GITLEAKS: "1" });
    assertTest(
      "B23.1 [Gates Deterministas]. Bloquea alert() nativo [NATIVE-DIALOG-BLOCKED] y SKILL.md sin [DETERMINISM-AUDIT-REQUIRED]",
      b23Fail.exitCode !== 0 &&
        b23Fail.output.includes("NATIVE-DIALOG-BLOCKED") &&
        b23Fail.output.includes("DETERMINISM-AUDIT-REQUIRED"),
      b23Fail.output
    );

    fs.writeFileSync(
      path.join(detDir, "src", "App.tsx"),
      "export const App = () => <button className='transition-colors'>Hi</button>;\n",
      "utf8"
    );
    fs.writeFileSync(
      path.join(detDir, "docs", "DECISIONS.md"),
      "# Decisiones\n\n[TRIAJE-OSS]\n- Nivel: 1\n- Fuente: ~/.gemini/components/\n- Licencia: MIT\n- Decisión: React UI base.\n\n[DETERMINISM-AUDIT]\n- Evaluado-por: Rule Determinism Auditor\n- Regla: Demo hybrid rule\n- Tipo-Posible: hibrido-script-ia\n- Implementación-Determinista: scripts/demo-check.cjs\n- Veredicto: Requiere IA solo para redacción final.\n",
      "utf8"
    );
    writeValidRoleReceipts(detDir, ["src/App.tsx"]);
    fs.writeFileSync(
      path.join(detDir, ".verify-e2e-receipt.json"),
      JSON.stringify({
        generatedBy: "ui-physics-probe.cjs",
        status: "PASS",
        url: "http://localhost:5173",
        verifiedAt: new Date(Date.now() + 5000).toISOString(),
        consoleErrors: 0,
        teleportViolations: 0,
        exitOverlapViolations: 0,
        restartGlitchViolations: 0,
        stallViolations: 0,
        typewriterShiftViolations: 0,
        persistenceViolations: 0,
        routesChecked: ["/"]
      }),
      "utf8"
    );
    fs.writeFileSync(
      path.join(detDir, "docs", "STATE.md"),
      makeValidStateMd(today, "package.json, src/App.tsx, skills/demo/SKILL.md, AGENTS.md, docs/DECISIONS.md"),
      "utf8"
    );
    const b23Pass = runGate(["--dir", detDir, "--level", "strict"], detDir);
    assertTest(
      "B23.2 [Gates Deterministas]. Aprueba al quitar alert() nativo y registrar [DETERMINISM-AUDIT]",
      b23Pass.exitCode === 0 && b23Pass.output.includes("[Determinism Audit]"),
      b23Pass.output
    );
  } finally {
    fs.rmSync(detDir, { recursive: true, force: true });
  }

  // B24: Independent Code Auditor + Independent QA Test Writer Separation Gate (STRICT / --pr)
  const sepDir = initTempGitRepo("agy-v5-sep-roles-");
  try {
    fs.mkdirSync(path.join(sepDir, "src", "lib"), { recursive: true });
    fs.mkdirSync(path.join(sepDir, "migrations"), { recursive: true });
    fs.writeFileSync(path.join(sepDir, "src", "lib", "import.js"), "exports.ok = () => true;\n", "utf8");
    fs.writeFileSync(path.join(sepDir, "src", "a.js"), "exports.a = 1;\n", "utf8");
    fs.writeFileSync(path.join(sepDir, "src", "b.js"), "exports.b = 2;\n", "utf8");
    fs.writeFileSync(path.join(sepDir, "migrations", "017_birth_date.sql"), "ALTER TABLE users ADD COLUMN birth_date DATE;\n", "utf8");
    fs.writeFileSync(path.join(sepDir, "test.js"), "const assert = require('assert'); assert.strictEqual(1, 1);\n", "utf8");
    fs.writeFileSync(path.join(sepDir, "package.json"), JSON.stringify({ name: "sep-test", scripts: { test: "node test.js" } }, null, 2), "utf8");
    fs.writeFileSync(
      path.join(sepDir, "docs", "DECISIONS.md"),
      "# Decisiones\n\n[TRIAJE-OSS]\n- Nivel: 1\n- Fuente: ~/.gemini/components/\n- Licencia: MIT\n- Decisión: Módulo interno.\n",
      "utf8"
    );
    fs.writeFileSync(
      path.join(sepDir, "docs", "STATE.md"),
      makeValidStateMd(today, "src/lib/import.js, src/a.js, src/b.js, migrations/017_birth_date.sql, test.js, package.json, docs/DECISIONS.md"),
      "utf8"
    );

    const b24Fail = runGate(["--dir", sepDir, "--level", "strict"], sepDir);
    assertTest(
      "B24.1 [Separación Standard/Strict]. Bloquea cambios de código (incluso en standard) sin recibos de Independent Auditor y QA Test Writer",
      b24Fail.exitCode !== 0 &&
        b24Fail.output.includes("INDEPENDENT-AUDIT-REQUIRED") &&
        b24Fail.output.includes("QA-SEPARATION-REQUIRED"),
      b24Fail.output
    );

    const futureIso = new Date(Date.now() + 5000).toISOString();
    fs.writeFileSync(
      path.join(sepDir, ".verify-audit-receipt.json"),
      JSON.stringify({
        auditor: "Independent Code Auditor",
        conversationId: "subagent-audit-001",
        status: "APPROVED",
        verifiedAt: futureIso,
        filesAudited: ["src/lib/import.js", "src/a.js", "src/b.js", "migrations/017_birth_date.sql"]
      }),
      "utf8"
    );
    fs.writeFileSync(
      path.join(sepDir, ".verify-qa-receipt.json"),
      JSON.stringify({
        qaWriter: "Independent QA Test Writer",
        conversationId: "subagent-qa-002",
        status: "PASS",
        verifiedAt: futureIso,
        testsAddedOrVerified: ["test.js"]
      }),
      "utf8"
    );
    fs.writeFileSync(
      path.join(sepDir, "docs", "STATE.md"),
      makeValidStateMd(today, "src/lib/import.js, src/a.js, src/b.js, migrations/017_birth_date.sql, test.js, package.json, docs/DECISIONS.md, .verify-audit-receipt.json, .verify-qa-receipt.json"),
      "utf8"
    );
    const b24Pass = runGate(["--dir", sepDir, "--level", "strict"], sepDir);
    assertTest(
      "B24.2 [Separación STRICT]. Aprueba cuando existen recibos vigentes de Independent Code Auditor y QA Test Writer",
      b24Pass.exitCode === 0 && b24Pass.output.includes("[Separación de Roles STRICT]"),
      b24Pass.output
    );
  } finally {
    fs.rmSync(sepDir, { recursive: true, force: true });
  }
} finally {
  fs.rmSync(repoB, { recursive: true, force: true });
}

// =============================================================================
// SUITE C: Automatic Stop Lifecycle Hook v5.0.1 (Protocol-Compliant Fail-Closed)
// =============================================================================
console.log("\n--- [Suite C] Automatic Stop Lifecycle Hook v5.0.1 (Exit 0 + Finite Stop & Non-Git) ---");

const wsClean = initTempGitRepo("agy-v4-stop-clean-");
const wsDirty = initTempGitRepo("agy-v4-stop-dirty-");
const wsNonGit = fs.mkdtempSync(path.join(os.tmpdir(), "agy-v4-stop-nongit-"));
try {
  // Modify code in wsDirty without updating STATE.md
  fs.writeFileSync(path.join(wsDirty, "src", "broken.js"), "exports.x = 1;\n", "utf8");

  // C1: Multi-workspace fails when second workspace fails verify-gate
  const c1 = runStopGuard({
    terminationReason: "NO_TOOL_CALL",
    executionNum: 1,
    fullyIdle: true,
    workspacePaths: [wsClean, wsDirty]
  });
  assertTest(
    "C1. Stop Hook bloquea el cierre (continue / RETRY_REQUIRED) cuando cualquiera de los workspaces falla verify-gate",
    c1.decision === "continue" && c1.status === "RETRY_REQUIRED",
    JSON.stringify(c1)
  );

  // C2: Exhausted retries (executionNum > 2) stops cleanly (decision: "stop", status: "BLOCKED") and writes GATE_BLOCKED.lock
  const c2 = runStopGuard({
    terminationReason: "NO_TOOL_CALL",
    executionNum: 3,
    fullyIdle: true,
    workspacePaths: [wsDirty]
  });
  assertTest(
    "C2 [Crítico]. Al agotar reintentos (executionNum > 2), detiene de forma controlada (stop / BLOCKED) sin loop infinito y crea GATE_BLOCKED.lock",
    c2.decision === "stop" &&
      c2.status === "BLOCKED" &&
      c2.reason &&
      c2.reason.includes("LÍMITE DE REINTENTOS ALCANZADO") &&
      fs.existsSync(path.join(wsDirty, "docs", "GATE_BLOCKED.lock")),
    JSON.stringify(c2)
  );

  // C3: Corrupt JSON in Stop Gate fails closed with exit 0 + decision "continue" (protocol compliant)
  const c3 = runStopGuard("{bad json");
  assertTest(
    "C3. Error interno o JSON inválido en Stop Gate nunca aprueba silenciosamente (Fail-Closed exit 0 + continue/BLOCKED)",
    c3.decision === "continue" && c3.status === "BLOCKED" && c3.failClosed === true && c3._exitCode === 0,
    JSON.stringify(c3)
  );

  // C4: Clean Git workspace passes full verify-gate and returns VALIDATED
  const c4 = runStopGuard({
    terminationReason: "NO_TOOL_CALL",
    executionNum: 1,
    fullyIdle: true,
    workspacePaths: [wsClean]
  });
  assertTest(
    "C4. Stop Hook autoriza VALIDATED únicamente cuando todos los workspaces ejecutan y pasan verify-gate completo",
    c4.decision === "stop" && c4.status === "VALIDATED" && Array.isArray(c4.verifiedWorkspaces),
    JSON.stringify(c4)
  );

  // C10: Verificación concurrente real de múltiples workspaces limpios bajo presupuesto compartido
  const wsClean2 = initTempGitRepo("agy-v5-stop-clean2-");
  const wsClean3 = initTempGitRepo("agy-v5-stop-clean3-");
  try {
    const c10 = runStopGuard({
      terminationReason: "NO_TOOL_CALL",
      executionNum: 1,
      fullyIdle: true,
      workspacePaths: [wsClean, wsClean2, wsClean3]
    });
    assertTest(
      "C10 [Concurrencia]. Stop Hook verifica 3 workspaces en paralelo y retorna VALIDATED con los 3 auditados",
      c10.decision === "stop" &&
        c10.status === "VALIDATED" &&
        Array.isArray(c10.verifiedWorkspaces) &&
        c10.verifiedWorkspaces.length === 3,
      JSON.stringify(c10)
    );
  } finally {
    fs.rmSync(wsClean2, { recursive: true, force: true });
    fs.rmSync(wsClean3, { recursive: true, force: true });
  }

  // C5 (NEW P0): Non-Git workspace is NOT skipped! If it has a secret or failing test, Stop Hook blocks it!
  fs.mkdirSync(path.join(wsNonGit, "docs"), { recursive: true });
  fs.writeFileSync(
    path.join(wsNonGit, "docs", "STATE.md"),
    makeValidStateMd(getLocalTodayIsoDate(), "leak.js"),
    "utf8"
  );
  const nonGitSecret = "sk-proj-" + "Z9y8X7w6V5u4T3s2R1q0P9o8N7m6L5k4";
  fs.writeFileSync(path.join(wsNonGit, "leak.js"), `const k = "${nonGitSecret}";\n`, "utf8");
  const c5 = runStopGuard({
    terminationReason: "NO_TOOL_CALL",
    executionNum: 1,
    fullyIdle: true,
    workspacePaths: [wsNonGit]
  });
  assertTest(
    "C5 [P0]. Stop Hook NO saltea workspaces no-Git: ejecuta verify-gate sobre el directorio y bloquea si hay un secreto",
    c5.decision === "continue" && c5.status === "RETRY_REQUIRED",
    JSON.stringify(c5)
  );

  // C6 (P0): Passing a file path instead of a directory returns BLOCKED with exit 0 (continue <= retries, stop > retries)
  const fileNotDir = path.join(wsClean, "package.json");
  const c6 = runStopGuard({
    terminationReason: "NO_TOOL_CALL",
    executionNum: 1,
    fullyIdle: true,
    workspacePaths: [fileNotDir]
  });
  assertTest(
    "C6 [P0]. Stop Hook bloquea (exit 0 + continue/BLOCKED) si una ruta en workspacePaths no es un directorio",
    c6.decision === "continue" && c6.status === "BLOCKED" && c6.failClosed === true && c6._exitCode === 0,
    JSON.stringify(c6)
  );

  const c6b = runStopGuard({
    terminationReason: "NO_TOOL_CALL",
    executionNum: 3,
    fullyIdle: true,
    workspacePaths: [fileNotDir]
  });
  assertTest(
    "C6.2 [P0]. Stop Hook detiene de forma finita (exit 0 + stop/BLOCKED) ante ruta inválida al superar maxStopRetries",
    c6b.decision === "stop" && c6b.status === "BLOCKED" && c6b.failClosed === true && c6b._exitCode === 0,
    JSON.stringify(c6b)
  );

  // C7 (NEW P1): USER_CANCELED returns status: "CANCELED" (never "VALIDATED")
  const c7 = runStopGuard({
    terminationReason: "USER_CANCELED",
    executionNum: 1,
    fullyIdle: true,
    workspacePaths: [wsClean]
  });
  assertTest(
    "C7 [P1]. Stop Hook ante USER_CANCELED devuelve status 'CANCELED' (nunca 'VALIDATED')",
    c7.decision === "stop" && c7.status === "CANCELED" && c7._exitCode === 0,
    JSON.stringify(c7)
  );

  // C8 (P0): fullyIdle: false keeps turn alive with continue + WAITING_BACKGROUND (never premature stop)
  const c8 = runStopGuard({
    terminationReason: "NO_TOOL_CALL",
    executionNum: 1,
    fullyIdle: false,
    workspacePaths: [wsClean]
  });
  assertTest(
    "C8 [P0]. Stop Hook ante fullyIdle=false exige continuar (continue / WAITING_BACKGROUND, nunca cierre prematuro)",
    c8.decision === "continue" && c8.status === "WAITING_BACKGROUND" && c8._exitCode === 0,
    JSON.stringify(c8)
  );

  const c8b = runStopGuard({
    terminationReason: "NO_TOOL_CALL",
    executionNum: 3,
    fullyIdle: false,
    workspacePaths: [wsClean]
  });
  assertTest(
    "C8.2 [P0]. Stop Hook ante fullyIdle=false agota reintentos de espera con stop/BLOCKED finito (exit 0)",
    c8b.decision === "stop" && c8b.status === "BLOCKED" && c8b._exitCode === 0,
    JSON.stringify(c8b)
  );

  // C9 (NEW P1): Stop Hook runs FULL gate (without --quick), so a failing unit test blocks turn completion
  const wsFailingTest = initTempGitRepo("agy-v4-stop-failtest-");
  fs.writeFileSync(
    path.join(wsFailingTest, "test.js"),
    `const assert = require("assert");\nassert.strictEqual(1, 2);\n`,
    "utf8"
  );
  fs.writeFileSync(
    path.join(wsFailingTest, "docs", "STATE.md"),
    makeValidStateMd(getLocalTodayIsoDate(), "test.js"),
    "utf8"
  );
  const c9 = runStopGuard({
    terminationReason: "NO_TOOL_CALL",
    executionNum: 1,
    fullyIdle: true,
    workspacePaths: [wsFailingTest]
  });
  assertTest(
    "C9 [P1]. Stop Hook ejecuta verificación completa (sin --quick) y bloquea si fallan las pruebas unitarias",
    c9.decision === "continue" && c9.status === "RETRY_REQUIRED",
    JSON.stringify(c9)
  );
  fs.rmSync(wsFailingTest, { recursive: true, force: true });

  // C10: Fallo previo en --strict (ej. pre-push) eleva Stop Hook a --strict hasta corregirlo
  const wsStrictLock = initTempGitRepo("agy-v5-strict-lock-");
  try {
    const today = getLocalTodayIsoDate();
    fs.writeFileSync(
      path.join(wsStrictLock, ".verify-gate.json"),
      JSON.stringify({ level: "standard" }, null, 2),
      "utf8"
    );
    fs.writeFileSync(
      path.join(wsStrictLock, "package.json"),
      JSON.stringify({ name: "strict-lock-test", scripts: {} }, null, 2),
      "utf8"
    );
    fs.writeFileSync(
      path.join(wsStrictLock, "docs", "STATE.md"),
      makeValidStateMd(today, ".verify-gate.json, package.json"),
      "utf8"
    );
    fs.writeFileSync(
      path.join(wsStrictLock, "docs", "DECISIONS.md"),
      "# Decisiones\n\n[TRIAJE-OSS]\n- Nivel: 1\n- Fuente: ~/.gemini/components/\n- Licencia: MIT\n- Decisión: Sin deps.\n",
      "utf8"
    );

    const strictFail = runGate(["--dir", wsStrictLock, "--level", "strict"], wsStrictLock, { AGY_DISABLE_GITLEAKS: "1" });
    const lockExists = fs.existsSync(path.join(wsStrictLock, "docs", "GATE_STRICT_PENDING.lock"));
    const c10Blocked = runStopGuard({
      terminationReason: "NO_TOOL_CALL",
      executionNum: 1,
      fullyIdle: true,
      workspacePaths: [wsStrictLock]
    });

    fs.writeFileSync(
      path.join(wsStrictLock, "test.js"),
      "const assert = require('assert');\nassert.strictEqual(1 + 1, 2);\nconsole.log('ok');\n",
      "utf8"
    );
    fs.writeFileSync(
      path.join(wsStrictLock, "package.json"),
      JSON.stringify({ name: "strict-lock-test", scripts: { test: "node test.js" } }, null, 2),
      "utf8"
    );
    writeValidRoleReceipts(wsStrictLock, ["test.js"], ["test.js"]);
    fs.writeFileSync(
      path.join(wsStrictLock, "docs", "STATE.md"),
      makeValidStateMd(today, ".verify-gate.json, package.json, test.js, docs/DECISIONS.md"),
      "utf8"
    );
    const strictPass = runGate(["--dir", wsStrictLock, "--level", "strict"], wsStrictLock);
    const lockCleared = !fs.existsSync(path.join(wsStrictLock, "docs", "GATE_STRICT_PENDING.lock"));
    const c10Pass = runStopGuard({
      terminationReason: "NO_TOOL_CALL",
      executionNum: 1,
      fullyIdle: true,
      workspacePaths: [wsStrictLock]
    });

    assertTest(
      "C10 [Strict Auto-Fix Lock]. Fallo --strict (pre-push) eleva Stop Hook a --strict e impide cerrar hasta corregir",
      strictFail.exitCode !== 0 &&
        lockExists &&
        c10Blocked.decision === "continue" &&
        c10Blocked.status === "RETRY_REQUIRED" &&
        c10Blocked.reason.includes("AUTO-FIX OBLIGATORIO") &&
        strictPass.exitCode === 0 &&
        lockCleared &&
        c10Pass.decision === "stop" &&
        c10Pass.status === "VALIDATED",
      JSON.stringify({ strictFail: strictFail.exitCode, lockExists, c10Blocked, strictPass: strictPass.exitCode, lockCleared, c10Pass })
    );
  } finally {
    fs.rmSync(wsStrictLock, { recursive: true, force: true });
  }
} finally {
  fs.rmSync(wsClean, { recursive: true, force: true });
  fs.rmSync(wsDirty, { recursive: true, force: true });
  fs.rmSync(wsNonGit, { recursive: true, force: true });
}

// =============================================================================
// SUITE D: Checkpoint & Exact Rollback Manager v5.0 (Ignored Files + Raw .git/index)
// =============================================================================
console.log("\n--- [Suite D] Checkpoint & Rollback Manager v5.0 (Ignored Files & Raw Binary .git/index) ---");

const repoD = initTempGitRepo("agy-v4-ckpt-");
try {
  // D1: Command injection in label neutralized
  const evilLabel = 'test"; node -e "require(\'fs\').writeFileSync(\'pwned.txt\', \'1\')"';
  const d1Out = execFileSync(process.execPath, [CKPT_MGR, "create", evilLabel, "--dir", repoD], {
    encoding: "utf8"
  });
  assertTest(
    "D1. Inyección de comandos en label neutralizada por execFileSync",
    d1Out.includes("[OK] Checkpoint creado:") && !fs.existsSync(path.join(repoD, "pwned.txt"))
  );

  // D2: Reject malicious targetIds
  for (const badId of ["ckpt-123; echo pwned", "../dev", "$(calc.exe)", "refs/heads/main"]) {
    const res = spawnSync(process.execPath, [CKPT_MGR, "rollback", badId, "--dir", repoD], {
      encoding: "utf8"
    });
    assertTest(`D2. Rechaza targetId malicioso en rollback: "${badId}"`, res.status !== 0);
  }

  // D3, D4, D5 (NEW P0): Full Atomic Rollback including .gitignored files AND raw .git/index binary metadata!
  fs.writeFileSync(path.join(repoD, ".gitignore"), "build/\n*.log\n", "utf8");
  execFileSync("git", ["add", ".gitignore"], { cwd: repoD });
  execFileSync("git", ["commit", "-m", "chore: add gitignore"], { cwd: repoD });

  // Prepare complex initial state before checkpoint:
  // 1) src/index.js has committed v1, staged v2, and working copy v3!
  fs.writeFileSync(path.join(repoD, "src", "index.js"), "// staged v2\n", "utf8");
  execFileSync("git", ["add", "src/index.js"], { cwd: repoD });
  fs.writeFileSync(path.join(repoD, "src", "index.js"), "// working copy v3\n", "utf8");

  // 2) Set assume-unchanged flag in .git/index on AGENTS.md
  execFileSync("git", ["update-index", "--assume-unchanged", "AGENTS.md"], { cwd: repoD });

  // 3) Create an existing ignored file before checkpoint (`build/pre-existing.bin`)
  fs.mkdirSync(path.join(repoD, "build"), { recursive: true });
  fs.writeFileSync(path.join(repoD, "build", "pre-existing.bin"), "PRE_EXISTING_BINARY_V1", "utf8");

  // Capture exact SHA-256 of .git/index right before checkpoint
  const gitIndexFile = path.join(repoD, ".git", "index");
  const indexShaBefore = crypto.createHash("sha256").update(fs.readFileSync(gitIndexFile)).digest("hex");

  // Create Checkpoint!
  const createOut = execFileSync(process.execPath, [CKPT_MGR, "create", "before-chaos", "--dir", repoD], {
    encoding: "utf8"
  });
  const ckptIdMatch = createOut.match(/(ckpt-[0-9T\-]+-before-chaos)/);
  const ckptId = ckptIdMatch ? ckptIdMatch[1] : "";

  // Now wreak chaos after the checkpoint:
  // - Modify tracked & staged src/index.js to v99
  fs.writeFileSync(path.join(repoD, "src", "index.js"), "// chaos v99\n", "utf8");
  execFileSync("git", ["add", "src/index.js"], { cwd: repoD });
  // - Clear assume-unchanged flag on AGENTS.md
  execFileSync("git", ["update-index", "--no-assume-unchanged", "AGENTS.md"], { cwd: repoD });
  // - Create new tracked/staged file
  fs.writeFileSync(path.join(repoD, "src", "new-staged.js"), " staged\n", "utf8");
  execFileSync("git", ["add", "src/new-staged.js"], { cwd: repoD });
  // - Create new untracked file
  fs.writeFileSync(path.join(repoD, "src", "new-untracked.js"), "untracked\n", "utf8");
  // - Create new IGNORED files (`build/resultado.bin` and `debug.log`)
  fs.writeFileSync(path.join(repoD, "build", "resultado.bin"), "POST_CKPT_IGNORED_ARTIFACT", "utf8");
  fs.writeFileSync(path.join(repoD, "debug.log"), "POST_CKPT_LOG", "utf8");
  // - Corrupt pre-existing ignored file
  fs.writeFileSync(path.join(repoD, "build", "pre-existing.bin"), "CORRUPTED_BINARY", "utf8");

  // Execute Rollback!
  execFileSync(process.execPath, [CKPT_MGR, "rollback", ckptId, "--dir", repoD], {
    encoding: "utf8"
  });

  // Verify D3: Working copy of src/index.js is v3, and new tracked/untracked files are gone
  const workingIndexJs = fs.readFileSync(path.join(repoD, "src", "index.js"), "utf8");
  const stagedIndexJs = execFileSync("git", ["show", ":src/index.js"], { cwd: repoD, encoding: "utf8" });
  assertTest(
    "D3. Rollback restaura copia de trabajo (v3), copia en stage (v2) y elimina nuevos tracked/untracked",
    workingIndexJs === "// working copy v3\n" &&
      stagedIndexJs === "// staged v2\n" &&
      !fs.existsSync(path.join(repoD, "src", "new-staged.js")) &&
      !fs.existsSync(path.join(repoD, "src", "new-untracked.js"))
  );

  // Verify D4 (NEW P0): Ignored files created after checkpoint (`build/resultado.bin`, `debug.log`) are DELETED,
  // and pre-existing ignored file (`build/pre-existing.bin`) is restored to `PRE_EXISTING_BINARY_V1`!
  assertTest(
    "D4 [P0]. Rollback elimina archivos ignorados por .gitignore creados después del checkpoint (build/resultado.bin, debug.log) y restaura ignorados previos",
    !fs.existsSync(path.join(repoD, "build", "resultado.bin")) &&
      !fs.existsSync(path.join(repoD, "debug.log")) &&
      fs.readFileSync(path.join(repoD, "build", "pre-existing.bin"), "utf8") === "PRE_EXISTING_BINARY_V1"
  );

  // Verify D5 (NEW P0): Exact binary .git/index SHA-256 and assume-unchanged flag are 100% preserved!
  const indexShaAfter = crypto.createHash("sha256").update(fs.readFileSync(gitIndexFile)).digest("hex");
  const lsFilesV = execFileSync("git", ["ls-files", "-v", "AGENTS.md"], { cwd: repoD, encoding: "utf8" });
  assertTest(
    "D5 [P0]. Rollback restaura el archivo binario .git/index exacto (SHA-256 idéntico y flag assume-unchanged 'h' intacto)",
    indexShaAfter === indexShaBefore && lsFilesV.startsWith("h "),
    `indexShaAfter=${indexShaAfter} vs indexShaBefore=${indexShaBefore}, lsFilesV=${lsFilesV.trim()}`
  );
} finally {
  fs.rmSync(repoD, { recursive: true, force: true });
}


// =============================================================================
// SUITE E: Portabilidad Multiplataforma, Versión Única v5.2.0 y Core Lean Determinista
// =============================================================================
console.log("\n--- [Suite E] Portabilidad Multiplataforma, Versión Única y Core Lean (v5.2.0) ---");

{
  const pkgRootCandidates = [
    path.join(__dirname, ".."),
    path.join(os.homedir(), ".gemini", "config")
  ];
  const verFile = pkgRootCandidates
    .map((r) => path.join(r, "version.json"))
    .find((p) => fs.existsSync(p));

  let verData = null;
  if (verFile) {
    try {
      verData = JSON.parse(fs.readFileSync(verFile, "utf8"));
    } catch (_) {}
  }

  assertTest(
    "E1. Fuente única version.json presente y sincronizada en v5.3.0",
    Boolean(
      verData &&
        verData.version === "5.3.0" &&
        verData.maxParallelConcurrency >= 2 &&
        verData.maxAuditCycles === 5
    ),
    JSON.stringify(verData),
    "STATIC"
  );

  // E2: Cero uso de process.env.USERPROFILE ni rutas fijas Users/Admin en scripts instalados
  const scriptFiles = ["pre-tool-guard.cjs", "stop-gate-guard.cjs", "verify-gate.cjs", "checkpoint-manager.cjs", "init-project-memory.cjs", "session-brief.cjs", "test-ia-factory.cjs"];
  let portabilityViolations = [];
  for (const sf of scriptFiles) {
    const p = path.join(__dirname, sf);
    if (!fs.existsSync(p)) continue;
    const raw = fs.readFileSync(p, "utf8");
    if (sf !== "test-ia-factory.cjs" && /process\.env\.USERPROFILE/.test(raw)) {
      portabilityViolations.push(sf + ": process.env.USERPROFILE");
    }
    const badJoinRe = new RegExp("path\\.join\\(\\s*process\\.env\\." + "USER" + "PROFILE");
    if (sf === "test-ia-factory.cjs" && badJoinRe.test(raw)) {
      portabilityViolations.push(sf + ": legacy join");
    }
    if (/Users[\\/]+Admin/i.test(raw) && sf !== "test-ia-factory.cjs") {
      portabilityViolations.push(sf + ": hardcoded Users/Admin");
    }
  }
  assertTest(
    "E2. Portabilidad multiplataforma: cero path.join(USERPROFILE) ni rutas Users/Admin en scripts",
    portabilityViolations.length === 0,
    portabilityViolations.join(", "),
    "STATIC"
  );

  // E3.1 & E3.2: init-project-memory.cjs detecta Web vs No-Web, inicializa Git main+dev y enlaza solo perfiles activos
  const initScript = path.join(__dirname, "init-project-memory.cjs");
  const cliProj = fs.mkdtempSync(path.join(os.tmpdir(), "agy-v52-init-cli-"));
  const webProj = fs.mkdtempSync(path.join(os.tmpdir(), "agy-v52-init-web-"));
  try {
    fs.writeFileSync(path.join(cliProj, "package.json"), JSON.stringify({ name: "cli-tool" }), "utf8");
    const rCli = spawnSync(process.execPath, [initScript, "--dir", cliProj, "--local-only", "--skip-git-hooks"], { encoding: "utf8", timeout: 20000 });
    const cliAgents = fs.existsSync(path.join(cliProj, "AGENTS.md")) ? fs.readFileSync(path.join(cliProj, "AGENTS.md"), "utf8") : "";
    assertTest(
      "E3.1 [Init No-Web]. Crea AGENTS.md, STATE.md, .verify-gate.json y Git main/dev SIN crear FEATURE_MAP.md ni tokens.css",
      rCli.status === 0 &&
        fs.existsSync(path.join(cliProj, "docs", "STATE.md")) &&
        fs.existsSync(path.join(cliProj, ".git")) &&
        !fs.existsSync(path.join(cliProj, "docs", "FEATURE_MAP.md")) &&
        !fs.existsSync(path.join(cliProj, "docs", "tokens.css")) &&
        !cliAgents.includes("web-ui.md") &&
        !cliAgents.includes("3d-webgl.md"),
      rCli.stdout + rCli.stderr,
      "RUNTIME-UNIT"
    );

    fs.writeFileSync(path.join(webProj, "package.json"), JSON.stringify({ name: "web-3d", dependencies: { react: "^19.0.0", three: "^0.170.0" } }), "utf8");
    const rWeb = spawnSync(process.execPath, [initScript, "--dir", webProj, "--local-only", "--skip-git-hooks"], { encoding: "utf8", timeout: 20000 });
    const webAgents = fs.existsSync(path.join(webProj, "AGENTS.md")) ? fs.readFileSync(path.join(webProj, "AGENTS.md"), "utf8") : "";
    assertTest(
      "E3.2 [Init Web+3D]. Detecta Web+3D, crea FEATURE_MAP.md + tokens.css y enlaza solo web-ui.md + 3d-webgl.md",
      rWeb.status === 0 &&
        fs.existsSync(path.join(webProj, "docs", "FEATURE_MAP.md")) &&
        fs.existsSync(path.join(webProj, "docs", "tokens.css")) &&
        webAgents.includes("web-ui.md") &&
        webAgents.includes("3d-webgl.md") &&
        !webAgents.includes("firmware.md"),
      rWeb.stdout + rWeb.stderr,
      "RUNTIME-UNIT"
    );

    // E3.3: session-brief.cjs genera resumen compacto <=40 líneas
    const briefScript = path.join(__dirname, "session-brief.cjs");
    const rBrief = spawnSync(process.execPath, [briefScript, "--dir", webProj], { encoding: "utf8", timeout: 10000 });
    const briefLines = (rBrief.stdout || "").trim().split(/\r?\n/);
    assertTest(
      "E3.3 [Session Brief]. Devuelve resumen compacto <=40 líneas con rama, perfiles y STATE.md",
      rBrief.status === 0 &&
        briefLines.length <= 40 &&
        rBrief.stdout.includes("SESSION BRIEF") &&
        rBrief.stdout.includes("web-ui.md"),
      rBrief.stdout + rBrief.stderr,
      "RUNTIME-UNIT"
    );
  } finally {
    fs.rmSync(cliProj, { recursive: true, force: true });
    fs.rmSync(webProj, { recursive: true, force: true });
  }

  // E3.4: Auto-Merge respeta conflictos reales con dev sin forzar
  const conflictRepo = initTempGitRepo("agy-v52-conflict-");
  try {
    const today = getLocalTodayIsoDate();
    execFileSync("git", ["checkout", "dev"], { cwd: conflictRepo, stdio: "ignore" });
    fs.writeFileSync(path.join(conflictRepo, "src", "shared.js"), "exports.x = 'base';\n", "utf8");
    fs.writeFileSync(path.join(conflictRepo, "docs", "STATE.md"), makeValidStateMd(today, "src/shared.js"), "utf8");
    writeValidRoleReceipts(conflictRepo, ["src/shared.js"]);
    execFileSync("git", ["add", "-A"], { cwd: conflictRepo, stdio: "ignore" });
    execFileSync("git", ["commit", "--no-verify", "-m", "[Chore](Base): Add shared"], { cwd: conflictRepo, stdio: "ignore" });

    execFileSync("git", ["checkout", "-b", "feature/conflict-test"], { cwd: conflictRepo, stdio: "ignore" });
    fs.writeFileSync(path.join(conflictRepo, "src", "shared.js"), "exports.x = 'feature-side';\n", "utf8");
    fs.writeFileSync(path.join(conflictRepo, "docs", "STATE.md"), makeValidStateMd(today, "src/shared.js"), "utf8");
    writeValidRoleReceipts(conflictRepo, ["src/shared.js"]);
    execFileSync("git", ["add", "-A"], { cwd: conflictRepo, stdio: "ignore" });
    execFileSync("git", ["commit", "--no-verify", "-m", "[Feat](Shared): Feature edit"], { cwd: conflictRepo, stdio: "ignore" });

    // Mutate dev on same line to create real merge conflict
    execFileSync("git", ["checkout", "dev"], { cwd: conflictRepo, stdio: "ignore" });
    fs.writeFileSync(path.join(conflictRepo, "src", "shared.js"), "exports.x = 'dev-side';\n", "utf8");
    execFileSync("git", ["add", "-A"], { cwd: conflictRepo, stdio: "ignore" });
    execFileSync("git", ["commit", "--no-verify", "-m", "[Fix](Shared): Dev edit"], { cwd: conflictRepo, stdio: "ignore" });

    execFileSync("git", ["checkout", "feature/conflict-test"], { cwd: conflictRepo, stdio: "ignore" });
    writeValidRoleReceipts(conflictRepo, ["src/shared.js"]);
    const confRes = runGate(["--dir", conflictRepo, "--stop"], conflictRepo);
    assertTest(
      "E3.4 [Auto-Merge Conflict]. --stop BLOQUEA entrega ([MERGE-CONFLICT-RESOLVE-REQUIRED]) hasta resolver conflictos con dev",
      confRes.exitCode !== 0 &&
        confRes.output.includes("[MERGE-CONFLICT-RESOLVE-REQUIRED]") &&
        !confRes.output.includes("[AUTO-MERGE-REQUIRED]"),
      confRes.output,
      "RUNTIME-UNIT"
    );
  } finally {
    fs.rmSync(conflictRepo, { recursive: true, force: true });
  }

  // E3.5: Caché determinista por diffHash + pre-tool-guard mejoras v5.2.0
  const cacheRepo = initTempGitRepo("agy-v52-cache-");
  try {
    const today = getLocalTodayIsoDate();
    fs.writeFileSync(path.join(cacheRepo, "docs", "STATE.md"), makeValidStateMd(today, "src/index.js"), "utf8");
    const run1 = runGate(["--dir", cacheRepo, "--level", "standard"], cacheRepo);
    const run2 = runGate(["--dir", cacheRepo, "--level", "standard"], cacheRepo);
    assertTest(
      "E3.5 [Gate Cache]. Segunda ejecución sobre estado idéntico retorna GATE PASSED (cached)",
      run1.exitCode === 0 && run2.exitCode === 0 && run2.output.includes("GATE PASSED (cached)"),
      `RUN1: ${run1.exitCode} | RUN2: ${run2.output}`,
      "RUNTIME-UNIT"
    );

    const readHooksPath = runPreGuard({
      toolCall: { name: "run_command", args: { CommandLine: "git config --global core.hooksPath" } },
      workspacePaths: [cacheRepo]
    });
    const ampForce = runPreGuard({
      toolCall: { name: "run_command", args: { CommandLine: "& git push --force origin feature/x" } },
      workspacePaths: [cacheRepo]
    });
    assertTest(
      "E3.6 [PreTool v5.2]. Permite lectura 'git config --global core.hooksPath' y bloquea '& git push --force'",
      readHooksPath.decision === "allow" && ampForce.decision === "deny",
      JSON.stringify({ readHooksPath, ampForce }),
      "RUNTIME-UNIT"
    );
  } finally {
    fs.rmSync(cacheRepo, { recursive: true, force: true });
  }

  // E3.7: Gate determinista [MOTION-PRIMITIVES-REQUIRED] obliga a usar src/components/motion/ en React
  const motionRepo = initTempGitRepo("agy-v521-motion-");
  try {
    const today = getLocalTodayIsoDate();
    fs.writeFileSync(
      path.join(motionRepo, "package.json"),
      JSON.stringify({ name: "react-motion-test", scripts: { test: "node -e \"const assert=require('assert'); assert.strictEqual(1,1);\"" }, dependencies: { react: "^19.0.0", "framer-motion": "^11.0.0" } }, null, 2),
      "utf8"
    );
    fs.mkdirSync(path.join(motionRepo, "src", "components", "motion"), { recursive: true });
    fs.writeFileSync(path.join(motionRepo, "src", "components", "motion", "index.ts"), "export {};\n", "utf8");
    fs.writeFileSync(path.join(motionRepo, "docs", "COMPONENTS.md"), "# Componentes\n- `src/components/motion/index.ts`\n", "utf8");
    fs.writeFileSync(
      path.join(motionRepo, "docs", "DECISIONS.md"),
      "# Decisiones\n\n[TRIAJE-OSS]\n- Nivel: 1\n- Fuente: ~/.gemini/components/motion/\n- Licencia: MIT\n- Decisión: Primitivas Motion React.\n",
      "utf8"
    );
    fs.writeFileSync(
      path.join(motionRepo, "src", "BadView.tsx"),
      "import React from 'react';\nexport function BadView({ open }: { open: boolean }) { return <div>{open && <span>Hi</span>}</div>; }\n",
      "utf8"
    );
    fs.writeFileSync(
      path.join(motionRepo, "docs", "STATE.md"),
      makeValidStateMd(today, "package.json, src/BadView.tsx, src/components/motion/index.ts, docs/COMPONENTS.md, docs/DECISIONS.md"),
      "utf8"
    );
    writeValidRoleReceipts(motionRepo, ["src/BadView.tsx", "package.json"]);

    const failMotion = runGate(["--dir", motionRepo, "--level", "standard"], motionRepo);

    fs.writeFileSync(
      path.join(motionRepo, "src", "BadView.tsx"),
      "import React from 'react';\nimport { MotionPersistentSurface } from './components/motion';\nexport function BadView({ open }: { open: boolean }) { return <MotionPersistentSurface>{open && <span>Hi</span>}</MotionPersistentSurface>; }\n",
      "utf8"
    );
    const passMotion = runGate(["--dir", motionRepo, "--level", "standard"], motionRepo);
    assertTest(
      "E3.7 [Motion Primitives Gate]. Bloquea React UI condicional sin src/components/motion/ y aprueba al importar MotionPersistentSurface",
      failMotion.exitCode !== 0 &&
        failMotion.output.includes("[MOTION-PRIMITIVES-REQUIRED]") &&
        passMotion.exitCode === 0,
      `FAIL_OUT: ${failMotion.output}\nPASS_OUT: ${passMotion.output}`,
      "RUNTIME-UNIT"
    );
  } finally {
    fs.rmSync(motionRepo, { recursive: true, force: true });
  }

  // E3.8: ui-physics-probe.cjs detecta salto de 0ms en hermano real en Chrome headless
  const probeScript = path.join(__dirname, "ui-physics-probe.cjs");
  if (fs.existsSync(probeScript)) {
    const probeTmp = fs.mkdtempSync(path.join(os.tmpdir(), "agy-v521-probe-"));
    try {
      const badHtml = path.join(probeTmp, "bad.html");
      fs.writeFileSync(
        badHtml,
        `<!doctype html><html><body>
          <button id="add">Add</button>
          <div id="stack" style="position:fixed;bottom:20px;right:20px;display:flex;flex-direction:column;gap:8px;">
            <div class="toast" style="height:40px;background:#eee;">First</div>
          </div>
          <script>
            document.getElementById('add').onclick = () => {
              const d = document.createElement('div');
              d.className = 'toast';
              d.style.height = '40px';
              d.textContent = 'Second';
              document.getElementById('stack').appendChild(d);
            };
          </script>
        </body></html>`,
        "utf8"
      );
      const probeFail = spawnSync(process.execPath, [probeScript, "--file", badHtml, "--max-clicks", "2"], {
        encoding: "utf8",
        timeout: 30000
      });
      assertTest(
        "E3.8 [Live UI Physics Probe]. Detecta salto de 0ms en hermano (.toast) dentro de Chrome headless",
        probeFail.status !== 0 && (probeFail.stdout || "").includes("[UI-TELEPORT]"),
        (probeFail.stdout || "") + (probeFail.stderr || ""),
        "LIVE-E2E"
      );
    } finally {
      fs.rmSync(probeTmp, { recursive: true, force: true });
    }
  }

  // E3.9: Demo Co-evolution (init-project-memory --enable-demo + [DEMO-COEVOLUTION-REQUIRED] + src/ *.demo.ts import block)
  const demoRepo = initTempGitRepo("agy-v522-demo-coev-");
  try {
    const today = getLocalTodayIsoDate();
    fs.writeFileSync(
      path.join(demoRepo, "package.json"),
      JSON.stringify(
        {
          name: "react-demo-coev-test",
          scripts: { test: "node -e \"const assert=require('assert'); assert.strictEqual(1,1);\"" },
          dependencies: { react: "^19.0.0" }
        },
        null,
        2
      ),
      "utf8"
    );
    const customRuleFixture = [{ id: "datos-reales-only", description: "No mocks", filePattern: "\\.(ts|tsx)$", forbidPattern: "FAKE_DATA" }];
    const customCheckFixture = [{ name: "echo-check", command: "node -e \"process.exit(0)\"" }];
    fs.writeFileSync(
      path.join(demoRepo, ".verify-gate.json"),
      JSON.stringify(
        {
          level: "strict",
          baseBranch: "dev",
          stacks: ["web"],
          customChecks: customCheckFixture,
          customRules: customRuleFixture
        },
        null,
        2
      ),
      "utf8"
    );

    const initScript = path.join(__dirname, "init-project-memory.cjs");
    const enableRes = spawnSync(
      process.execPath,
      [initScript, "--dir", demoRepo, "--enable-demo", "--local-only", "--skip-git-hooks"],
      { encoding: "utf8", timeout: 30000 }
    );
    const updatedCfg = JSON.parse(fs.readFileSync(path.join(demoRepo, ".verify-gate.json"), "utf8"));
    const cfgPreserved =
      enableRes.status === 0 &&
      updatedCfg.level === "strict" &&
      JSON.stringify(updatedCfg.customRules) === JSON.stringify(customRuleFixture) &&
      JSON.stringify(updatedCfg.customChecks) === JSON.stringify(customCheckFixture) &&
      updatedCfg.demoMode &&
      updatedCfg.demoMode.enabled === true &&
      updatedCfg.demoMode.allowInMain === false &&
      fs.existsSync(path.join(demoRepo, "demo.html")) &&
      fs.existsSync(path.join(demoRepo, "demo", "main.tsx"));

    // Setup user-data feature without orders.demo.ts -> must fail [DEMO-COEVOLUTION-REQUIRED]
    fs.mkdirSync(path.join(demoRepo, "src", "features", "orders"), { recursive: true });
    fs.writeFileSync(
      path.join(demoRepo, "src", "features", "orders", "OrdersView.tsx"),
      "import React from 'react';\nexport async function loadOrders() { return fetch('/api/orders'); }\nexport function OrdersView() { return <div>Orders</div>; }\n",
      "utf8"
    );
    fs.writeFileSync(path.join(demoRepo, "docs", "tokens.css"), ":root { --primary-base: #2563eb; --secondary-base: #6b7280; }\n", "utf8");
    fs.writeFileSync(
      path.join(demoRepo, "docs", "DECISIONS.md"),
      "# Decisiones\n\n[TRIAJE-OSS]\n- Nivel: 1\n- Fuente: ~/.gemini/components/motion/\n- Licencia: MIT\n- Decisión: React + Motion primitives.\n",
      "utf8"
    );
    fs.writeFileSync(
      path.join(demoRepo, "docs", "COMPONENTS.md"),
      "# Componentes\n- `src/components/motion/index.ts`\n",
      "utf8"
    );
    fs.writeFileSync(
      path.join(demoRepo, ".verify-e2e-receipt.json"),
      JSON.stringify({
        generatedBy: "ui-physics-probe.cjs",
        status: "PASS",
        url: "http://localhost:5173",
        verifiedAt: new Date(Date.now() + 10000).toISOString(),
        consoleErrors: 0,
        teleportViolations: 0,
        exitOverlapViolations: 0,
        restartGlitchViolations: 0,
        stallViolations: 0,
        typewriterShiftViolations: 0,
        persistenceViolations: 0,
        routesChecked: ["/"]
      }),
      "utf8"
    );
    fs.writeFileSync(
      path.join(demoRepo, "docs", "STATE.md"),
      makeValidStateMd(
        today,
        "package.json, .verify-gate.json, demo.html, demo/main.tsx, demo/DemoApp.tsx, src/routes/demo.tsx, src/components/DemoToggleLink.tsx, src/features/orders/OrdersView.tsx, src/features/orders/orders.demo.ts, src/features/comments/CommentsView.tsx, src/features/exemptEmpty/ExemptEmpty.tsx, src/features/exemptValid/ExemptValid.tsx, src/components/motion/index.ts, src/components/motion/MotionPersistentButton.tsx, src/components/motion/MotionPersistentSurface.tsx, src/components/motion/MotionPresenceList.tsx, src/components/motion/MotionToastStack.tsx, docs/COMPONENTS.md, docs/DECISIONS.md, docs/tokens.css"
      ),
      "utf8"
    );
    writeValidRoleReceipts(demoRepo, ["src/features/orders/OrdersView.tsx", "package.json"]);

    const failCoev = runGate(["--dir", demoRepo, "--level", "standard"], demoRepo);

    // Add orders.demo.ts (containing FAKE_DATA to also verify datos-reales-only exemption) -> must pass
    fs.writeFileSync(
      path.join(demoRepo, "src", "features", "orders", "orders.demo.ts"),
      "export const FAKE_DATA = [{ id: 'ord-1', total: 42 }];\n",
      "utf8"
    );
    // Comment-only fetch/toggleDemo must NOT trigger false positives
    fs.mkdirSync(path.join(demoRepo, "src", "features", "comments"), { recursive: true });
    fs.writeFileSync(
      path.join(demoRepo, "src", "features", "comments", "CommentsView.tsx"),
      "// Example: fetch('/api/comments') and toggleDemo() should be ignored\nexport function CommentsView() { return <div>Static</div>; }\n",
      "utf8"
    );
    // Valid // demo-exempt: <reason> must pass
    fs.mkdirSync(path.join(demoRepo, "src", "features", "exemptValid"), { recursive: true });
    fs.writeFileSync(
      path.join(demoRepo, "src", "features", "exemptValid", "ExemptValid.tsx"),
      "// demo-exempt: salud publica sin datos de usuario\nexport async function ping() { return fetch('/health'); }\n",
      "utf8"
    );
    const passCoev = runGate(["--dir", demoRepo, "--level", "standard"], demoRepo);

    // Empty // demo-exempt: (no reason) MUST still fail
    fs.mkdirSync(path.join(demoRepo, "src", "features", "exemptEmpty"), { recursive: true });
    fs.writeFileSync(
      path.join(demoRepo, "src", "features", "exemptEmpty", "ExemptEmpty.tsx"),
      "// demo-exempt:\nexport async function loadX() { return fetch('/api/x'); }\n",
      "utf8"
    );
    const failExemptEmpty = runGate(["--dir", demoRepo, "--level", "standard"], demoRepo);
    fs.rmSync(path.join(demoRepo, "src", "features", "exemptEmpty"), { recursive: true, force: true });

    // Existing orders.demo.ts that is NOT modified in diff MUST fail [DEMO-COEVOLUTION-REQUIRED]
    execFileSync("git", ["add", "."], { cwd: demoRepo });
    execFileSync("git", ["commit", "-m", "feat: add orders and demo"], { cwd: demoRepo });
    fs.writeFileSync(
      path.join(demoRepo, "src", "features", "orders", "OrdersView.tsx"),
      "import React from 'react';\nexport async function loadOrders() { return fetch('/api/orders?v=2'); }\nexport function OrdersView() { return <div>Orders v2</div>; }\n",
      "utf8"
    );
    const failStaleDemo = runGate(["--dir", demoRepo, "--level", "standard"], demoRepo);

    // Production src/ importing *.demo.ts with allowInMain: false -> must fail [DEMO_LEAK_BLOCKED]
    fs.writeFileSync(
      path.join(demoRepo, "src", "features", "orders", "OrdersView.tsx"),
      "import React from 'react';\nimport { FAKE_DATA } from './orders.demo';\nexport async function loadOrders() { return fetch('/api/orders'); }\nexport function OrdersView() { return <div>{FAKE_DATA.length}</div>; }\n",
      "utf8"
    );
    const failImport = runGate(["--dir", demoRepo, "--level", "standard"], demoRepo);

    // --allow-demo-in-main scaffolds DemoApp.tsx, src/routes/demo.tsx, DemoToggleLink.tsx;
    // re-running --enable-demo without flag MUST preserve allowInMain: true;
    // --disallow-demo-in-main sets allowInMain: false.
    const allowRes = spawnSync(
      process.execPath,
      [initScript, "--dir", demoRepo, "--enable-demo", "--allow-demo-in-main", "--local-only", "--skip-git-hooks"],
      { encoding: "utf8", timeout: 30000 }
    );
    const allowCfg = JSON.parse(fs.readFileSync(path.join(demoRepo, ".verify-gate.json"), "utf8"));
    const scaffoldOk =
      allowRes.status === 0 &&
      allowCfg.demoMode &&
      allowCfg.demoMode.allowInMain === true &&
      fs.existsSync(path.join(demoRepo, "demo", "DemoApp.tsx")) &&
      fs.existsSync(path.join(demoRepo, "src", "routes", "demo.tsx")) &&
      fs.existsSync(path.join(demoRepo, "src", "components", "DemoToggleLink.tsx"));

    spawnSync(
      process.execPath,
      [initScript, "--dir", demoRepo, "--enable-demo", "--local-only", "--skip-git-hooks"],
      { encoding: "utf8", timeout: 30000 }
    );
    const preservedAllowCfg = JSON.parse(fs.readFileSync(path.join(demoRepo, ".verify-gate.json"), "utf8"));
    const allowPreserved = preservedAllowCfg.demoMode && preservedAllowCfg.demoMode.allowInMain === true;

    spawnSync(
      process.execPath,
      [initScript, "--dir", demoRepo, "--enable-demo", "--disallow-demo-in-main", "--local-only", "--skip-git-hooks"],
      { encoding: "utf8", timeout: 30000 }
    );
    const disallowedCfg = JSON.parse(fs.readFileSync(path.join(demoRepo, ".verify-gate.json"), "utf8"));
    const disallowOk = disallowedCfg.demoMode && disallowedCfg.demoMode.allowInMain === false;

    assertTest(
      "E3.9 [Demo Co-evolution]. --enable-demo preserva level/customRules/allowInMain, crea scaffold /demo, ignora comentarios, exige motivo en demo-exempt, detecta demo desactualizado y bloquea import *.demo en src/",
      cfgPreserved &&
        failCoev.exitCode !== 0 &&
        failCoev.output.includes("[DEMO-COEVOLUTION-REQUIRED]") &&
        passCoev.exitCode === 0 &&
        failExemptEmpty.exitCode !== 0 &&
        failExemptEmpty.output.includes("[DEMO-COEVOLUTION-REQUIRED]") &&
        failStaleDemo.exitCode !== 0 &&
        failStaleDemo.output.includes("[DEMO-COEVOLUTION-REQUIRED]") &&
        failImport.exitCode !== 0 &&
        failImport.output.includes("[DEMO_LEAK_BLOCKED]") &&
        scaffoldOk &&
        allowPreserved &&
        disallowOk,
      `cfgPreserved=${cfgPreserved} scaffoldOk=${scaffoldOk} allowPreserved=${allowPreserved} disallowOk=${disallowOk}\nFAIL_COEV=${failCoev.exitCode}\nPASS_COEV=${passCoev.exitCode}\nFAIL_EXEMPT_EMPTY=${failExemptEmpty.exitCode}\nFAIL_STALE=${failStaleDemo.exitCode}\nFAIL_IMPORT=${failImport.exitCode}`,
      "RUNTIME-UNIT"
    );
  } finally {
    fs.rmSync(demoRepo, { recursive: true, force: true });
  }

  // E3.10: ui-physics-probe submit form without full-page reload crash + [UI-MINIMALISM-VIOLATION] gate
  const minRepo = initTempGitRepo("agy-v524-submit-min-");
  try {
    const today = getLocalTodayIsoDate();
    const formHtml = `<!doctype html><html><head><style>
      button { transition: transform 220ms ease; padding: 10px 16px; }
      button.saved { transform: scale(1.04); }
    </style></head><body>
      <form action="/should-not-reload" method="get" onsubmit="document.getElementById('subBtn').classList.add('saved');">
        <button id="subBtn" type="submit">Guardar</button>
      </form>
      <a id="navLink" href="/should-not-reload">Ir a otra página</a>
    </body></html>`;
    const formHtmlPath = path.join(minRepo, "form-probe.html");
    fs.writeFileSync(formHtmlPath, formHtml, "utf8");
    const probeScript = path.join(__dirname, "ui-physics-probe.cjs");
    const probeRes = spawnSync(process.execPath, [probeScript, "--file", formHtmlPath, "--max-clicks", "3"], {
      encoding: "utf8",
      timeout: 30000
    });
    const probeSubmitOk =
      probeRes.status === 0 &&
      (probeRes.stdout || "").includes("VERDICT: UI PHYSICS PROBE PASSED");

    // [UI-MINIMALISM-VIOLATION] on >=3 dividers vs clean / exempt
    fs.writeFileSync(
      path.join(minRepo, "package.json"),
      JSON.stringify({
        name: "ui-min-test",
        scripts: { test: "node -e \"const assert=require('assert'); assert.strictEqual(1,1);\"" },
        dependencies: { react: "^19.0.0" }
      }),
      "utf8"
    );
    fs.writeFileSync(path.join(minRepo, "docs", "tokens.css"), ":root { --primary-base: #2563eb; --secondary-base: #6b7280; }\n", "utf8");
    fs.writeFileSync(
      path.join(minRepo, "docs", "DECISIONS.md"),
      "# Decisiones\n\n[TRIAJE-OSS]\n- Nivel: 1\n- Fuente: Propia\n- Licencia: Propia\n- Decisión: UI.\n",
      "utf8"
    );
    fs.writeFileSync(path.join(minRepo, "docs", "COMPONENTS.md"), "# Componentes\n- Panel.tsx\n", "utf8");
    fs.writeFileSync(
      path.join(minRepo, ".verify-e2e-receipt.json"),
      JSON.stringify({
        generatedBy: "ui-physics-probe.cjs",
        status: "PASS",
        url: "http://localhost:5173",
        verifiedAt: new Date(Date.now() + 10000).toISOString(),
        consoleErrors: 0,
        teleportViolations: 0,
        exitOverlapViolations: 0,
        restartGlitchViolations: 0,
        stallViolations: 0,
        typewriterShiftViolations: 0,
        persistenceViolations: 0,
        routesChecked: ["/"]
      }),
      "utf8"
    );
    fs.mkdirSync(path.join(minRepo, "src", "components"), { recursive: true });
    fs.writeFileSync(
      path.join(minRepo, "src", "components", "Panel.tsx"),
      "import React from 'react';\nexport function Panel() { return <div className='divide-y'><hr /><hr /><span>A</span></div>; }\n",
      "utf8"
    );
    fs.writeFileSync(
      path.join(minRepo, "docs", "STATE.md"),
      makeValidStateMd(today, "package.json, src/components/Panel.tsx, docs/tokens.css, docs/DECISIONS.md, docs/COMPONENTS.md, form-probe.html"),
      "utf8"
    );
    writeValidRoleReceipts(minRepo, ["src/components/Panel.tsx", "package.json"]);
    const failMin = runGate(["--dir", minRepo, "--level", "standard"], minRepo);

    fs.writeFileSync(
      path.join(minRepo, "src", "components", "Panel.tsx"),
      "// ui-minimalism-exempt: tabla comparativa\nimport React from 'react';\nexport function Panel() { return <div className='divide-y'><hr /><hr /><span>A</span></div>; }\n",
      "utf8"
    );
    const passMin = runGate(["--dir", minRepo, "--level", "standard"], minRepo);

    assertTest(
      "E3.10 [UI Submit Probe + Minimalism Gate]. ui-physics-probe prueba type='submit' sin crash de navegación y [UI-MINIMALISM-VIOLATION] bloquea >=3 divisores salvo exención",
      probeSubmitOk &&
        failMin.exitCode !== 0 &&
        failMin.output.includes("[UI-MINIMALISM-VIOLATION]") &&
        passMin.exitCode === 0,
      `probeSubmitOk=${probeSubmitOk} failMin=${failMin.exitCode} passMin=${passMin.exitCode}\nPROBE=${probeRes.stdout}\n${probeRes.stderr}`,
      "LIVE-E2E"
    );
  } finally {
    fs.rmSync(minRepo, { recursive: true, force: true });
  }

  // E3.11: Mobile (React Native / Expo) native dialog block (Alert.alert / ToastAndroid in .tsx & .ts),
  // AppModal.tsx scaffold without web framer-motion, and [RN-MODAL-NATIVE-BLOCKED] / [RN-MOTION-PRIMITIVES-REQUIRED]
  const mobRepo = initTempGitRepo("agy-v525-mobile-rn-");
  try {
    const today = getLocalTodayIsoDate();
    fs.writeFileSync(
      path.join(mobRepo, "package.json"),
      JSON.stringify({
        name: "atlas-mobile-app",
        scripts: { test: "node -e \"const assert=require('assert'); assert.strictEqual(1,1);\"" },
        dependencies: { react: "^19.0.0", "react-native": "0.79.0", expo: "~53.0.0" }
      }),
      "utf8"
    );
    const initScript = path.join(__dirname, "init-project-memory.cjs");
    const initMob = spawnSync(
      process.execPath,
      [initScript, "--dir", mobRepo, "--force", "--local-only", "--skip-git-hooks"],
      { encoding: "utf8", timeout: 30000 }
    );
    const mobAgents = fs.existsSync(path.join(mobRepo, "AGENTS.md"))
      ? fs.readFileSync(path.join(mobRepo, "AGENTS.md"), "utf8")
      : "";
    const scaffoldMobOk =
      initMob.status === 0 &&
      mobAgents.includes("mobile-rn.md") &&
      !mobAgents.includes("web-ui.md") &&
      fs.existsSync(path.join(mobRepo, "src", "components", "ui", "AppModal.tsx")) &&
      !fs.existsSync(path.join(mobRepo, "src", "components", "motion"));

    fs.mkdirSync(path.join(mobRepo, "src", "screens"), { recursive: true });
    fs.mkdirSync(path.join(mobRepo, "src", "hooks"), { recursive: true });
    fs.writeFileSync(
      path.join(mobRepo, "docs", "DECISIONS.md"),
      "# Decisiones\n\n[TRIAJE-OSS]\n- Nivel: 1\n- Fuente: ~/.gemini/components/mobile/AppModal.tsx\n- Licencia: MIT\n- Decisión: React Native + Reanimated.\n",
      "utf8"
    );
    fs.writeFileSync(
      path.join(mobRepo, "docs", "STATE.md"),
      makeValidStateMd(
        today,
        "package.json, AGENTS.md, .verify-gate.json, .gitignore, docs/COMPONENTS.md, docs/DECISIONS.md, docs/PLAY_CONSOLE_CHECKLIST.md, src/components/ui/AppModal.tsx, src/screens/HomeScreen.tsx, src/hooks/useAlertCheck.ts"
      ),
      "utf8"
    );
    writeValidRoleReceipts(mobRepo, ["src/screens/HomeScreen.tsx", "src/hooks/useAlertCheck.ts", "package.json"]);

    // 1. Alert.alert inside a .ts hook -> must fail [NATIVE-DIALOG-BLOCKED]
    fs.writeFileSync(
      path.join(mobRepo, "src", "hooks", "useAlertCheck.ts"),
      "import { Alert } from 'react-native';\nexport function notify() { Alert.alert('Error', 'Fallo'); }\n",
      "utf8"
    );
    const failAlertHook = runGate(["--dir", mobRepo, "--level", "standard", "--skip-android-probe"], mobRepo);

    // 2. ToastAndroid in .tsx -> must fail [NATIVE-DIALOG-BLOCKED]
    fs.writeFileSync(
      path.join(mobRepo, "src", "hooks", "useAlertCheck.ts"),
      "// Alert.alert('commented') must not fail\nexport function notify() { return true; }\n",
      "utf8"
    );
    fs.writeFileSync(
      path.join(mobRepo, "src", "screens", "HomeScreen.tsx"),
      "import React from 'react';\nimport { ToastAndroid, View } from 'react-native';\nexport function HomeScreen() { ToastAndroid.show('Hola', ToastAndroid.SHORT); return <View />; }\n",
      "utf8"
    );
    const failToast = runGate(["--dir", mobRepo, "--level", "standard", "--skip-android-probe"], mobRepo);

    // 3. Raw <Modal> (aliased) from react-native in screen -> must fail [RN-MODAL-NATIVE-BLOCKED]
    fs.writeFileSync(
      path.join(mobRepo, "src", "screens", "HomeScreen.tsx"),
      "import React from 'react';\nimport { Modal as RNModal, View } from 'react-native';\nexport function HomeScreen({ open }: { open: boolean }) { return <View><RNModal visible={open} /></View>; }\n",
      "utf8"
    );
    const failRawModal = runGate(["--dir", mobRepo, "--level", "standard", "--skip-android-probe"], mobRepo);

    // 4. Multiline conditional JSX without react-native-reanimated -> must fail [RN-MOTION-PRIMITIVES-REQUIRED]
    fs.writeFileSync(
      path.join(mobRepo, "src", "screens", "HomeScreen.tsx"),
      "import React from 'react';\nimport { View } from 'react-native';\nexport function HomeScreen({ open }: { open: boolean }) { return <View>{open && (\n  <View />\n)}</View>; }\n",
      "utf8"
    );
    const failRnMotion = runGate(["--dir", mobRepo, "--level", "standard", "--skip-android-probe"], mobRepo);

    // 5. Clean screen using <AppModal> + react-native-reanimated -> must PASS with --skip-android-probe
    fs.writeFileSync(
      path.join(mobRepo, "src", "screens", "HomeScreen.tsx"),
      "import React from 'react';\nimport Animated, { FadeIn } from 'react-native-reanimated';\nimport { AppModal } from '../components/ui/AppModal';\nexport function HomeScreen({ open, onClose }: { open: boolean; onClose: () => void }) { return <Animated.View entering={FadeIn}><AppModal visible={open} title='Aviso' onClose={onClose} /></Animated.View>; }\n",
      "utf8"
    );
    const passMob = runGate(["--dir", mobRepo, "--level", "standard", "--skip-android-probe"], mobRepo);

    // 6. Without --skip-android-probe and without .verify-android-receipt.json:
    //    - If no ADB device is connected -> fails [ANDROID-UI-PROBE-REQUIRED]
    //    - If a real ADB device IS connected -> runs android-ui-probe.cjs and logs [Android ADB Runtime]
    const failNoAdbReceipt = runGate(["--dir", mobRepo, "--level", "standard"], mobRepo);
    const adbGateHandled =
      (failNoAdbReceipt.exitCode !== 0 && failNoAdbReceipt.output.includes("[ANDROID-UI-PROBE-REQUIRED]")) ||
      (failNoAdbReceipt.exitCode === 0 && failNoAdbReceipt.output.includes("[Android ADB Runtime]"));

    // 7. With fresh .verify-android-receipt.json -> must PASS without --skip-android-probe
    fs.writeFileSync(
      path.join(mobRepo, ".verify-android-receipt.json"),
      JSON.stringify({
        generatedBy: "android-ui-probe.cjs",
        status: "PASS",
        deviceSerial: "EMU-5554",
        packageName: "com.atlas.mobile",
        verifiedAt: new Date(Date.now() + 10000).toISOString(),
        totalFrames: 120,
        jankyFrames: 2,
        jankyPct: 1.67,
        p95Ms: 14,
        p99Ms: 19,
        nativeAlertDialogDetected: false,
        crashErrorsCount: 0,
        violations: []
      }),
      "utf8"
    );
    const passWithAdbReceipt = runGate(["--dir", mobRepo, "--level", "standard"], mobRepo);

    // 8. Pure unit checks of android-ui-probe.cjs parsers
    const androidProbe = require(path.join(__dirname, "android-ui-probe.cjs"));
    const parsedGfx = androidProbe.parseGfxInfo("Total frames rendered: 120\nJanky frames: 24 (20.00%)\n95th percentile: 38ms\n99th percentile: 52ms");
    const alertDetected = androidProbe.detectNativeAlertInUiDump('<node class="android.app.AlertDialog" resource-id="android:id/alertTitle" />');
    const cleanDump = androidProbe.detectNativeAlertInUiDump('<node class="android.view.ViewGroup" />');
    const crashParsed = androidProbe.parseLogcatErrors("E AndroidRuntime: FATAL EXCEPTION: main\nI ReactNativeJS: ok");
    const parsersOk =
      parsedGfx.totalFrames === 120 &&
      parsedGfx.jankyPct === 20 &&
      parsedGfx.p95Ms === 38 &&
      alertDetected === true &&
      cleanDump === false &&
      crashParsed.length === 1;

    assertTest(
      "E3.11 [Mobile RN/Expo + Android ADB Gate]. Detecta mobile sin web-ui/framer-motion, bloquea Alert.alert/ToastAndroid/<Modal>/UI sin Reanimated, exige recibo ADB o --skip-android-probe y parsea gfxinfo/uiautomator",
      scaffoldMobOk &&
        failAlertHook.exitCode !== 0 &&
        failAlertHook.output.includes("[NATIVE-DIALOG-BLOCKED]") &&
        failToast.exitCode !== 0 &&
        failToast.output.includes("[NATIVE-DIALOG-BLOCKED]") &&
        failRawModal.exitCode !== 0 &&
        failRawModal.output.includes("[RN-MODAL-NATIVE-BLOCKED]") &&
        failRnMotion.exitCode !== 0 &&
        failRnMotion.output.includes("[RN-MOTION-PRIMITIVES-REQUIRED]") &&
        passMob.exitCode === 0 &&
        adbGateHandled &&
        passWithAdbReceipt.exitCode === 0 &&
        parsersOk,
      `scaffoldMobOk=${scaffoldMobOk} failAlertHook=${failAlertHook.exitCode} failToast=${failToast.exitCode} failRawModal=${failRawModal.exitCode} failRnMotion=${failRnMotion.exitCode} passMob=${passMob.exitCode} failNoAdbReceipt=${failNoAdbReceipt.exitCode} passWithAdbReceipt=${passWithAdbReceipt.exitCode} parsersOk=${parsersOk}`,
      "RUNTIME-UNIT"
    );
  } finally {
    fs.rmSync(mobRepo, { recursive: true, force: true });
  }

  // E3.12: Plain CommonJS export integrity gate ([JS-EXPORT-MISSING])
  const jsExpRepo = initTempGitRepo("agy-v525-js-exports-");
  try {
    const today = getLocalTodayIsoDate();
    fs.writeFileSync(
      path.join(jsExpRepo, "package.json"),
      JSON.stringify({ name: "plain-js-server", scripts: { test: "node -e \"const assert=require('assert'); assert.strictEqual(1,1);\"" } }),
      "utf8"
    );
    fs.mkdirSync(path.join(jsExpRepo, "repositories"), { recursive: true });
    fs.mkdirSync(path.join(jsExpRepo, "routes"), { recursive: true });
    fs.writeFileSync(
      path.join(jsExpRepo, "repositories", "plans.js"),
      "function listPlans() { return []; }\nmodule.exports = { listPlans };\n",
      "utf8"
    );
    fs.writeFileSync(
      path.join(jsExpRepo, "repositories", "index.js"),
      "module.exports = { ...require('./plans') };\n",
      "utf8"
    );
    fs.writeFileSync(
      path.join(jsExpRepo, "repositories", "dynamic.js"),
      "module.exports = () => ({ anyKey: true });\n",
      "utf8"
    );
    fs.writeFileSync(
      path.join(jsExpRepo, "docs", "DECISIONS.md"),
      "# Decisiones\n\n[TRIAJE-OSS]\n- Nivel: 1\n- Fuente: Propia\n- Licencia: Propia\n- Decisión: JS plano.\n",
      "utf8"
    );
    fs.writeFileSync(
      path.join(jsExpRepo, "docs", "STATE.md"),
      makeValidStateMd(today, "package.json, repositories/plans.js, repositories/index.js, repositories/dynamic.js, routes/billing.js, docs/DECISIONS.md"),
      "utf8"
    );
    writeValidRoleReceipts(jsExpRepo, ["routes/billing.js", "repositories/plans.js", "repositories/index.js", "repositories/dynamic.js", "package.json"]);

    // 1. Missing getPlanById via index.js spread re-export -> MUST fail [JS-EXPORT-MISSING]
    fs.writeFileSync(
      path.join(jsExpRepo, "routes", "billing.js"),
      "const { listPlans, getPlanById } = require('../repositories');\nmodule.exports = { listPlans, getPlanById };\n",
      "utf8"
    );
    const failMissingExp = runGate(["--dir", jsExpRepo, "--level", "standard"], jsExpRepo);

    // 2. Valid import + dynamic module destructuring -> MUST pass with 0 false positives
    fs.writeFileSync(
      path.join(jsExpRepo, "routes", "billing.js"),
      "const { listPlans } = require('../repositories');\nconst { anyKey } = require('../repositories/dynamic');\nmodule.exports = { listPlans, anyKey };\n",
      "utf8"
    );
    const passValidExp = runGate(["--dir", jsExpRepo, "--level", "standard"], jsExpRepo);

    assertTest(
      "E3.12 [JS Export Integrity]. [JS-EXPORT-MISSING] detecta destructuring inexistente en require() con spreads y omite exports dinámicos",
      failMissingExp.exitCode !== 0 &&
        failMissingExp.output.includes("[JS-EXPORT-MISSING]") &&
        failMissingExp.output.includes("getPlanById") &&
        passValidExp.exitCode === 0,
      `failMissingExp=${failMissingExp.exitCode} passValidExp=${passValidExp.exitCode}\nFAIL_OUT=${failMissingExp.output}\nPASS_OUT=${passValidExp.output}`,
      "RUNTIME-UNIT"
    );
  } finally {
    fs.rmSync(jsExpRepo, { recursive: true, force: true });
  }

  // E3.13: Worktree isolation + anti-blind-merge + [MOTION-EXIT-REQUIRED] + [UI-EXIT-MISSING] (60Hz frame-by-frame)
  const wtExitRepo = initTempGitRepo("agy-v527-wt-exit-");
  try {
    const today = getLocalTodayIsoDate();
    // 1. pre-tool-guard: block --ours and block checkout on dirty working tree
    fs.writeFileSync(path.join(wtExitRepo, "src", "dirty.js"), "exports.x = 1;\n", "utf8");
    const preGuard = path.join(__dirname, "pre-tool-guard.cjs");
    const runPre = (cmd) =>
      spawnSync(process.execPath, [preGuard], {
        input: JSON.stringify({ toolCall: { name: "run_command", args: { CommandLine: cmd } }, workspacePaths: [wtExitRepo] }),
        encoding: "utf8",
        timeout: 10000
      });
    const denyOurs = runPre("git checkout --ours src/dirty.js");
    const denyDirtyCheckout = runPre("git checkout -b feature/other");
    const preOk =
      (denyOurs.stdout || "").includes("[MERGE-BLIND-OVERRIDE-BLOCKED]") &&
      (denyDirtyCheckout.stdout || "").includes("[WORKTREE-ISOLATION-REQUIRED]");

    // 2. verify-gate: [MOTION-EXIT-REQUIRED] when initial={...} has no exit / AnimatePresence
    fs.writeFileSync(
      path.join(wtExitRepo, "package.json"),
      JSON.stringify({
        name: "exit-motion-test",
        scripts: { test: "node -e \"const assert=require('assert'); assert.strictEqual(1,1);\"" },
        dependencies: { react: "^19.0.0", "framer-motion": "^11.0.0" }
      }),
      "utf8"
    );
    fs.writeFileSync(path.join(wtExitRepo, "docs", "tokens.css"), ":root { --primary-base: #2563eb; --secondary-base: #6b7280; }\n", "utf8");
    fs.writeFileSync(
      path.join(wtExitRepo, "docs", "DECISIONS.md"),
      "# Decisiones\n\n[TRIAJE-OSS]\n- Nivel: 1\n- Fuente: Propia\n- Licencia: Propia\n- Decisión: Motion.\n",
      "utf8"
    );
    fs.writeFileSync(path.join(wtExitRepo, "docs", "COMPONENTS.md"), "# Componentes\n- Card.tsx\n", "utf8");
    fs.mkdirSync(path.join(wtExitRepo, "src", "components", "motion"), { recursive: true });
    fs.writeFileSync(path.join(wtExitRepo, "src", "components", "motion", "index.ts"), "export {};\n", "utf8");
    fs.writeFileSync(
      path.join(wtExitRepo, "src", "components", "Card.tsx"),
      "import React from 'react';\nimport { motion } from 'framer-motion';\nimport { MotionPersistentSurface } from './motion';\nexport function Card() { return <MotionPersistentSurface><motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>Hi</motion.div></MotionPersistentSurface>; }\n",
      "utf8"
    );
    fs.writeFileSync(
      path.join(wtExitRepo, "docs", "STATE.md"),
      makeValidStateMd(today, "package.json, src/dirty.js, src/components/Card.tsx, docs/tokens.css, docs/DECISIONS.md, docs/COMPONENTS.md"),
      "utf8"
    );
    writeValidRoleReceipts(wtExitRepo, ["src/dirty.js", "src/components/Card.tsx", "package.json"]);
    const failExitReq = runGate(["--dir", wtExitRepo, "--level", "standard"], wtExitRepo);

    // 3. ui-physics-probe: 0ms unmount without exit animation MUST trigger [UI-EXIT-MISSING]
    const exitHtml = `<!doctype html><html><head><style>
      .box { width: 120px; height: 48px; background: #2563eb; color: #fff; }
    </style></head><body>
      <button id="closeBtn" onclick="const b=document.getElementById('targetBox'); if(b) b.remove();">Cerrar</button>
      <div id="targetBox" class="box" data-testid="target-box">Contenido</div>
    </body></html>`;
    const exitHtmlPath = path.join(wtExitRepo, "exit-missing.html");
    fs.writeFileSync(exitHtmlPath, exitHtml, "utf8");
    const probeScript = path.join(__dirname, "ui-physics-probe.cjs");
    const exitProbeRes = spawnSync(process.execPath, [probeScript, "--file", exitHtmlPath, "--max-clicks", "2"], {
      encoding: "utf8",
      timeout: 30000
    });
    const probeExitCaught =
      exitProbeRes.status !== 0 &&
      (exitProbeRes.stdout || "").includes("[UI-EXIT-MISSING]");

    assertTest(
      "E3.13 [Worktree Isolation + Exit Enforcement]. Bloquea --ours y checkout sobre árbol sucio, exige exit+AnimatePresence cuando hay initial, y detecta [UI-EXIT-MISSING] a 60Hz",
      preOk &&
        failExitReq.exitCode !== 0 &&
        failExitReq.output.includes("[MOTION-EXIT-REQUIRED]") &&
        probeExitCaught,
      `preOk=${preOk} failExitReq=${failExitReq.exitCode} probeExitCaught=${probeExitCaught}\nPROBE=${exitProbeRes.stdout}`,
      "LIVE-E2E"
    );
  } finally {
    fs.rmSync(wtExitRepo, { recursive: true, force: true });
  }
}

// =============================================================================
// E4: Free-Worker MCP Server (v5.1.0 - HTML Clean, JSON-RPC Stdio, FCC Gateway + Cache)
// =============================================================================
(async () => {
  const http = require("http");
  const mcpCandidates = [
    path.join(__dirname, "..", "mcp", "free-worker-mcp.cjs"),
    path.join(os.homedir(), ".gemini", "config", "mcp", "free-worker-mcp.cjs")
  ];
  const mcpPath = mcpCandidates.find((p) => fs.existsSync(p));
  assertTest(
    "E4.1 [Free-Worker MCP]. free-worker-mcp.cjs presente en el paquete o instalación",
    Boolean(mcpPath),
    mcpPath || "missing",
    "STATIC"
  );

  if (mcpPath) {
    const fwCacheDir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-fw-cache-"));
    const fwSampleDir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-fw-files-"));
    let mockServer = null;
    try {
      const fw = require(mcpPath);
      const cleaned = fw.cleanHtmlToText(
        "<html><head><style>.x{}</style><script>alert(1)</script></head><body><!-- c --><div>Precio: $120</div><p>Plan Pro</p></body></html>"
      );
      assertTest(
        "E4.2 [Free-Worker MCP]. cleanHtmlToText elimina <script>/<style>/comentarios y conserva texto limpio",
        !cleaned.includes("alert(1)") && !cleaned.includes(".x{}") && cleaned.includes("Precio: $120") && cleaned.includes("Plan Pro"),
        cleaned,
        "RUNTIME-UNIT"
      );

      // Stdio JSON-RPC subprocess test (initialize + tools/list + free_providers_status)
      const rpcInput = [
        JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
        JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
        JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
        JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "free_providers_status", arguments: {} } })
      ].join("\n") + "\n";
      const rpcProc = spawnSync(process.execPath, [mcpPath], {
        input: rpcInput,
        encoding: "utf8",
        env: { ...process.env, FCC_ENABLED: "0", OLLAMA_ENABLED: "0", FREE_WORKER_CACHE_DIR: fwCacheDir },
        timeout: 15000
      });
      const rpcLines = (rpcProc.stdout || "").trim().split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
      const initRes = rpcLines.find((r) => r.id === 1);
      const listRes = rpcLines.find((r) => r.id === 2);
      const statusRes = rpcLines.find((r) => r.id === 3);
      assertTest(
        "E4.3 [Free-Worker MCP]. Subproceso stdio JSON-RPC responde initialize, tools/list (4 tools) y free_providers_status",
        rpcProc.status === 0 &&
          initRes?.result?.serverInfo?.name === "free-worker-mcp" &&
          Array.isArray(listRes?.result?.tools) &&
          listRes.result.tools.length === 4 &&
          statusRes?.result?.isError === false,
        rpcProc.stdout || rpcProc.stderr,
        "RUNTIME-UNIT"
      );

      // Mock HTTP server simulating both target HTML site and FCC OpenAI-compatible gateway
      let llmHits = 0;
      let lastLlmUserMsg = "";
      mockServer = http.createServer((req, res) => {
        if (req.method === "GET" && req.url === "/page") {
          res.writeHead(200, { "Content-Type": "text/html" });
          res.end("<html><script>evil()</script><body><h1>Catalog</h1><p>Item A: $49</p></body></html>");
          return;
        }
        if (req.method === "GET" && req.url === "/v1/models") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ data: [{ id: "groq/llama-3.3-70b" }] }));
          return;
        }
        if (req.method === "POST" && req.url === "/v1/chat/completions") {
          let body = "";
          req.on("data", (c) => { body += c; });
          req.on("end", () => {
            llmHits++;
            const parsed = JSON.parse(body);
            lastLlmUserMsg = parsed.messages?.[1]?.content || "";
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({
              model: parsed.model,
              choices: [{ message: { content: JSON.stringify({ item: "Item A", price: 49 }) } }]
            }));
          });
          return;
        }
        res.writeHead(404);
        res.end("Not found");
      });

      await new Promise((resolve) => mockServer.listen(0, "127.0.0.1", resolve));
      const port = mockServer.address().port;
      process.env.FCC_BASE_URL = `http://127.0.0.1:${port}/v1`;
      process.env.FCC_ENABLED = "1";
      process.env.FCC_MODEL = "auto";
      process.env.FREE_WORKER_CACHE_DIR = fwCacheDir;
      process.env.FREE_WORKER_CACHE_ENABLED = "1";
      process.env.FREE_WORKER_ALLOW_LOCAL_SCRAPE = "1";

      const scrape1 = await fw.toolOffloadScrapeExtract({
        url: `http://127.0.0.1:${port}/page`,
        extraction_goal: "Extract product name and price",
        output_format: "json",
        provider: "fcc"
      });
      const scrape2 = await fw.toolOffloadScrapeExtract({
        url: `http://127.0.0.1:${port}/page`,
        extraction_goal: "Extract product name and price",
        output_format: "json",
        provider: "fcc"
      });
      assertTest(
        "E4.4 [Free-Worker MCP]. offload_scrape_extract limpia HTML, enruta al gateway FCC mock y usa caché en la 2da llamada",
        scrape1.provider_used === "fcc" &&
          scrape1.cached === false &&
          scrape2.cached === true &&
          llmHits === 1 &&
          !lastLlmUserMsg.includes("evil()"),
        JSON.stringify({ scrape1, scrape2, llmHits }),
        "RUNTIME-UNIT"
      );

      let blockedFileProto = false;
      try {
        await fw.toolOffloadScrapeExtract({ url: "file:///etc/passwd", extraction_goal: "x" });
      } catch (_) {
        blockedFileProto = true;
      }
      const logFile = path.join(fwSampleDir, "build.log");
      fs.writeFileSync(logFile, "INFO starting\nERROR TS2304: Cannot find name Foo\n", "utf8");
      const sumRes = await fw.toolOffloadSummarizeText({ file_path: logFile, focus: "Find errors", provider: "fcc" });
      assertTest(
        "E4.5 [Free-Worker MCP]. Bloquea protocolo file:// y resume archivo local vía offload_summarize_text",
        blockedFileProto && sumRes.provider_used === "fcc" && llmHits === 2,
        JSON.stringify({ blockedFileProto, sumRes, llmHits }),
        "RUNTIME-UNIT"
      );

      // E4.6 Anti-SSRF (default mode without FREE_WORKER_ALLOW_LOCAL_SCRAPE)
      delete process.env.FREE_WORKER_ALLOW_LOCAL_SCRAPE;
      const ssrfUrls = [
        "http://127.0.0.1:8082/admin",
        "http://169.254.169.254/latest/meta-data",
        "http://localhost:3000/secret",
        "http://192.168.1.10/api"
      ];
      let allSsrfBlocked = true;
      for (const u of ssrfUrls) {
        let blocked = false;
        try {
          await fw.validateHttpUrl(u);
        } catch (err) {
          if (String(err.message).includes("SSRF_BLOCKED")) blocked = true;
        }
        if (!blocked) allSsrfBlocked = false;
      }
      assertTest(
        "E4.6 [Free-Worker Anti-SSRF]. Bloquea 127.0.0.1, 169.254.169.254, localhost y 192.168.x.x por defecto",
        allSsrfBlocked,
        "Expected SSRF_BLOCKED on all private/local URLs",
        "RUNTIME-UNIT"
      );

      // E4.7 Sensitive file blocking, secret redaction & restricted draft prompts
      let blockedEnv = false;
      let blockedAuth = false;
      let blockedRlsPrompt = false;
      try {
        await fw.toolOffloadSummarizeText({ file_path: path.join(fwSampleDir, ".env.local") });
      } catch (err) {
        if (String(err.message).includes("POLICY_BLOCKED")) blockedEnv = true;
      }
      try {
        await fw.toolOffloadSummarizeText({ file_path: path.join(fwSampleDir, "src", "auth", "login.ts") });
      } catch (err) {
        if (String(err.message).includes("POLICY_BLOCKED")) blockedAuth = true;
      }
      try {
        await fw.toolOffloadDraftTask({
          task_type: "sql_seed",
          prompt: "Create Row Level Security policies for users table"
        });
      } catch (err) {
        if (String(err.message).includes("POLICY_BLOCKED")) blockedRlsPrompt = true;
      }
      const fakeGh = ["ghp", "1234567890abcdef1234567890"].join("_");
      const fakeSk = ["sk", "proj", "abcdef1234567890abcdef1234"].join("-");
      const redacted = fw.redactSecrets(`token=${fakeGh} key=${fakeSk}`);
      assertTest(
        "E4.7 [Free-Worker Policy]. Bloquea .env/auth, prompts RLS y sanitiza secretos antes de enviar",
        blockedEnv &&
          blockedAuth &&
          blockedRlsPrompt &&
          redacted.includes("[REDACTED_GITHUB_TOKEN]") &&
          redacted.includes("[REDACTED_API_KEY]") &&
          !redacted.includes(fakeGh),
        JSON.stringify({ blockedEnv, blockedAuth, blockedRlsPrompt, redacted }),
        "RUNTIME-UNIT"
      );

      // E4.8 Role isolation & ensureFccStarted reachability
      process.env.FREE_WORKER_ROLE = "QA Test Writer";
      let blockedQaRole = false;
      try {
        await fw.toolOffloadDraftTask({ task_type: "docs", prompt: "Write README" });
      } catch (err) {
        if (String(err.message).includes("ROLE_BLOCKED")) blockedQaRole = true;
      }
      delete process.env.FREE_WORKER_ROLE;
      const fccProbe = await fw.ensureFccStarted({
        id: "fcc",
        type: "openai",
        baseUrl: `http://127.0.0.1:${port}/v1`,
        apiKey: "",
        model: "auto"
      });
      assertTest(
        "E4.8 [Free-Worker Role & Auto-Start]. Bloquea rol QA Test Writer y ensureFccStarted valida gateway FCC",
        blockedQaRole && fccProbe.reachable === true,
        JSON.stringify({ blockedQaRole, fccProbe }),
        "RUNTIME-UNIT"
      );
    } finally {
      if (mockServer) {
        if (typeof mockServer.closeAllConnections === "function") mockServer.closeAllConnections();
        await new Promise((resolve) => mockServer.close(resolve));
      }
      fs.rmSync(fwCacheDir, { recursive: true, force: true });
      fs.rmSync(fwSampleDir, { recursive: true, force: true });
    }
  }

  // E5: Commit Message Helper (Deterministic-First Hybrid)
  {
    const helperPath = path.join(__dirname, "commit-msg-helper.cjs");
    const helper = require(helperPath);
    const cmRepo = initTempGitRepo("agy-v5-commit-helper-");
    try {
      fs.mkdirSync(path.join(cmRepo, "src", "auth"), { recursive: true });
      fs.writeFileSync(path.join(cmRepo, "src", "auth", "session.ts"), "export const ok = true;\n", "utf8");
      const suggestion = helper.suggestCommitContext(cmRepo);
      const validOk = helper.validateCommitMessage("[Feat](auth): Add session token helper");
      const invalidDot = helper.validateCommitMessage("[Feat](auth): Add session token helper.");
      const invalidFmt = helper.validateCommitMessage("add session helper");
      assertTest(
        "E5 [Commit Helper]. commit-msg-helper.cjs extrae contexto Git y valida formato estricto",
        suggestion.fileCount >= 1 &&
          suggestion.suggestedComponent === "auth" &&
          validOk.valid === true &&
          invalidDot.valid === false &&
          invalidFmt.valid === false,
        JSON.stringify({ suggestion, validOk, invalidDot, invalidFmt }),
        "RUNTIME-UNIT"
      );
    } finally {
      fs.rmSync(cmRepo, { recursive: true, force: true });
    }
  }

  try {
    fs.rmSync(TEST_BRAIN_DIR, { recursive: true, force: true });
  } catch (_) {}

  console.log("\n====================================================================");
  console.log(`RESULTADO FINAL v5.2.0: ${passed} PASARON | ${failed} FALLARON`);
  console.log(`Niveles de Evidencia Ejecutados -> [RUNTIME-UNIT]=${tierCounts["RUNTIME-UNIT"]} | [STATIC]=${tierCounts["STATIC"]} | [LIVE-E2E]=${tierCounts["LIVE-E2E"]}`);
  console.log("====================================================================");
  process.exitCode = failed > 0 ? 1 : 0;
})();
