#!/usr/bin/env node
/**
 * stop-gate-guard.cjs - Automatic Stop Lifecycle Hook for Antigravity 2.0 (v5.2.0 - Lean Deterministic Core)
 *
 * Guarantees (v5.0.1):
 *  1. Strictly Fail-Closed & Hook-Protocol Compliant (ALWAYS exit 0 with valid JSON):
 *     - Antigravity hooks treat non-zero exit codes as fail-open; therefore invalid/corrupt payloads,
 *       missing/non-directory workspacePaths, or internal errors ALWAYS exit 0 with valid JSON:
 *       attempts 1..maxStopRetries emit `decision: "continue", status: "BLOCKED", failClosed: true`,
 *       attempts > maxStopRetries emit `decision: "stop", status: "BLOCKED", failClosed: true`.
 *  2. Finite Retry Termination (Zero Infinite Loop):
 *     - Attempts 1..maxStopRetries (default 2): emits `decision: "continue", status: "RETRY_REQUIRED"`.
 *     - Attempt > maxStopRetries: writes `docs/GATE_BLOCKED.lock` AND emits `decision: "stop", status: "BLOCKED"`
 *       so the agent stops cleanly, reports the blocker to the user, and never loops forever.
 *  3. Background Task Guard (`!fullyIdle`):
 *     - Never lets the agent finish prematurely while subagents/tasks are active:
 *       attempts 1..maxStopRetries emit `decision: "continue", status: "WAITING_BACKGROUND"`;
 *       attempts > maxStopRetries emit `decision: "stop", status: "BLOCKED"`.
 *  4. Concurrent Multi-Workspace Verification with Global Time Budget:
 *     - Audits workspaces concurrently via `execFile` (bounded by `maxParallelConcurrency`, default 4)
 *       and enforces a shared `stopHookBudgetMs` (default 105s < 120s hook timeout).
 *  5. 3-State Git Detection (`GIT_REPO`, `NON_GIT_DIR`, `DETECTION_ERROR`).
 */

const { execFile, execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

function loadFactoryConfig() {
  const candidates = [
    path.join(__dirname, "..", "version.json"),
    path.join(__dirname, "version.json")
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) {
      try {
        return JSON.parse(fs.readFileSync(c, "utf8"));
      } catch (_) {}
    }
  }
  return { version: "5.2.0", maxParallelConcurrency: 4, stopHookBudgetMs: 105000, maxStopRetries: 2 };
}

const FACTORY_CFG = loadFactoryConfig();
const MAX_CONCURRENCY = Number(process.env.AGY_STOP_CONCURRENCY || FACTORY_CFG.maxParallelConcurrency || 4);
const GLOBAL_BUDGET_MS = Number(process.env.AGY_STOP_BUDGET_MS || FACTORY_CFG.stopHookBudgetMs || 105000);
const MAX_RETRIES = Number(FACTORY_CFG.maxStopRetries || 2);

let inputData = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  inputData += chunk;
});

function emitDecision(decision, status, extra = {}) {
  const payload = { decision, status, ...extra };
  process.stdout.write(JSON.stringify(payload));
  process.exit(0);
}

function failBlocked(reason, executionNum = 1) {
  const attempt = Number(executionNum || 1);
  if (attempt <= MAX_RETRIES) {
    return emitDecision("continue", "BLOCKED", {
      failClosed: true,
      executionNum: attempt,
      reason
    });
  }
  return emitDecision("stop", "BLOCKED", {
    failClosed: true,
    executionNum: attempt,
    reason: `[Stop Gatekeeper - Fail-Closed / Límite de Reintentos] ${reason}`
  });
}

function detectGitState(wsDir) {
  try {
    const out = execFileSync("git", ["rev-parse", "--is-inside-work-tree"], {
      cwd: wsDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 5000,
      shell: false
    });
    if (out.trim() === "true") {
      return { state: "GIT_REPO" };
    }
    return {
      state: "DETECTION_ERROR",
      error: `git rev-parse devolvió salida inesperada: "${out.trim()}"`
    };
  } catch (err) {
    const stderr = String(err.stderr || err.message || "");
    if (err.status === 128 && /not a git repository/i.test(stderr)) {
      return { state: "NON_GIT_DIR" };
    }
    return {
      state: "DETECTION_ERROR",
      error: `Fallo al determinar estado Git en "${wsDir}": ${stderr.trim() || err.message}`
    };
  }
}

function hasPendingStrictLock(ws) {
  const docsLock = path.join(ws, "docs", "GATE_STRICT_PENDING.lock");
  if (fs.existsSync(docsLock)) return true;
  try {
    const hash = require("crypto").createHash("sha256").update(path.resolve(ws)).digest("hex").slice(0, 16);
    const tmpLock = path.join(os.tmpdir(), `agy-strict-${hash}.lock`);
    return fs.existsSync(tmpLock);
  } catch (_) {
    return false;
  }
}

function hasRecentFileModifications(dir, maxAgeMs = 60000, maxScan = 150) {
  const now = Date.now();
  const skip = new Set([".git", "node_modules", ".venv", "venv", "dist", "target", ".next", "_archive"]);
  let scanned = 0;
  function walk(curr, depth) {
    if (depth > 3 || scanned >= maxScan) return false;
    let entries;
    try {
      entries = fs.readdirSync(curr, { withFileTypes: true });
    } catch (_) {
      return false;
    }
    for (const ent of entries) {
      if (scanned >= maxScan) return false;
      if (skip.has(ent.name)) continue;
      const full = path.join(curr, ent.name);
      if (ent.isDirectory()) {
        if (walk(full, depth + 1)) return true;
      } else if (ent.isFile()) {
        scanned++;
        try {
          const st = fs.statSync(full);
          if (now - st.mtimeMs <= maxAgeMs) return true;
        } catch (_) {}
      }
    }
    return false;
  }
  return walk(dir, 0);
}

function isReadOnlyCleanTurn(ws, gitState) {
  if (process.env.AGY_FORCE_STOP_GATE === "1") return false;
  if (hasPendingStrictLock(ws)) return false;
  if (fs.existsSync(path.join(ws, "docs", "GATE_BLOCKED.lock"))) return false;

  if (gitState === "NON_GIT_DIR") {
    const cfgPath = path.join(ws, ".verify-gate.json");
    if (fs.existsSync(cfgPath)) {
      try {
        const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8").replace(/^\uFEFF/, ""));
        if (cfg && cfg.requireGit === true) return false;
      } catch (_) {
        return false;
      }
    }
    // If files were written/modified in the last 60s in a non-Git dir, still run secret/safety verification;
    // otherwise fast-skip read-only Q&A/audit turns in <20ms.
    if (hasRecentFileModifications(ws, 60000)) return false;
    return true;
  }

  if (gitState === "GIT_REPO") {
    try {
      const st = execFileSync("git", ["-c", "core.quotepath=false", "status", "--porcelain", "-uall"], {
        cwd: ws,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 4000,
        shell: false
      });
      if (st.trim().length > 0) return false;

      // Also check if current feature branch has unmerged commits ahead of dev
      const branch = execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
        cwd: ws,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 3000,
        shell: false
      }).trim();
      if (branch && !/^(dev|main|master|HEAD)$/i.test(branch)) {
        for (const devRef of ["origin/dev", "dev"]) {
          try {
            const ahead = execFileSync("git", ["rev-list", "--count", `${devRef}..HEAD`], {
              cwd: ws,
              encoding: "utf8",
              stdio: ["ignore", "pipe", "pipe"],
              timeout: 3000,
              shell: false
            }).trim();
            if (parseInt(ahead, 10) > 0) return false;
            break;
          } catch (_) {}
        }
      }
      return true;
    } catch (_) {
      return false;
    }
  }
  return false;
}

function runGateAsync(gateScript, ws, lastUserInput, timeoutMs, forceStrict = false) {
  return new Promise((resolve) => {
    const gateArgs = [gateScript, "--dir", ws, "--stop"];
    if (forceStrict) {
      gateArgs.push("--level", "strict");
    }
    const childEnv = { ...process.env };
    if (lastUserInput) {
      childEnv.ANTIGRAVITY_LAST_USER_INPUT = String(lastUserInput);
    }

    execFile(
      process.execPath,
      gateArgs,
      {
        cwd: ws,
        env: childEnv,
        encoding: "utf8",
        timeout: timeoutMs,
        maxBuffer: 10 * 1024 * 1024,
        windowsHide: true
      },
      (err, stdout, stderr) => {
        if (!err) {
          resolve({ ok: true, stdout: stdout || "", stderr: stderr || "" });
        } else {
          const rawOut = ((stdout || "") + "\n" + (stderr || "")).trim();
          const failLines = rawOut
            .split(/\r?\n/)
            .filter(
              (l) =>
                l.includes("[FAIL]") ||
                l.includes("[AUTO-MERGE-REQUIRED]") ||
                l.includes("[MERGE-CONFLICT-RESOLVE-REQUIRED]") ||
                l.includes("[PREFOK_PENDING]") ||
                l.includes("[Anti-Drift Componentes]") ||
                l.includes("[OSS-TRIAGE-REQUIRED]") ||
                l.includes("[OSS-LICENSE-BLOCKED]") ||
                l.includes("[DEMO_LEAK_BLOCKED]") ||
                l.includes("[ANTI-TAUTOLOGY]") ||
                l.includes("[Hard Constraint") ||
                l.includes("Acción obligatoria") ||
                l.includes("Archivos modificados") ||
                l.includes("VERDICT: GATE FAILED")
            )
            .join("\n");
          const timedOut = err.killed || err.signal === "SIGTERM" || /ETIMEDOUT/i.test(String(err.code || err.message));
          const details = timedOut
            ? `[Timeout Presupuesto Stop Hook (${timeoutMs}ms)] La verificación excedió el tiempo disponible.\n${failLines}`
            : failLines || rawOut.slice(-600) || err.message;
          resolve({ ok: false, details });
        }
      }
    );
  });
}

async function runWithConcurrency(items, concurrency, workerFn) {
  const results = new Array(items.length);
  let nextIndex = 0;
  const limit = Math.max(1, Math.min(concurrency, items.length));

  async function worker() {
    while (nextIndex < items.length) {
      const idx = nextIndex++;
      results[idx] = await workerFn(items[idx], idx);
    }
  }

  const workers = [];
  for (let i = 0; i < limit; i++) {
    workers.push(worker());
  }
  await Promise.all(workers);
  return results;
}

process.stdin.on("end", async () => {
  const startTime = Date.now();
  try {
    if (!inputData || !inputData.trim()) {
      return failBlocked("[Stop Gatekeeper - Fail-Closed] No se recibió payload JSON en stdin.");
    }

    let payload;
    try {
      payload = JSON.parse(inputData.replace(/^\uFEFF/, ""));
    } catch (parseErr) {
      return failBlocked(`[Stop Gatekeeper - Fail-Closed] Payload JSON malformado en stdin: ${parseErr.message}`);
    }

    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return failBlocked("[Stop Gatekeeper - Fail-Closed] Estructura de payload inválida.");
    }

    const terminationReason = payload.terminationReason || "NO_TOOL_CALL";
    const executionNum = Number(payload.executionNum || 1);
    const fullyIdle = payload.fullyIdle !== false;

    if (terminationReason === "USER_CANCELED") {
      return emitDecision("stop", "CANCELED", {
        reason: "Turno cancelado explícitamente por el usuario (sin validación de cierre)."
      });
    }

    if (!fullyIdle) {
      if (executionNum <= MAX_RETRIES) {
        return emitDecision("continue", "WAITING_BACKGROUND", {
          executionNum,
          reason: "[Stop Gatekeeper] Subagentes o tareas en segundo plano aún activas; aguardá su finalización antes de cerrar el turno."
        });
      }
      return emitDecision("stop", "BLOCKED", {
        executionNum,
        reason: `[Stop Gatekeeper - Límite de espera alcanzado (${executionNum})] Tareas en segundo plano excedieron el límite de espera; se detiene el turno de forma controlada para informar al usuario.`
      });
    }

    const primaryGate = path.join(__dirname, "verify-gate.cjs");
    const v4CandidateGate = path.join(__dirname, "gate-verify-v4.cjs");
    const gateScript = fs.existsSync(primaryGate)
      ? primaryGate
      : fs.existsSync(v4CandidateGate)
      ? v4CandidateGate
      : null;

    if (!gateScript) {
      return failBlocked(
        `[Stop Gatekeeper - Fail-Closed] No se encontró verify-gate.cjs en "${__dirname}". Prohibido aprobar el cierre sin el motor de verificación.`,
        executionNum
      );
    }

    const rawWorkspaces =
      Array.isArray(payload.workspacePaths) && payload.workspacePaths.length > 0
        ? payload.workspacePaths
        : [process.cwd()];

    const validWorkspaces = [];
    for (const ws of rawWorkspaces) {
      if (typeof ws !== "string" || !ws.trim()) {
        return failBlocked("[Stop Gatekeeper - Fail-Closed] Se recibió una ruta de workspace vacía o inválida.", executionNum);
      }
      const resolvedWs = path.resolve(ws.trim());
      if (!fs.existsSync(resolvedWs)) {
        return failBlocked(`[Stop Gatekeeper - Fail-Closed] El workspace "${resolvedWs}" no existe en disco.`, executionNum);
      }
      let stat;
      try {
        stat = fs.statSync(resolvedWs);
      } catch (statErr) {
        return failBlocked(`[Stop Gatekeeper - Fail-Closed] No se pudo inspeccionar el workspace "${resolvedWs}": ${statErr.message}`, executionNum);
      }
      if (!stat.isDirectory()) {
        return failBlocked(`[Stop Gatekeeper - Fail-Closed] La ruta de workspace "${resolvedWs}" no es un directorio válido.`, executionNum);
      }
      validWorkspaces.push(resolvedWs);
    }

    if (validWorkspaces.length === 0) {
      return failBlocked("[Stop Gatekeeper - Fail-Closed] No hay ningún workspace válido para auditar.", executionNum);
    }

    const workspaceFailures = [];
    const verifiedWorkspaces = [];

    await runWithConcurrency(validWorkspaces, MAX_CONCURRENCY, async (ws) => {
      const elapsed = Date.now() - startTime;
      const remainingMs = GLOBAL_BUDGET_MS - elapsed;
      if (remainingMs < 5000) {
        workspaceFailures.push({
          workspace: ws,
          details: `[Stop Gatekeeper - Presupuesto Agotado] Tiempo global (${GLOBAL_BUDGET_MS}ms) agotado antes de completar la verificación.`
        });
        return;
      }

      const gitProbe = detectGitState(ws);
      if (gitProbe.state === "DETECTION_ERROR") {
        workspaceFailures.push({
          workspace: ws,
          details: `[Error de Detección Git - Fail-Closed] ${gitProbe.error}`
        });
        return;
      }

      if (isReadOnlyCleanTurn(ws, gitProbe.state)) {
        verifiedWorkspaces.push({ workspace: ws, gitState: gitProbe.state, fastSkip: true });
        return;
      }

      const forceStrict = hasPendingStrictLock(ws);
      const res = await runGateAsync(gateScript, ws, payload.lastUserInput, remainingMs, forceStrict);
      if (res.ok) {
        verifiedWorkspaces.push({ workspace: ws, gitState: gitProbe.state });
        const lockFile = path.join(ws, "docs", "GATE_BLOCKED.lock");
        if (fs.existsSync(lockFile)) {
          try {
            fs.unlinkSync(lockFile);
          } catch (_) {}
        }
      } else {
        workspaceFailures.push({
          workspace: ws,
          details: res.details
        });
      }
    });

    if (workspaceFailures.length > 0) {
      const combinedDetails = workspaceFailures
        .map((f) => `Workspace [${f.workspace}]:\n${f.details}`)
        .join("\n\n");

      if (executionNum <= MAX_RETRIES && terminationReason === "NO_TOOL_CALL") {
        return emitDecision("continue", "RETRY_REQUIRED", {
          reason: `[Stop Gatekeeper - Reintento Automático (${executionNum}/${MAX_RETRIES})] AUTO-FIX OBLIGATORIO (prohibido detenerse o pedir confirmación al usuario):\n${combinedDetails}\nCorregí TODOS los fallos, actualizá docs/STATE.md y re-ejecutá verify-gate.cjs hasta lograr GATE PASSED.`
        });
      }

      // Agotados los reintentos: escribir GATE_BLOCKED.lock y DETENER de forma controlada (cero loop infinito)
      const blockedList = [];
      for (const f of workspaceFailures) {
        blockedList.push(f.workspace);
        const docsDir = path.join(f.workspace, "docs");
        if (fs.existsSync(docsDir)) {
          try {
            fs.writeFileSync(
              path.join(docsDir, "GATE_BLOCKED.lock"),
              `[${new Date().toISOString()}] STOP GATE BLOCKED AFTER ${executionNum} ATTEMPTS\n${f.details}\n`,
              "utf8"
            );
          } catch (_) {}
        }
      }

      return emitDecision("stop", "BLOCKED", {
        blockedWorkspaces: blockedList,
        reason: `[Stop Gatekeeper - LÍMITE DE REINTENTOS ALCANZADO (${executionNum})] Se detiene la ejecución automática de forma controlada para evitar un bucle infinito. Se generó docs/GATE_BLOCKED.lock (commits/PRs bloqueados hasta resolver):\n${combinedDetails}`
      });
    }

    if (verifiedWorkspaces.length !== validWorkspaces.length) {
      return failBlocked(
        `[Stop Gatekeeper - Invariante Violada] Solo se verificaron ${verifiedWorkspaces.length} de ${validWorkspaces.length} workspaces.`,
        executionNum
      );
    }

    return emitDecision("stop", "VALIDATED", {
      version: FACTORY_CFG.version,
      elapsedMs: Date.now() - startTime,
      verifiedWorkspaces: verifiedWorkspaces.map((v) => v.workspace)
    });
  } catch (unexpectedErr) {
    let parsedExecNum = 1;
    try {
      const p = JSON.parse(inputData.replace(/^\uFEFF/, ""));
      if (p && p.executionNum) parsedExecNum = Number(p.executionNum) || 1;
    } catch (_) {}
    return failBlocked(
      `[Stop Gatekeeper - Error Interno Fail-Closed] Excepción inesperada en el guardián de cierre: ${unexpectedErr.message}`,
      parsedExecNum
    );
  }
});
