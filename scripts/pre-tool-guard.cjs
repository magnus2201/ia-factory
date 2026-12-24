#!/usr/bin/env node
/**
 * pre-tool-guard.cjs - Pre-Tool Safety, Self-Protection, QA Sandbox & Strict Scope Guard (v5.0.2 - Zero-Trust DAG & Hard QA Sandbox)
 *
 * Security & Reliability Guarantees (v5.0.2 Certified):
 *  1. Strictly Fail-Closed:
 *     - Missing stdin, malformed JSON, or invalid toolCall structure immediately returns `deny`.
 *  2. Path-Qualified Canonical Self-Protection + Dynamic Git Hooks Resolution:
 *     - Protects canonical `~/.gemini/config/*` (`hooks.json`, `scripts/*`, `bin/*`), `~/.gemini/GEMINI.md`,
 *       workspace governance files (`GATE_AUDIT.log`, `GATE_BLOCKED.lock`, `ACTIVE_SCOPE.json`, `.scope.json`,
 *       `.verify-gate.json`), and dynamically resolved Git hook directories (`git rev-parse --git-path hooks`
 *       and `git rev-parse --git-dir`, covering worktrees and custom hook paths) without falsely blocking
 *       unrelated project files like `src/hooks.json`.
 *  3. Strict Terminal Command Allowlist under `ACTIVE_SCOPE.json`:
 *     - Eliminates shell-parsing evasion: when `ACTIVE_SCOPE.json` or `.scope.json` is active, `run_command`
 *       enforces BOTH explicit path-target validation AND a Default-Deny Strict Command Allowlist (permitting
 *       only closed read-only/build/test/git/gate commands and blocking all shell redirections `>`, inline
 *       interpreters `node -e` / `python -c`, arbitrary scripts, aliases, and file-mutation cmdlets).
 *     - All file writes under an active scope are forced through `write_file` / `edit_file`.
 *  4. Deep Command Unwrapping & Structured Git Argument Parsing:
 *     - Deobfuscates PowerShell backticks, decodes `-EncodedCommand` Base64, blocks `Invoke-Expression` /
 *       `Start-Process`, parses Git global flags (`git -C ... -c core.hooksPath=...`), and runs full
 *       `verify-gate.cjs` (without `--quick`) before every `git commit` and `gh pr create`.
 */

const { execFileSync } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

let inputData = "";
process.stdin.setEncoding("utf8");

process.stdin.on("data", (chunk) => {
  inputData += chunk;
});

function respond(decision, reason) {
  const out = { decision };
  if (reason) out.reason = reason;
  process.stdout.write(JSON.stringify(out));
  process.exit(0);
}

function extractTargetFilePaths(args) {
  if (!args || typeof args !== "object") return [];
  const paths = [];
  const singleKeys = ["Path", "path", "AbsolutePath", "absolute_path", "file_path", "filePath", "TargetFile", "target_file", "SearchPath", "SearchDirectory", "DirectoryPath"];
  for (const k of singleKeys) {
    if (typeof args[k] === "string" && args[k].trim()) paths.push(args[k]);
  }
  if (Array.isArray(args.edits)) {
    for (const e of args.edits) {
      if (e && typeof e.path === "string" && e.path.trim()) paths.push(e.path);
    }
  }
  return Array.from(new Set(paths));
}

function extractTargetFilePath(args) {
  const all = extractTargetFilePaths(args);
  return all.length > 0 ? all[0] : "";
}

const READ_TOOL_NAMES = new Set([
  "read_file",
  "view_file",
  "grep_search",
  "find_by_name",
  "list_dir"
]);

const WRITE_TOOL_NAMES = new Set([
  "write_file",
  "edit_file",
  "write_to_file",
  "replace_file_content",
  "multi_replace_file_content"
]);

function canonicalizePath(targetPath, baseDir) {
  const root = baseDir || process.cwd();
  const abs = path.isAbsolute(targetPath) ? path.resolve(targetPath) : path.resolve(root, targetPath);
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

/**
 * Resolves the canonical Git hooks directory and git-dir for a given workspace,
 * covering standard repos, Git worktrees, and custom core.hooksPath settings.
 */
function resolveWorkspaceGitHookDirs(wsDir) {
  const hookDirs = [];
  if (!wsDir || !fs.existsSync(wsDir)) return hookDirs;
  try {
    const hooksOut = execFileSync("git", ["rev-parse", "--git-path", "hooks"], {
      cwd: wsDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 2000,
      shell: false
    }).trim();
    if (hooksOut) {
      hookDirs.push(canonicalizePath(hooksOut, wsDir));
    }
  } catch (_) {}

  try {
    const gitDirOut = execFileSync("git", ["rev-parse", "--git-dir"], {
      cwd: wsDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 2000,
      shell: false
    }).trim();
    if (gitDirOut) {
      const canonGitDir = canonicalizePath(gitDirOut, wsDir);
      hookDirs.push(`${canonGitDir}/hooks`);
    }
  } catch (_) {}

  return hookDirs;
}

/**
 * Path-Qualified Canonical Self-Protection:
 * Protects global Antigravity config, Git hooks (including worktrees & custom hooksPath),
 * governance lock/audit files, and IA Factory security scripts without blocking unrelated
 * user files (such as `src/hooks.json` in a web app).
 */
function isProtectedSecurityFile(targetPath, workspacePaths) {
  if (!targetPath || typeof targetPath !== "string") return false;
  const roots =
    Array.isArray(workspacePaths) && workspacePaths.length > 0 ? workspacePaths : [process.cwd()];
  const primaryRoot = roots[0] || process.cwd();
  const canon = canonicalizePath(targetPath, primaryRoot);
  const base = path.basename(canon).toLowerCase();

  // 1. Protect global ~/.gemini/config/ and ~/.gemini/GEMINI.md
  const geminiHome = canonicalizePath(path.join(os.homedir(), ".gemini"), primaryRoot);
  const geminiConfig = `${geminiHome}/config`;
  if (
    canon === `${geminiHome}/gemini.md` ||
    canon === geminiConfig ||
    canon.startsWith(`${geminiConfig}/`)
  ) {
    return true;
  }

  // 2. Protect the directory where this guard script itself resides
  const selfScriptDir = canonicalizePath(__dirname, primaryRoot);
  if (canon === selfScriptDir || canon.startsWith(`${selfScriptDir}/`)) {
    return true;
  }

  // 3. Protect standard .git/hooks, worktree hooks, and dynamically resolved git hooks paths
  if (/\/\.git\/(?:hooks|worktrees\/[^/]+\/hooks)(?:\/|$)/i.test(canon)) {
    return true;
  }
  // Avoid spawning 2 git.exe processes on normal source edits; only resolve dynamic hook dirs when path mentions hook/.git/githooks
  if (/(?:hooks|githooks|\.git)/i.test(canon)) {
    for (const ws of roots) {
      const dynamicHookDirs = resolveWorkspaceGitHookDirs(ws);
      for (const hd of dynamicHookDirs) {
        if (canon === hd || canon.startsWith(`${hd}/`)) {
          return true;
        }
      }
    }
  }

  // 4. Protect IA Factory core script basenames and audit/lock/sandbox-policy artifacts
  const coreFactoryScripts = new Set([
    "pre-tool-guard.cjs",
    "stop-gate-guard.cjs",
    "verify-gate.cjs",
    "verify-gate.ps1",
    "checkpoint-manager.cjs",
    "checkpoint-manager.ps1",
    "gate_audit.log",
    "gate_blocked.lock",
    "active_scope.json",
    ".scope.json",
    ".verify-gate.json",
    "qa_sandbox_policy.json"
  ]);
  if (coreFactoryScripts.has(base)) {
    return true;
  }

  const qaPolicyDir = canonicalizePath(
    process.env.AGY_QA_POLICY_DIR || path.join(os.tmpdir(), "agy-qa-sandbox-policies"),
    primaryRoot
  );
  if (canon === qaPolicyDir || canon.startsWith(`${qaPolicyDir}/`)) {
    return true;
  }

  // 5. For hooks.json specifically, protect if inside .gemini, config, or workspace root (not inside src/)
  if (base === "hooks.json") {
    const isInsideAppSrc = /\/(?:src|app|components|pages|public|assets)\/hooks\.json$/i.test(canon);
    if (!isInsideAppSrc) return true;
  }

  return false;
}

function decodePowerShellBase64(cmd) {
  const match = cmd.match(/\s-(?:EncodedCommand|ec|e)\s+["']?([A-Za-z0-9+/=]{8,})["']?/i);
  if (!match) return "";
  try {
    return Buffer.from(match[1], "base64").toString("utf16le");
  } catch (_) {
    return "";
  }
}

function deobfuscateBackticks(cmd) {
  return cmd.replace(/`([A-Za-z0-9\-_/.\\])/g, "$1");
}

function splitOutsideQuotes(str) {
  const segments = [];
  let current = "";
  let inSingle = false;
  let inDouble = false;

  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    const next = str[i + 1] || "";

    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      current += ch;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      current += ch;
      continue;
    }

    if (!inSingle && !inDouble) {
      if ((ch === "&" && next === "&") || (ch === "|" && next === "|")) {
        if (current.trim()) segments.push(current.trim());
        current = "";
        i++;
        continue;
      }
      if (ch === ";" || ch === "|" || ch === "\r" || ch === "\n") {
        if (current.trim()) segments.push(current.trim());
        current = "";
        continue;
      }
    }
    current += ch;
  }
  if (current.trim()) segments.push(current.trim());
  return segments;
}

function extractSubCommands(rawCommand) {
  const results = new Set();
  const cleanRaw = deobfuscateBackticks(rawCommand.trim());
  const queue = [cleanRaw];

  const decoded = decodePowerShellBase64(cleanRaw);
  if (decoded) queue.push(deobfuscateBackticks(decoded.trim()));

  let iterations = 0;
  while (queue.length > 0 && iterations < 60) {
    iterations++;
    const current = queue.shift();
    if (!current) continue;
    results.add(current);

    const segments = splitOutsideQuotes(current);
    for (const seg of segments) {
      if (!results.has(seg)) results.add(seg);

      const subshellMatches = seg.matchAll(/\$\(([^)]+)\)/g);
      for (const m of subshellMatches) {
        if (m[1] && !results.has(m[1].trim())) {
          queue.push(m[1].trim());
        }
      }

      const wrapperMatch = seg.match(
        /^(?:powershell(?:\.exe)?|pwsh(?:\.exe)?|cmd(?:\.exe)?|bash|sh|wsl(?:\.exe)?)\b.*?(\s-(?:Command|c)|\/c)\s+(.+)$/i
      );
      if (wrapperMatch && wrapperMatch[2]) {
        let inner = wrapperMatch[2].trim();
        if ((inner.startsWith('"') && inner.endsWith('"')) || (inner.startsWith("'") && inner.endsWith("'"))) {
          inner = inner.slice(1, -1).trim();
        }
        if (inner && !results.has(inner)) {
          queue.push(inner);
        }
      }
    }
  }

  return Array.from(results);
}

function analyzeGitSegment(seg) {
  const deobf = deobfuscateBackticks(seg.trim());
  const rawTokens = (deobf.match(/(?:"[^"]*"|'[^']*'|[^\s"']+)+/g) || []).map((t) =>
    t.replace(/^["']|["']$/g, "")
  );
  // Unwrap PowerShell call operator `&` or dot-sourcing `.`
  const tokens = rawTokens.length > 1 && (rawTokens[0] === "&" || rawTokens[0] === ".") ? rawTokens.slice(1) : rawTokens;
  if (tokens.length === 0) return null;

  const firstBin = path.basename(tokens[0]).toLowerCase();
  if (firstBin !== "git" && firstBin !== "git.exe") return null;

  if (/core\.hooksPath/i.test(deobf)) {
    // Allow read-only inspection (`git config --global core.hooksPath` or `--get core.hooksPath` with no value)
    const afterKey = tokens.slice(tokens.findIndex((t) => /core\.hooksPath/i.test(t)) + 1);
    const isReadOnlyInspect =
      tokens.some((t) => /^config$/i.test(t)) &&
      !tokens.some((t) => /^--(?:unset|unset-all|replace-all|add|remove-section)$/i.test(t)) &&
      afterKey.length === 0 &&
      !/core\.hooksPath\s*=/i.test(deobf);
    if (!isReadOnlyInspect) {
      return {
        decision: "deny",
        reason: `[Seguridad Antigravity - git-seguro] Modificación o bypass de core.hooksPath prohibido: "${seg}".`
      };
    }
  }

  if (tokens.some((t) => /^--no-verify$/i.test(t))) {
    return {
      decision: "deny",
      reason: `[Seguridad Antigravity - git-seguro] Uso de --no-verify prohibido: "${seg}".`
    };
  }

  const globalFlagsWithArg = new Set([
    "-C",
    "-c",
    "--git-dir",
    "--work-tree",
    "--namespace",
    "--super-prefix",
    "--config-env"
  ]);

  let subCmdIdx = -1;
  for (let i = 1; i < tokens.length; i++) {
    const tok = tokens[i];
    if (globalFlagsWithArg.has(tok)) {
      i++;
      continue;
    }
    if (tok.startsWith("-")) continue;
    subCmdIdx = i;
    break;
  }

  if (subCmdIdx === -1) return null;
  const subCmd = tokens[subCmdIdx].toLowerCase();
  const subArgs = tokens.slice(subCmdIdx + 1);

  if (subCmd === "push") {
    for (const arg of subArgs) {
      if (
        /^--force(?:-with-lease|-if-includes)?(?:=.*)?$/i.test(arg) ||
        /^-[a-z]*f[a-z]*$/i.test(arg) ||
        arg.startsWith("+") ||
        arg.includes(":+")
      ) {
        return {
          decision: "deny",
          reason: `[Seguridad Antigravity - git-seguro] Force push prohibido terminantemente: "${seg}".`
        };
      }
    }

    const positionalPushArgs = [];
    for (let i = 0; i < subArgs.length; i++) {
      const a = subArgs[i];
      if (a === "--repo" || a === "--receive-pack" || a === "--exec" || a === "-o" || a === "--push-option") {
        i++;
        continue;
      }
      if (a.startsWith("-")) continue;
      positionalPushArgs.push(a);
    }

    for (const ref of positionalPushArgs) {
      if (
        /^(?:HEAD:)?(?:refs\/heads\/)?(?:main|master|dev)$/i.test(ref) ||
        /:(?:refs\/heads\/)?(?:main|master|dev)$/i.test(ref)
      ) {
        return {
          decision: "deny",
          reason: `[Seguridad Antigravity - git-seguro] Push directo a rama protegida (main/dev) prohibido: "${seg}". Trabaje en una rama feature/* y abra PR.`
        };
      }
    }
  }

  if (subCmd === "commit") {
    const commitFlagsWithArg = new Set([
      "-m",
      "-F",
      "-c",
      "-C",
      "--message",
      "--file",
      "--reuse-message",
      "--reedit-message",
      "--author",
      "--date",
      "--cleanup",
      "--trailer",
      "--pathspec-from-file"
    ]);
    for (let i = 0; i < subArgs.length; i++) {
      const tok = subArgs[i];
      if (commitFlagsWithArg.has(tok)) {
        i++;
        continue;
      }
      if (/^-[a-cf-z]*n[a-cf-z]*$/i.test(tok)) {
        return {
          decision: "deny",
          reason: `[Seguridad Antigravity - git-seguro] Uso del flag -n (--no-verify) en git commit prohibido: "${seg}".`
        };
      }
    }
  }

  return { subCmd, subArgs };
}

function checkCommandSegment(seg, workspacePaths) {
  const deobf = deobfuscateBackticks(seg);
  const envQaDir = process.env.AGY_QA_POLICY_DIR
    ? process.env.AGY_QA_POLICY_DIR.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase()
    : "";
  const normDeobf = deobf.replace(/\\/g, "/").toLowerCase();

  const referencesProtectedTarget =
    /(?:GEMINI\.md|hooks\.json|pre-tool-guard|stop-gate-guard|verify-gate|checkpoint-manager|\.git[\/\\](?:hooks|worktrees)|GATE_AUDIT\.log|GATE_BLOCKED\.lock|ACTIVE_SCOPE\.json|\.scope\.json|\.verify-gate\.json|qa_sandbox_policy\.json|agy-qa-sandbox-policies|qa-policy-[a-z0-9\-]+\.json)/i.test(
      deobf
    ) || Boolean(envQaDir && normDeobf.includes(envQaDir));
  if (referencesProtectedTarget) {
    const hasMutationVerb =
      /(?:^|[;&|]\s*)(?:rm|del|erase|rd|rmdir|Remove-Item|ri|mv|move|Move-Item|mi|ren|Rename-Item|cp|copy|Copy-Item|Set-Content|sc|Add-Content|ac|Out-File|Clear-Content|clc|New-Item|ni|Tee-Object|tee)\b|\b(?:Remove-Item|Move-Item|Rename-Item|Copy-Item|Set-Content|Add-Content|Out-File|Clear-Content|New-Item|Tee-Object|sed\s+-i)\b/i.test(
        deobf
      ) ||
      /(?:writeFileSync|writeFile|appendFile|unlinkSync|unlink|rmSync|WriteAllText|WriteAllLines|copyFileSync|renameSync)/i.test(
        deobf
      ) ||
      /(?:^|[\s"'\)\]])[12\*]?>>?\s*["']?[^"'\s]*(?:GEMINI\.md|hooks\.json|pre-tool-guard|stop-gate-guard|verify-gate|checkpoint-manager|\.git[\/\\]hooks|GATE_AUDIT\.log|GATE_BLOCKED\.lock|ACTIVE_SCOPE\.json|\.scope\.json|qa_sandbox_policy\.json|agy-qa-sandbox-policies|qa-policy-[a-z0-9\-]+\.json)/i.test(
        deobf
      ) ||
      Boolean(envQaDir && /(?:^|[\s"'\)\]])[12\*]?>>?\s*/.test(deobf) && normDeobf.includes(envQaDir));
    if (hasMutationVerb) {
      return {
        decision: "deny",
        reason: `[Seguridad Antigravity - Auto-Protección] Intento de alterar, sobrescribir, mover o eliminar scripts/hooks de seguridad bloqueado: "${seg}".`
      };
    }
  }

  if (
    /\b(?:Invoke-Expression|iex)\b/i.test(deobf) ||
    /\[scriptblock\]::Create/i.test(deobf) ||
    /\b(?:Invoke-Command|icm)\b.*-ScriptBlock/i.test(deobf) ||
    /\b(?:Start-Process|saps)\b.*\b(?:git|rm|del|rd|rmdir|Remove-Item|format|diskpart|powershell|pwsh|cmd|bash|sh|node|python)\b/i.test(
      deobf
    )
  ) {
    return {
      decision: "deny",
      reason: `[Seguridad Antigravity] Ejecución indirecta o dinámica no auditable bloqueada: "${seg}".`
    };
  }

  // Capa 4 (Modo Demo Modular): bloquear git add -f sobre .demo-local / local-demo
  if (/\bgit\b[\s\S]*\badd\b[\s\S]*(?:-f|--force)/i.test(deobf) && /(?:\.demo-local|local-demo)/i.test(deobf)) {
    return {
      decision: "deny",
      reason: "[DEMO_LEAK_BLOCKED] Prohibido forzar git add sobre carpetas/archivos de modo demo local (.demo-local / local-demo)."
    };
  }

  // Capa 4 (Release Safety): bloquear builds de producción Android/Play Store con flags de modo demo activos
  const isReleaseBuildCmd = /\b(?:assembleRelease|bundleRelease|assembleProdRelease|bundleProdRelease)\b|\beas\s+build\b[\s\S]*--profile\s+production\b/i.test(deobf);
  const hasInlineDemoEnv = /\b(?:EXPO_PUBLIC_LOCAL_DEMO|VITE_LOCAL_DEMO|LOCAL_DEMO)\s*=\s*["']?(?:1|true)\b/i.test(deobf);
  const hasProcessDemoEnv =
    process.env.EXPO_PUBLIC_LOCAL_DEMO === "1" ||
    process.env.EXPO_PUBLIC_LOCAL_DEMO === "true" ||
    process.env.VITE_LOCAL_DEMO === "1" ||
    process.env.VITE_LOCAL_DEMO === "true" ||
    process.env.LOCAL_DEMO === "1" ||
    process.env.LOCAL_DEMO === "true";
  if (isReleaseBuildCmd && (hasInlineDemoEnv || hasProcessDemoEnv)) {
    return {
      decision: "deny",
      reason: "[DEMO_LEAK_BLOCKED] Prohibido compilar un build de Release / Play Store mientras está activa una variable de Modo Demo Local (EXPO_PUBLIC_LOCAL_DEMO / VITE_LOCAL_DEMO / LOCAL_DEMO)."
    };
  }

  const gitVerdict = analyzeGitSegment(deobf);
  if (gitVerdict && gitVerdict.decision) {
    return gitVerdict;
  }

  if (/\bgit\b/i.test(deobf)) {
    if (/(?:^|\s)--no-verify(?:\s|$)/i.test(deobf)) {
      return {
        decision: "deny",
        reason: `[Seguridad Antigravity - git-seguro] Bypass de hooks de Git prohibido: "${seg}".`
      };
    }
    if (/\bcore\.hooksPath\b/i.test(deobf) && (!gitVerdict || !gitVerdict.subCmd)) {
      return {
        decision: "deny",
        reason: `[Seguridad Antigravity - git-seguro] Bypass de hooks de Git prohibido: "${seg}".`
      };
    }
  }

  // Strip quoted commit message text before matching catastrophic/ask patterns so commit messages like "Fix rm / bug" don't false-positive
  const isSafeGitCommitMsgOnly = gitVerdict && gitVerdict.subCmd === "commit";
  const deobfForDanger = isSafeGitCommitMsgOnly
    ? deobf.replace(/(?:-m|-[a-z]*m|--message)\s*(?:"[^"]*"|'[^']*')/gi, "-m \"<msg>\"")
    : deobf;

  const catastrophicPatterns = [
    /\bformat(?:\.com)?\s+[a-z]:/i,
    /\bdiskpart(?:\.exe)?\b/i,
    /\bFormat-Volume\b/i,
    /\bClear-Disk\b/i,
    /\bInitialize-Disk\b/i,
    /\bbcdedit\b/i,
    /\bcipher\s+\/w:/i,
    /\b(?:rmdir|rd)\s+.*\/[sq].*\s+[a-z]:\\?(?:\s|$|["'])/i,
    /\b(?:del|erase)\s+.*\/[fsq].*\s+[a-z]:\\?(?:\*\.\*|\*)?(?:\s|$|["'])/i,
    /\brm\s+-(?:[a-z]*r[a-z]*f|[a-z]*f[a-z]*r)\s+(?:\/|\*|[a-z]:[\/\\]?|\~\/?)(?:\s|$|["'])/i,
    /\b(?:Remove-Item|ri|rm|del|erase|rmdir|rd)\b.*?(?:-[a-z]+\s+)*["']?(?:[a-z]:[\/\\]?|\/|\\|\~[\/\\]?)["']?(?:\s|$)/i,
    /\bClear-Content\b.*(?:\.gemini[\/\\]GEMINI\.md|\.git[\/\\])/i
  ];

  for (const pat of catastrophicPatterns) {
    if (pat.test(deobfForDanger)) {
      return {
        decision: "deny",
        reason: `[Seguridad Antigravity] Operación destructiva de sistema/disco bloqueada: "${seg}".`
      };
    }
  }

  const askPatterns = [
    /\bgit\s+reset\s+--hard\b/i,
    /\bgit\s+clean\s+-(?:[a-z]*f)/i,
    /\bgit\s+(?:checkout|restore)\s+(?:--\s+)?\.(?:\s|$)/i,
    /\bDrop-Database\b/i,
    /\bDROP\s+(?:DATABASE|SCHEMA|TABLE)\b/i,
    /\bTRUNCATE\s+TABLE\b/i
  ];

  // Deterministic anti-blind-merge-override: never overwrite dev/other-conversation changes with --ours/--theirs
  const gitSub = analyzeGitSegment(deobfForDanger);
  if (
    (gitSub && (gitSub.subCmd === "checkout" || gitSub.subCmd === "restore") && /\s(?:--ours|--theirs)\b/i.test(deobfForDanger)) ||
    (gitSub && gitSub.subCmd === "merge" && /\s(?:-X|--strategy-option)\s*=?\s*(?:ours|theirs)\b/i.test(deobfForDanger))
  ) {
    return {
      decision: "deny",
      reason: `[MERGE-BLIND-OVERRIDE-BLOCKED] Prohibido resolver conflictos a ciegas con --ours/--theirs (pisarías cambios recientes de dev u otra conversación). Combiná ambos cambios manualmente y verificá con verify-gate.cjs.`
    };
  }

  // Canonical helper enforcement: block manual `git worktree add` so `worktree-helper.cjs` always links node_modules
  if (gitSub && gitSub.subCmd === "worktree" && /\bworktree\s+add\b/i.test(deobfForDanger)) {
    return {
      decision: "deny",
      reason: `[CANONICAL-HELPER-REQUIRED] Prohibido ejecutar "git worktree add" manualmente. Usá el helper canónico que enlaza node_modules y resuelve la base automáticamente: node "~/.gemini/config/scripts/worktree-helper.cjs" start <slug> [--dir <repo>] [--base dev].`
    };
  }

  // Deterministic worktree isolation: deny switching branches on a dirty working tree
  if (gitSub && (gitSub.subCmd === "checkout" || gitSub.subCmd === "switch") && !/\bcheckout\s+--\s+\S/i.test(deobfForDanger)) {
    try {
      const cFlagMatch = deobfForDanger.match(/\bgit\s+-C\s+(?:"([^"]+)"|'([^']+)'|(\S+))/i);
      const explicitRepoDir = cFlagMatch ? (cFlagMatch[1] || cFlagMatch[2] || cFlagMatch[3]) : "";
      const targetCwd = explicitRepoDir || (Array.isArray(workspacePaths) && workspacePaths.length > 0 ? workspacePaths[0] : process.cwd());
      const stOut = execFileSync("git", ["status", "--porcelain"], {
        cwd: targetCwd,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 3000
      }).trim();
      if (stOut) {
        return {
          decision: "deny",
          reason: `[WORKTREE-ISOLATION-REQUIRED] El directorio actual tiene cambios sin commitear. Prohibido cambiar de rama encima (pisarías trabajo en curso de otra conversación). Creá un worktree aislado: node "~/.gemini/config/scripts/worktree-helper.cjs" start <slug>.`
        };
      }
    } catch (_) {}
  }

  for (const pat of askPatterns) {
    if (pat.test(deobfForDanger)) {
      return {
        decision: "ask",
        reason: `[Seguridad Antigravity] Comando de alto impacto detectado: "${seg}". Requiere confirmación expresa del usuario.`
      };
    }
  }

  return null;
}

function getActiveScopeConfigs(workspacePaths) {
  const roots =
    Array.isArray(workspacePaths) && workspacePaths.length > 0 ? workspacePaths : [process.cwd()];
  const scopedWorkspaces = [];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    const scopeFiles = [path.join(root, ".scope.json"), path.join(root, "docs", "ACTIVE_SCOPE.json")];
    for (const sf of scopeFiles) {
      if (fs.existsSync(sf)) {
        scopedWorkspaces.push({ root, sf });
      }
    }
  }
  return { roots, scopedWorkspaces };
}

function checkFileScope(targetPath, workspacePaths) {
  if (!targetPath) return null;
  const { roots, scopedWorkspaces } = getActiveScopeConfigs(workspacePaths);
  if (scopedWorkspaces.length === 0) return null;

  for (const { root, sf } of scopedWorkspaces) {
    try {
      const scopeCfg = JSON.parse(fs.readFileSync(sf, "utf8").replace(/^\uFEFF/, ""));
      const canonRoot = canonicalizePath(root, root);
      const canonTarget = canonicalizePath(targetPath, root);

      if (canonTarget !== canonRoot && !canonTarget.startsWith(canonRoot + "/")) {
        const belongsToOtherWorkspace = roots.some((otherRoot) => {
          const canonOther = canonicalizePath(otherRoot, otherRoot);
          return canonTarget === canonOther || canonTarget.startsWith(canonOther + "/");
        });
        if (!belongsToOtherWorkspace) {
          return {
            decision: "deny",
            reason: `[Scope Control] El archivo "${targetPath}" está fuera del workspace activo mientras rige ${path.basename(sf)}.`
          };
        }
        continue;
      }

      const relCanon = canonTarget.slice(canonRoot.length + 1);

      // 1. Evaluate forbiddenPaths FIRST (even before docs/ exemptions)
      if (Array.isArray(scopeCfg.forbiddenPaths)) {
        for (const forbid of scopeCfg.forbiddenPaths) {
          const canonForbid = canonicalizePath(forbid.replace(/\/\*+$/, ""), root);
          const relForbid = canonForbid.startsWith(canonRoot + "/")
            ? canonForbid.slice(canonRoot.length + 1)
            : canonForbid;
          if (relCanon === relForbid || relCanon.startsWith(relForbid + "/")) {
            return {
              decision: "deny",
              reason: `[Scope Control] El archivo "${relCanon}" está en forbiddenPaths del alcance activo (${sf}).`
            };
          }
        }
      }

      // 2. Allow memory documentation updates if not explicitly forbidden
      if (/^docs\/(state|decisions|known_issues|components|project_context)\.md$/i.test(relCanon)) {
        return null;
      }

      // 3. Evaluate allowedPaths
      if (Array.isArray(scopeCfg.allowedPaths) && scopeCfg.allowedPaths.length > 0) {
        const allowed = scopeCfg.allowedPaths.some((allow) => {
          const canonAllow = canonicalizePath(allow.replace(/\/\*+$/, ""), root);
          const relAllow = canonAllow.startsWith(canonRoot + "/")
            ? canonAllow.slice(canonRoot.length + 1)
            : canonAllow;
          return relCanon === relAllow || relCanon.startsWith(relAllow + "/");
        });
        if (!allowed) {
          return {
            decision: "deny",
            reason: `[Scope Control] El archivo "${relCanon}" está fuera de los allowedPaths definidos en ${sf}: [${scopeCfg.allowedPaths.join(", ")}].`
          };
        }
      }
    } catch (err) {
      return {
        decision: "deny",
        reason: `[Scope Control - Fail-Closed] Archivo de alcance ${sf} inválido o corrupto: ${err.message}`
      };
    }
  }

  return null;
}

/**
 * Checks whether a single terminal command segment belongs to the closed allowlist
 * of safe read/build/test/git/gate commands permitted when ACTIVE_SCOPE.json is active.
 */
function isAllowedScopedTerminalSegment(seg) {
  const clean = seg.trim();

  // Forbid any output redirection, subshell, or inline script evaluation under scope
  if (/(?:^|[\s"'\)\]])[12\*]?>>?\s*(?!&|(?:\$null|\/dev\/null|nul)(?=\s|$|;|&|\|))/i.test(clean)) {
    return false;
  }
  if (/\$\(/.test(clean)) return false;

  // Reject git checkout -- <file> and git diff --output=<file> under scoped terminal
  if (/^git\s+(?:.*\s)?checkout\b.*--/i.test(clean) || /^git\s+diff\b.*--output\b/i.test(clean)) {
    return false;
  }

  const allowedPatterns = [
    // Read-only / standard Git operations (still audited by git-seguro & pre-commit gate)
    /^git\s+(?:status|diff|log|show|branch|rev-parse|ls-files|add|commit|switch|pull|fetch|push|stash)\b/i,
    // IA Factory deterministic tools (must live in ~/.gemini/config/scripts/, no -r/--require/--import/-e)
    /^node\s+(?!(?:-r|--require|--import|-e|--eval)\b)["']?[^"'\s]*(?:[\/\\]\.gemini[\/\\]config[\/\\]scripts[\/\\]|~[\/\\]\.gemini[\/\\]config[\/\\]scripts[\/\\])(?:verify-gate|gate-verify-v4|checkpoint-manager|mgr-checkpoint-v4|commit-msg-helper)\.cjs["']?(?:\s+(?!.*(?:-r\s|--require|--import)).*)?$/i,
    // Node / TypeScript build, lint, typecheck & test runners
    /^npm\s+(?:test|run\s+(?:test|build|lint|typecheck|check))\b/i,
    /^npx\s+(?:--no-install\s+)?(?:tsc|vitest|jest|eslint)\b/i,
    // Python, Rust, Go, ESP-IDF, PlatformIO, Java build & test runners
    /^(?:python\s+-m\s+pytest|pytest|ruff\s+check)\b/i,
    /^cargo\s+(?:check|test|build|clippy)\b/i,
    /^go\s+(?:vet|test|build)\b/i,
    /^idf\.py\s+(?:--version|build|size)\b/i,
    /^pio\s+(?:run|test)\b/i,
    /^(?:mvn|gradle|gradlew(?:\.bat)?)\s+(?:test|test-compile|compileJava|check|build)\b/i
  ];

  return allowedPatterns.some((pat) => pat.test(clean));
}

function checkTerminalScope(rawCommand, subCommands, workspacePaths) {
  const { roots, scopedWorkspaces } = getActiveScopeConfigs(workspacePaths);
  if (scopedWorkspaces.length === 0) return null;

  // Read scope configurations to check if any workspace is corrupt or uses strict allowlist (default)
  let enforceStrictAllowlist = true;
  for (const { sf } of scopedWorkspaces) {
    try {
      const cfg = JSON.parse(fs.readFileSync(sf, "utf8").replace(/^\uFEFF/, ""));
      if (cfg.terminalPolicy === "permissive") {
        enforceStrictAllowlist = false;
      }
    } catch (err) {
      return {
        decision: "deny",
        reason: `[Scope Control - Fail-Closed] Archivo de alcance ${sf} inválido o corrupto: ${err.message}`
      };
    }
  }

  // Layer 1: Explicit detection of inline interpreter file writes, redirections, and file-mutation cmdlets
  if (
    /(?:writeFileSync|writeFile|appendFileSync|appendFile|cpSync|copyFileSync|renameSync|unlinkSync|rmSync|WriteAllText|WriteAllLines|WriteAllBytes|AppendAllText|\.write_text\s*\(|open\s*\([^)]*['"][wa]['"]|shutil\.(?:copy|move))/i.test(
      rawCommand
    )
  ) {
    return {
      decision: "deny",
      reason:
        "[Scope Control - Terminal Guard] Escritura de archivos mediante intérprete en línea bloqueada mientras rige ACTIVE_SCOPE.json. Utilice write_file o edit_file."
    };
  }

  for (const seg of subCommands) {
    // Fixed regex: no \b before > so `echo "evil" > "C:\..."` is always caught
    const redirRegex =
      /(?:^|[\s"'\)\]])[12\*]?>>?\s*(?!&|(?:\$null|\/dev\/null|nul)(?=\s|$|;|&|\|))(?:"([^"]+)"|'([^']+)'|([^\s;|&]+))/gi;
    let redirMatch;
    while ((redirMatch = redirRegex.exec(seg)) !== null) {
      const target = redirMatch[1] || redirMatch[2] || redirMatch[3] || "";
      if (!target) {
        return {
          decision: "deny",
          reason: `[Scope Control - Terminal Guard] Redirección de salida ambigua bloqueada bajo alcance activo: "${seg}".`
        };
      }
      const verdict = checkFileScope(target, roots);
      if (verdict) return verdict;
      if (enforceStrictAllowlist) {
        return {
          decision: "deny",
          reason: `[Scope Control - Strict Terminal Sandbox] Redirección a archivo ("${target}") por terminal prohibida mientras rige ACTIVE_SCOPE.json. Use write_file o edit_file.`
        };
      }
    }

    const fileWriteCmdMatch = seg.match(
      /^(?:Set-Content|sc|Add-Content|ac|Out-File|New-Item|ni|Copy-Item|cp|copy|xcopy|robocopy|Move-Item|mv|move|Rename-Item|ren|Remove-Item|ri|rm|del|erase|Clear-Content|clc|Tee-Object|tee|touch)\b(.*)$/i
    );
    if (fileWriteCmdMatch) {
      const argsPart = fileWriteCmdMatch[1] || "";
      const extractedPaths = [];

      const namedRegex = /-(?:Path|LiteralPath|FilePath|Destination)\s+(?:"([^"]+)"|'([^']+)'|([^\s\-]+))/gi;
      let nm;
      while ((nm = namedRegex.exec(argsPart)) !== null) {
        extractedPaths.push(nm[1] || nm[2] || nm[3]);
      }

      if (extractedPaths.length === 0) {
        const tokens = (argsPart.match(/(?:"[^"]*"|'[^']*'|[^\s"']+)+/g) || []).map((t) =>
          t.replace(/^["']|["']$/g, "")
        );
        for (let i = 0; i < tokens.length; i++) {
          const tok = tokens[i];
          if (/^-(?:Value|ItemType|Encoding|Filter|Include|Exclude)$/i.test(tok)) {
            i++;
            continue;
          }
          if (tok.startsWith("-")) continue;
          extractedPaths.push(tok);
        }
      }

      if (extractedPaths.length === 0) {
        return {
          decision: "deny",
          reason: `[Scope Control - Terminal Guard] Comando de escritura en terminal sin ruta verificable bloqueado bajo ACTIVE_SCOPE.json: "${seg}".`
        };
      }

      for (const p of extractedPaths) {
        const verdict = checkFileScope(p, roots);
        if (verdict) return verdict;
      }

      if (enforceStrictAllowlist) {
        return {
          decision: "deny",
          reason: `[Scope Control - Strict Terminal Sandbox] Mutación de archivos por terminal ("${seg}") prohibida bajo ACTIVE_SCOPE.json. Use exclusivamente write_file o edit_file.`
        };
      }
    }
  }

  // Layer 2: Strict Command Allowlist (Default-Deny for arbitrary scripts, interpreters, aliases, etc.)
  if (enforceStrictAllowlist) {
    for (const seg of subCommands) {
      if (!isAllowedScopedTerminalSegment(seg)) {
        return {
          decision: "deny",
          reason: `[Scope Control - Strict Terminal Sandbox] Comando no incluido en la Lista Blanca de terminal bajo ACTIVE_SCOPE.json: "${seg}". Mientras rige un alcance activo, la terminal solo permite comandos cerrados de lectura/build/test y toda edición debe realizarse con write_file o edit_file.`
        };
      }
    }
  }

  return null;
}

/**
 * Loads active QA Sandbox Policies (Option A technical isolation):
 *  - Local `<workspaceRoot>/docs/QA_SANDBOX_POLICY.json` inside any active workspace
 *  - Temp worktree-scoped policies in `<tmpdir>/agy-qa-sandbox-policies/*.json` matching `worktreeMatcher`
 */
function getActiveQaSandboxPolicies(workspacePaths) {
  const hasExplicitWs = Array.isArray(workspacePaths) && workspacePaths.length > 0;
  const roots = hasExplicitWs ? workspacePaths : [process.cwd()];
  const canonRoots = roots.map((r) => canonicalizePath(r, r));

  const policies = [];
  const seenFiles = new Set();

  for (const root of roots) {
    const localPolicyPath = path.join(root, "docs", "QA_SANDBOX_POLICY.json");
    if (fs.existsSync(localPolicyPath)) {
      const canonPolicyPath = canonicalizePath(localPolicyPath, root);
      if (!seenFiles.has(canonPolicyPath)) {
        seenFiles.add(canonPolicyPath);
        try {
          const parsed = JSON.parse(fs.readFileSync(localPolicyPath, "utf8").replace(/^\uFEFF/, ""));
          policies.push({ policy: parsed, sourceFile: localPolicyPath });
        } catch (err) {
          return { error: `Política de sandbox QA corrupta (${localPolicyPath}): ${err.message}`, policies: [] };
        }
      }
    }
  }

  const globalPolicyDir = process.env.AGY_QA_POLICY_DIR || path.join(os.tmpdir(), "agy-qa-sandbox-policies");
  if (fs.existsSync(globalPolicyDir)) {
    let entries = [];
    try {
      entries = fs.readdirSync(globalPolicyDir);
    } catch (_) {
      entries = [];
    }
    const looksLikeQaRoot = canonRoots.some((cr) => cr.includes("qa") || cr.includes("agy-qa-cleanroom-"));
    for (const ent of entries) {
      if (!ent.endsWith(".json")) continue;
      const fullPath = path.join(globalPolicyDir, ent);
      const canonFull = canonicalizePath(fullPath, globalPolicyDir);
      if (seenFiles.has(canonFull)) continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(fullPath, "utf8").replace(/^\uFEFF/, ""));
        const matcher = typeof parsed.worktreeMatcher === "string" ? parsed.worktreeMatcher.trim().toLowerCase() : "";
        const sandboxDirCanon = parsed.qaSandboxDir ? canonicalizePath(parsed.qaSandboxDir, globalPolicyDir) : "";
        const matched =
          (matcher && canonRoots.some((cr) => cr.includes(matcher))) ||
          (sandboxDirCanon && canonRoots.some((cr) => cr === sandboxDirCanon || cr.startsWith(`${sandboxDirCanon}/`)));
        if (matched) {
          seenFiles.add(canonFull);
          policies.push({ policy: parsed, sourceFile: fullPath });
        }
      } catch (err) {
        if (looksLikeQaRoot) {
          return { error: `Política global de sandbox QA corrupta (${fullPath}): ${err.message}`, policies: [] };
        }
      }
    }
  }

  return { error: null, policies };
}

function matchesPolicyPath(canonTarget, rawPatterns, baseRoots) {
  if (!Array.isArray(rawPatterns) || rawPatterns.length === 0) return false;
  const primaryRoot = baseRoots[0] || process.cwd();

  for (const raw of rawPatterns) {
    if (typeof raw !== "string") continue;
    let clean = raw.trim().replace(/\\/g, "/").replace(/\/\*+$/, "").replace(/\/+$/, "");
    if (!clean) continue;

    if (path.isAbsolute(clean) || /^[A-Za-z]:\//.test(clean)) {
      const canonPat = canonicalizePath(clean, primaryRoot);
      if (canonTarget === canonPat || canonTarget.startsWith(`${canonPat}/`)) {
        return true;
      }
      continue;
    }

    while (clean.startsWith("./")) clean = clean.slice(2);
    const relNorm = process.platform === "win32" ? clean.toLowerCase() : clean;

    for (const root of baseRoots) {
      if (!root) continue;
      const canonRoot = canonicalizePath(root, root);
      const canonResolved = canonicalizePath(path.resolve(root, clean), root);
      if (canonTarget === canonResolved || canonTarget.startsWith(`${canonResolved}/`)) {
        return true;
      }
      if (canonTarget.startsWith(`${canonRoot}/`)) {
        const relTarget = canonTarget.slice(canonRoot.length + 1);
        if (relTarget === relNorm || relTarget.startsWith(`${relNorm}/`)) {
          return true;
        }
      }
    }
  }

  return false;
}

function checkSimpleSessionQaSeparation(targetPath, workspacePaths, payload) {
  const { policies } = getActiveQaSandboxPolicies(workspacePaths);
  if (policies && policies.length > 0) return null;

  const primaryRoot = (Array.isArray(workspacePaths) && workspacePaths[0]) || process.cwd();
  const canonRoot = canonicalizePath(primaryRoot, primaryRoot);
  const canonTarget = canonicalizePath(targetPath, primaryRoot);
  const relPath = canonTarget.startsWith(`${canonRoot}/`) ? canonTarget.slice(canonRoot.length + 1) : canonTarget;

  const isTestFile = /(?:^|\/)(?:tests?|__tests__|spec)\/|(?:\.test\.|\.spec\.)[^/]+$/i.test(relPath);
  const isSourceFile =
    !isTestFile &&
    /(?:^|\/)(?:src|lib|utils|services|repositories|routes|pages|components|engines|api|server)\//i.test(relPath) &&
    /\.(?:ts|tsx|js|jsx|mjs|cjs|py|go|rs)$/i.test(relPath);

  const convId = String((payload && payload.conversationId) || process.env.AGY_CONVERSATION_ID || "").trim();
  const role = String((payload && (payload.role || payload.agentRole)) || process.env.AGY_AGENT_ROLE || "")
    .trim()
    .toLowerCase();

  const repoHash = crypto.createHash("sha256").update(canonRoot).digest("hex").slice(0, 16);
  const stateFile = path.join(os.tmpdir(), `agy-builder-conv-${repoHash}.json`);

  if (isSourceFile && convId && !/qa|test/i.test(role)) {
    try {
      fs.writeFileSync(
        stateFile,
        JSON.stringify({ conversationId: convId, lastSourceFile: relPath, updatedAt: Date.now() }),
        "utf8"
      );
    } catch (_) {}
    return null;
  }

  if (isTestFile) {
    if (role === "builder") {
      return {
        decision: "deny",
        reason: `[QA-SEPARATION - Anti-AutoTest] El rol Builder tiene prohibido crear o editar archivos de test (${targetPath}). Delegue los tests a un subagente Independent QA Test Writer.`
      };
    }
    if (convId && !/qa|test/i.test(role) && fs.existsSync(stateFile)) {
      try {
        const state = JSON.parse(fs.readFileSync(stateFile, "utf8"));
        if (state && state.conversationId === convId) {
          return {
            decision: "deny",
            reason: `[QA-SEPARATION - Anti-AutoTest] El mismo agente/conversación (${convId}) que modificó código fuente (${state.lastSourceFile}) tiene prohibido crear o editar tests (${targetPath}). Delegue los tests a un subagente Independent QA Test Writer o use el workflow DAG.`
          };
        }
      } catch (_) {}
    }
  }

  return null;
}

function checkQaSandboxRead(targetPath, workspacePaths) {
  const { error, policies } = getActiveQaSandboxPolicies(workspacePaths);
  if (error) {
    return { decision: "deny", reason: `[QA Sandbox - Fail-Closed] ${error}` };
  }
  if (policies.length === 0) return null;

  const primaryRoot = (Array.isArray(workspacePaths) && workspacePaths[0]) || process.cwd();
  const canonTarget = canonicalizePath(targetPath, primaryRoot);
  const globalPolicyDirCanon = canonicalizePath(
    process.env.AGY_QA_POLICY_DIR || path.join(os.tmpdir(), "agy-qa-sandbox-policies"),
    primaryRoot
  );

  if (path.basename(canonTarget) === "qa_sandbox_policy.json" || canonTarget === globalPolicyDirCanon || canonTarget.startsWith(`${globalPolicyDirCanon}/`)) {
    return {
      decision: "deny",
      reason: `[QA Sandbox - Read Isolation] Lectura de archivo de política QA bloqueada: "${targetPath}".`
    };
  }

  for (const { policy } of policies) {
    const denyRoots = [
      ...(Array.isArray(workspacePaths) ? workspacePaths : []),
      policy.qaSandboxDir,
      policy.targetDir
    ].filter(Boolean);

    if (Array.isArray(policy.deniedReadPaths) && matchesPolicyPath(canonTarget, policy.deniedReadPaths, denyRoots)) {
      return {
        decision: "deny",
        reason: `[QA Sandbox - Read Isolation] Lectura bloqueada: "${targetPath}" pertenece a implementaciones privadas prohibidas para QA (deniedReadPaths).`
      };
    }

    const allowRoots = policy.qaSandboxDir
      ? [policy.qaSandboxDir]
      : Array.isArray(workspacePaths) && workspacePaths.length > 0
      ? workspacePaths
      : [process.cwd()];

    if (Array.isArray(policy.allowedReadPaths) && policy.allowedReadPaths.length > 0) {
      if (!matchesPolicyPath(canonTarget, policy.allowedReadPaths, allowRoots)) {
        return {
          decision: "deny",
          reason: `[QA Sandbox - Read Isolation] Lectura fuera de allowedReadPaths permitidos para QA: "${targetPath}".`
        };
      }
    }
  }

  return null;
}

function checkQaSandboxWrite(targetPath, workspacePaths) {
  const { error, policies } = getActiveQaSandboxPolicies(workspacePaths);
  if (error) {
    return { decision: "deny", reason: `[QA Sandbox - Fail-Closed] ${error}` };
  }
  if (policies.length === 0) return null;

  const primaryRoot = (Array.isArray(workspacePaths) && workspacePaths[0]) || process.cwd();
  const canonTarget = canonicalizePath(targetPath, primaryRoot);

  for (const { policy } of policies) {
    const allowRoots = policy.qaSandboxDir
      ? [policy.qaSandboxDir]
      : Array.isArray(workspacePaths) && workspacePaths.length > 0
      ? workspacePaths
      : [process.cwd()];

    if (Array.isArray(policy.allowedWritePaths) && policy.allowedWritePaths.length > 0) {
      if (!matchesPolicyPath(canonTarget, policy.allowedWritePaths, allowRoots)) {
        return {
          decision: "deny",
          reason: `[QA Sandbox - Write Isolation] Escritura bloqueada fuera de allowedWritePaths autorizados para QA: "${targetPath}".`
        };
      }
    }
  }

  return null;
}

function checkQaSandboxTerminal(rawCommand, subCommands, workspacePaths) {
  const { error, policies } = getActiveQaSandboxPolicies(workspacePaths);
  if (error) {
    return { decision: "deny", reason: `[QA Sandbox - Fail-Closed] ${error}` };
  }
  if (policies.length === 0) return null;

  const normRaw = String(rawCommand || "").replace(/\\/g, "/").toLowerCase();

  for (const { policy } of policies) {
    const deniedList = Array.isArray(policy.deniedReadPaths) ? policy.deniedReadPaths : [];
    for (const dp of deniedList) {
      if (typeof dp !== "string" || !dp.trim()) continue;
      const cleanDp = dp.trim().replace(/\\/g, "/").replace(/\/\*+$/, "").replace(/\/+$/, "").toLowerCase();
      if (!cleanDp) continue;
      const escapedDp = cleanDp.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const dpBoundaryRe = new RegExp(`(?:^|[\\s"'/:\\\\])${escapedDp}(?:$|[\\s"'/:\\\\])`, "i");
      if (dpBoundaryRe.test(normRaw)) {
        return {
          decision: "deny",
          reason: `[QA Sandbox - Terminal Isolation] Comando bloqueado por referenciar ruta de implementación prohibida ("${dp}").`
        };
      }
    }

    if (policy.targetDir) {
      const targetNorm = String(policy.targetDir).replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
      if (targetNorm && normRaw.includes(targetNorm)) {
        return {
          decision: "deny",
          reason: `[QA Sandbox - Terminal Isolation] Acceso por terminal al directorio de implementación ("${policy.targetDir}") prohibido en sandbox QA.`
        };
      }
    }
  }

  // Disallow shell wrappers, redirections, subshells, and inline code execution inside QA sandbox
  if (
    /\$\(/.test(rawCommand) ||
    /(?:^|[\s"'\)\]])[12\*]?>>?\s*(?!&|(?:\$null|\/dev\/null|nul)(?=\s|$|;|&|\|))/i.test(rawCommand) ||
    /\b(?:powershell(?:\.exe)?|pwsh(?:\.exe)?|cmd(?:\.exe)?|bash|sh|wsl(?:\.exe)?)\b.*\s-(?:Command|c|EncodedCommand|ec|e)\b/i.test(rawCommand) ||
    /\b(?:readFileSync|readFile|readdirSync)\s*\(/i.test(rawCommand)
  ) {
    return {
      decision: "deny",
      reason: `[QA Sandbox - Terminal Isolation] Wrapper, redirección o lectura inline prohibidos en sandbox QA.`
    };
  }

  const sandboxDirs = policies
    .map((p) => (p.policy.qaSandboxDir ? String(p.policy.qaSandboxDir).replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase() : ""))
    .filter(Boolean);

  const splitSegments = splitOutsideQuotes(deobfuscateBackticks(String(rawCommand || "").trim()));
  for (const seg of splitSegments) {
    const clean = seg.trim();
    if (!clean) continue;

    if (
      /^(?:Get-Content|gc|cat|type|more|head|tail|Select-String|grep|rg|findstr)\b/i.test(clean) ||
      /^(?:node\s+-e|python\s+-c)\b/i.test(clean)
    ) {
      return {
        decision: "deny",
        reason: `[QA Sandbox - Terminal Isolation] Comando de lectura o intérprete inline bloqueado en sandbox QA: "${clean}".`
      };
    }

    if (/(?:^|[\\/\s"'])\.\.(?:$|[\\/\s"'])/.test(clean)) {
      return {
        decision: "deny",
        reason: `[QA Sandbox - Terminal Isolation] Navegación relativa '..' bloqueada en sandbox QA: "${clean}".`
      };
    }

    const cdMatch = clean.match(/^(?:Set-Location|sl|cd)\s+(?:-Path\s+)?(?:"([^"]+)"|'([^']+)'|([^\s;|&>]+))$/i);
    if (cdMatch) {
      const dest = (cdMatch[1] || cdMatch[2] || cdMatch[3] || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
      const inSandbox = sandboxDirs.some((sd) => dest === sd || dest.startsWith(`${sd}/`)) || /^(?:\.|tests)$/i.test(dest);
      if (inSandbox) continue;
      return {
        decision: "deny",
        reason: `[QA Sandbox - Terminal Isolation] Cambio de directorio fuera del sandbox QA bloqueado: "${clean}".`
      };
    }

    const lsMatch = clean.match(/^(?:Get-ChildItem|gci|ls|dir)(?:\s+-\w+)*(?:\s+(?:"([^"]+)"|'([^']+)'|([^\s\-;|&>]+)))?(?:\s+-\w+)*$/i);
    if (lsMatch) {
      const targetArg = (lsMatch[1] || lsMatch[2] || lsMatch[3] || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
      if (!targetArg || /^(?:\.|tests)$/i.test(targetArg) || sandboxDirs.some((sd) => targetArg === sd || targetArg.startsWith(`${sd}/`))) {
        continue;
      }
      return {
        decision: "deny",
        reason: `[QA Sandbox - Terminal Isolation] Listado de directorios fuera del Clean-Room QA bloqueado: "${clean}".`
      };
    }

    const isSafeQaCmd =
      /^(?:pwd|Get-Location|node\s+--version)$/i.test(clean) ||
      /^node\s+--check\s+(?:"[^";|&>]+"|'[^';|&>]+'|[^\s;|&>]+)$/i.test(clean) ||
      /^Test-Path\s+(?:"[^";|&>]+"|'[^';|&>]+'|[^\s;|&>]+)$/i.test(clean) ||
      /^git\s+(?:status(?:\s+(?:--short|-s|--porcelain))?|branch(?:\s+--show-current)?|rev-parse\s+HEAD)$/i.test(clean);
    if (!isSafeQaCmd) {
      return {
        decision: "deny",
        reason: `[QA Sandbox - Strict Terminal Allowlist] Comando "${clean}" no permitido dentro del sandbox aislado QA.`
      };
    }
  }

  return null;
}

process.stdin.on("end", () => {
  if (!inputData || !inputData.trim()) {
    return respond("deny", "[Seguridad Antigravity - Fail-Closed] No se recibió payload en stdin.");
  }

  let payload;
  try {
    payload = JSON.parse(inputData.replace(/^\uFEFF/, ""));
  } catch (err) {
    return respond("deny", `[Seguridad Antigravity - Fail-Closed] JSON malformado en stdin: ${err.message}`);
  }

  if (!payload || typeof payload !== "object" || !payload.toolCall || typeof payload.toolCall.name !== "string") {
    return respond("deny", "[Seguridad Antigravity - Fail-Closed] Estructura de toolCall ausente o inválida.");
  }

  const toolName = payload.toolCall.name;
  const args = payload.toolCall.args || {};
  const workspacePaths =
    Array.isArray(payload.workspacePaths) && payload.workspacePaths.length > 0
      ? payload.workspacePaths
      : [process.cwd()];

  if (READ_TOOL_NAMES.has(toolName)) {
    const filePath = extractTargetFilePath(args);
    if (!filePath) {
      return respond("deny", `[Seguridad Antigravity - Fail-Closed] Argumento de ruta de archivo faltante en ${toolName}.`);
    }
    const qaReadVerdict = checkQaSandboxRead(filePath, workspacePaths);
    if (qaReadVerdict) {
      return respond(qaReadVerdict.decision, qaReadVerdict.reason);
    }
    return respond("allow");
  }

  if (WRITE_TOOL_NAMES.has(toolName)) {
    const filePaths = extractTargetFilePaths(args);
    if (filePaths.length === 0) {
      return respond("deny", `[Seguridad Antigravity - Fail-Closed] Argumento de ruta de archivo faltante o irreconocible en ${toolName}.`);
    }

    for (const filePath of filePaths) {
      if (process.env.AGY_ALLOW_SECURITY_EDIT !== "1" && isProtectedSecurityFile(filePath, workspacePaths)) {
        return respond(
          "deny",
          `[Seguridad Antigravity - Auto-Protección] Prohibido modificar, sobrescribir o reemplazar archivos de seguridad, hooks o auditoría: "${filePath}".`
        );
      }

      const qaWriteVerdict = checkQaSandboxWrite(filePath, workspacePaths);
      if (qaWriteVerdict) {
        return respond(qaWriteVerdict.decision, qaWriteVerdict.reason);
      }

      const simpleQaVerdict = checkSimpleSessionQaSeparation(filePath, workspacePaths, payload);
      if (simpleQaVerdict) {
        return respond(simpleQaVerdict.decision, simpleQaVerdict.reason);
      }

      const scopeCheck = checkFileScope(filePath, workspacePaths);
      if (scopeCheck) {
        return respond(scopeCheck.decision, scopeCheck.reason);
      }
    }
    return respond("allow");
  }

  if (toolName === "run_command") {
    const commandLine = args.CommandLine;
    if (typeof commandLine !== "string" || !commandLine.trim()) {
      return respond("deny", "[Seguridad Antigravity - Fail-Closed] CommandLine vacío o inválido en run_command.");
    }

    const subCommands = extractSubCommands(commandLine);
    let pendingAsk = null;

    for (const seg of subCommands) {
      const verdict = checkCommandSegment(seg, workspacePaths);
      if (verdict) {
        if (verdict.decision === "deny") {
          return respond("deny", verdict.reason);
        }
        if (verdict.decision === "ask" && !pendingAsk) {
          pendingAsk = verdict;
        }
      }
    }

    const qaTermVerdict = checkQaSandboxTerminal(commandLine, subCommands, workspacePaths);
    if (qaTermVerdict) {
      return respond(qaTermVerdict.decision, qaTermVerdict.reason);
    }

    const termScopeVerdict = checkTerminalScope(commandLine, subCommands, workspacePaths);
    if (termScopeVerdict) {
      return respond(termScopeVerdict.decision, termScopeVerdict.reason);
    }

    const commitSegments = subCommands.filter((s) => {
      const g = analyzeGitSegment(s);
      return g && g.subCmd === "commit";
    });
    const isGitCommit = commitSegments.length > 0;
    const isGhPrCreate = subCommands.some((s) => /\bgh\s+pr\s+create\b/i.test(s));

    if (isGitCommit) {
      for (const seg of commitSegments) {
        if (/--(?:amend|no-edit|fixup|squash)\b/i.test(seg)) continue;
        const msgMatch =
          seg.match(/(?:^|\s)(?:-[a-z]*m|--message)\s*"([^"]+)"/i) ||
          seg.match(/(?:^|\s)(?:-[a-z]*m|--message)\s*'([^']+)'/i) ||
          seg.match(/(?:^|\s)--message=([^\s"']+)/i);
        if (msgMatch && msgMatch[1]) {
          const commitMsg = msgMatch[1].trim();
          const helperPath = path.join(__dirname, "commit-msg-helper.cjs");
          let validation = null;
          if (fs.existsSync(helperPath)) {
            try {
              const { validateCommitMessage } = require(helperPath);
              validation = validateCommitMessage(commitMsg);
            } catch (_) {}
          }
          if (!validation) {
            const re = /^\[(Feat|Fix|Refactor|Style|Build|Chore|Docs|Test|Perf|Revert)\]\([^)\r\n]+\): [A-Z][^\r\n]*$/;
            const errs = [];
            if (!re.test(commitMsg)) errs.push('Debe cumplir "[Action](Component): Imperative description".');
            if (commitMsg.endsWith(".")) errs.push("No debe terminar en punto.");
            if (commitMsg.length > 72) errs.push(`Excede 72 caracteres (${commitMsg.length}).`);
            validation = { valid: errs.length === 0, errors: errs };
          }
          if (!validation.valid) {
            return respond(
              "deny",
              `[Commit Format - Deterministic Gate] Mensaje inválido: "${commitMsg}". ${validation.errors.join(
                " "
              )} Ejecute "node ~/.gemini/config/scripts/commit-msg-helper.cjs suggest".`
            );
          }
        }
      }
    }

    if (isGitCommit || isGhPrCreate) {
      const primaryGate = path.join(__dirname, "verify-gate.cjs");
      const v4CandidateGate = path.join(__dirname, "gate-verify-v4.cjs");
      const gateScript = fs.existsSync(primaryGate)
        ? primaryGate
        : fs.existsSync(v4CandidateGate)
        ? v4CandidateGate
        : null;

      if (!gateScript) {
        return respond(
          "deny",
          `[Gatekeeper Determinista - Fail-Closed] No se encontró verify-gate.cjs en "${__dirname}". Prohibido ejecutar git commit o gh pr create sin verificación.`
        );
      }

      const explicitTargetDirs = [];
      for (const seg of subCommands) {
        const cMatch = seg.match(/\bgit\s+(?:[^\r\n]*?\s+)?-C\s+(?:"([^"]+)"|'([^']+)'|([^\s]+))/i);
        if (cMatch) {
          const dir = path.resolve(cMatch[1] || cMatch[2] || cMatch[3]);
          if (fs.existsSync(dir)) explicitTargetDirs.push(dir);
        }
        const cdMatch = seg.match(/^\s*(?:cd|Set-Location)\s+(?:-Path\s+)?(?:"([^"]+)"|'([^']+)'|([^\s;]+))/i);
        if (cdMatch) {
          const dir = path.resolve(cdMatch[1] || cdMatch[2] || cdMatch[3]);
          if (fs.existsSync(dir)) explicitTargetDirs.push(dir);
        }
      }
      const targetWorkspaces = explicitTargetDirs.length > 0 ? Array.from(new Set(explicitTargetDirs)) : workspacePaths;

      for (const ws of targetWorkspaces) {
        if (!fs.existsSync(ws)) continue;
        const blockedLock = path.join(ws, "docs", "GATE_BLOCKED.lock");
        if (fs.existsSync(blockedLock)) {
          return respond(
            "deny",
            `[Gatekeeper Determinista] Existe docs/GATE_BLOCKED.lock en "${ws}". Resuelva los fallos pendientes y ejecute verify-gate.cjs hasta GATE PASSED antes de commitear o abrir PR.`
          );
        }
        try {
          const gateArgs = isGhPrCreate ? [gateScript, "--dir", ws, "--pr"] : [gateScript, "--dir", ws];
          execFileSync(process.execPath, gateArgs, {
            cwd: ws,
            stdio: ["ignore", "pipe", "pipe"],
            encoding: "utf8",
            timeout: 170000,
            shell: false
          });
        } catch (gateErr) {
          const out = ((gateErr.stdout || "") + "\n" + (gateErr.stderr || "")).trim();
          const summary = out
            .split(/\r?\n/)
            .filter((l) => l.includes("[FAIL]") || l.includes("VERDICT:"))
            .join(" | ");
          return respond(
            "deny",
            `[Gatekeeper Determinista] Operación "${
              isGhPrCreate ? "gh pr create" : "git commit"
            }" bloqueada en "${ws}" porque verify-gate.cjs falló: ${
              summary || "Revise la salida de verify-gate.cjs."
            }`
          );
        }
      }
    }

    if (pendingAsk) {
      return respond("ask", pendingAsk.reason);
    }

    return respond("allow");
  }

  const fwVerdict = checkFreeWorkerPolicy(toolName, args, workspacePaths, payload);
  if (fwVerdict) {
    return respond(fwVerdict.decision, fwVerdict.reason);
  }

  return respond("allow");
});

function checkFreeWorkerPolicy(toolName, args, workspacePaths, payload) {
  let fwTool = null;
  let fwArgs = args || {};

  if (toolName === "call_mcp_tool" && args && String(args.ServerName || "").toLowerCase() === "free-worker") {
    fwTool = String(args.ToolName || "");
    fwArgs = args.Arguments && typeof args.Arguments === "object" ? args.Arguments : {};
  } else if (
    /^(?:mcp_+free[-_]worker_+)?(offload_scrape_extract|offload_summarize_text|offload_draft_task|free_providers_status)$/i.test(
      toolName
    )
  ) {
    const m = toolName.match(/(offload_scrape_extract|offload_summarize_text|offload_draft_task|free_providers_status)$/i);
    fwTool = m ? m[1] : toolName;
  } else if (/free[-_]worker/i.test(toolName)) {
    fwTool = toolName;
  }

  if (!fwTool) return null;

  const qaPol = getActiveQaSandboxPolicies(workspacePaths);
  if (qaPol.error) {
    return { decision: "deny", reason: `[Free-Worker Policy - Fail-Closed] ${qaPol.error}` };
  }
  if (qaPol.policies && qaPol.policies.length > 0) {
    return {
      decision: "deny",
      reason: "[Free-Worker Policy] Los agentes bajo QA Sandbox tienen prohibido invocar herramientas de free-worker."
    };
  }

  const role = String(
    (payload && payload.agentRole) ||
      process.env.FREE_WORKER_ROLE ||
      process.env.AGY_AGENT_ROLE ||
      ""
  ).trim();
  if (role && /\b(qa|auditor|reviewer|verifier)\b/i.test(role)) {
    return {
      decision: "deny",
      reason: `[Free-Worker Policy] El rol "${role}" tiene prohibido delegar tareas a free-worker.`
    };
  }

  if (fwTool === "offload_summarize_text" && typeof fwArgs.file_path === "string" && fwArgs.file_path.trim()) {
    const norm = fwArgs.file_path.trim().replace(/\\/g, "/").toLowerCase();
    const base = path.posix.basename(norm);
    const isSensitiveBase =
      (/^\.env(\.|$)/i.test(base) && !base.endsWith(".example")) ||
      /\.(pem|key|p12|pfx)$/i.test(base) ||
      /(service[-_]?account|credentials|id_rsa|id_ed25519)/i.test(base);
    const isSensitiveDir = /(^|\/)(auth|rls|payments?|mercadopago|stripe|migrations?|secrets?|security)(\/|$)/i.test(
      norm
    );
    if (isSensitiveBase || isSensitiveDir) {
      return {
        decision: "deny",
        reason: `[Free-Worker Policy] Prohibido resumir archivos sensibles o de seguridad ("${fwArgs.file_path}") vía proveedores externos.`
      };
    }
  }

  if (fwTool === "offload_scrape_extract" && typeof fwArgs.url === "string") {
    let parsed;
    try {
      parsed = new URL(fwArgs.url.trim());
    } catch (_) {
      return { decision: "deny", reason: `[Free-Worker Policy - Anti-SSRF] URL inválida: "${fwArgs.url}".` };
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return {
        decision: "deny",
        reason: `[Free-Worker Policy - Anti-SSRF] Protocolo prohibido "${parsed.protocol}". Solo http/https.`
      };
    }
    if (process.env.FREE_WORKER_ALLOW_LOCAL_SCRAPE !== "1") {
      let host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
      if (host.startsWith("::ffff:")) {
        host = host.slice(7);
        const hm = host.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
        if (hm) {
          const hi = parseInt(hm[1], 16);
          const lo = parseInt(hm[2], 16);
          host = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        }
      }
      const isPrivateHost =
        host === "localhost" ||
        host.endsWith(".localhost") ||
        host.endsWith(".local") ||
        host === "::1" ||
        host === "::" ||
        /^0\./.test(host) ||
        /^127\./.test(host) ||
        /^10\./.test(host) ||
        /^192\.168\./.test(host) ||
        /^169\.254\./.test(host) ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
        /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host) ||
        /^(fc|fd|fe[89ab])/i.test(host);
      if (isPrivateHost) {
        return {
          decision: "deny",
          reason: `[Free-Worker Policy - Anti-SSRF] Host privado o local bloqueado: "${parsed.hostname}".`
        };
      }
    }
  }

  if (fwTool === "offload_draft_task") {
    const combined = `${fwArgs.prompt || ""}\n${fwArgs.context || ""}`;
    const restricted =
      /\b(row\s+level\s+security|create\s+policy|pol[íi]ticas?\s+rls|rls\s+polic(y|ies))\b/i.test(combined) ||
      /\b(autenticaci[óo]n|jwt\s+(secret|sign|verify)|oauth\s+flow|supabase\.auth|password\s+hash)\b/i.test(combined) ||
      /\b(mercadopago|stripe\s+webhook|payment\s+gateway|webhook\s+signature|checkout\s+secret)\b/i.test(combined) ||
      /\b(qa\s+test\s+suite|suite\s+de\s+qa|verify-gate|independent\s+audit)\b/i.test(combined);
    if (restricted) {
      return {
        decision: "deny",
        reason: "[Free-Worker Policy] Prohibido usar free-worker para redactar Auth, RLS, Pagos o tests de QA/Auditoría."
      };
    }
  }

  return null;
}
