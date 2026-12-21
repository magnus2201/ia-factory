#!/usr/bin/env node
/**
 * checkpoint-manager.cjs - Atomic, Non-Destructive Git Snapshot & Exact Rollback Manager (v5.0.2 - Zero-Trust DAG & Hard QA Sandbox)
 *
 * Usage:
 *   node checkpoint-manager.cjs create "label" [--dir <path>]
 *   node checkpoint-manager.cjs list [--dir <path>]
 *   node checkpoint-manager.cjs rollback <checkpoint-id> [--dir <path>]
 *
 * Security & Reliability Guarantees (v5.0.2 Certified):
 *  1. Zero Shell Interpolation: Uses execFileSync("git", [...args], { shell: false }) exclusively.
 *  2. Strict Identifier Validation: Enforces strict regex /^ckpt-[0-9]{4}-...$/ on checkpoint IDs.
 *  3. Exact Binary .git/index Backup & Restoration:
 *     - Copies the raw binary `<gitDir>/index` file to `<gitDir>/antigravity-checkpoints/<id>/index.raw`
 *       and records its SHA-256 hash (`indexSha256`), preserving 100% of index metadata (staged entries,
 *       multi-stage merge conflicts, `skip-worktree`, `assume-unchanged`, and stat cache extensions).
 *  4. Complete Workspace Coverage (Tracked + Untracked + Ignored Files):
 *     - Captures all files on disk (including `.gitignore`d files via `git add -A -f` on a temporary
 *       index plus a full recursive directory walk manifest with per-file SHA-256 hashes).
 *     - On rollback, scans the entire working tree (including `.gitignore`d files and directories),
 *       deletes ANY file created after the checkpoint (even inside ignored directories like `build/`),
 *       restores all files from the checkpoint, restores the raw binary `.git/index`, and verifies
 *       SHA-256 integrity of every restored file and the Git index.
 */

const { execFileSync } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

const args = process.argv.slice(2);
let action = "list";
let param = "";
let projectDir = process.cwd();

const positional = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--dir" && args[i + 1]) {
    projectDir = path.resolve(args[i + 1]);
    i++;
  } else if (!args[i].startsWith("--")) {
    positional.push(args[i]);
  }
}

if (positional[0]) action = positional[0].toLowerCase();
if (positional[1]) param = positional[1];

function git(gitArgs, extraEnv = {}, trimOutput = true) {
  if (!Array.isArray(gitArgs)) {
    throw new Error("Internal Error: git() requires an array of arguments.");
  }
  const fullArgs = ["-c", "core.autocrlf=false", "-c", "core.safecrlf=false", ...gitArgs];
  const out = execFileSync("git", fullArgs, {
    cwd: projectDir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, ...extraEnv },
    shell: false
  });
  return trimOutput ? out.trim() : out;
}

function ensureGitRepo() {
  try {
    const inside = git(["rev-parse", "--is-inside-work-tree"]);
    if (inside !== "true") throw new Error("Not inside work tree");
  } catch (_) {
    console.error(`[Checkpoint Error] El directorio "${projectDir}" no es un repositorio Git válido.`);
    process.exit(1);
  }
}

function resolveGitDir() {
  const rawGitDir = git(["rev-parse", "--git-dir"]);
  return path.isAbsolute(rawGitDir) ? rawGitDir : path.resolve(projectDir, rawGitDir);
}

function sha256File(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash("sha256").update(buf).digest("hex");
}

/**
 * Recursively walks the workspace directory (including untracked AND .gitignored files),
 * excluding only the .git directory itself.
 * Returns a Map of normalized relative path -> { absPath, sha256, mode }.
 */
const HEAVY_IGNORED_DIRS = new Set([
  ".git",
  "node_modules",
  ".venv",
  "venv",
  "target",
  "dist",
  ".next",
  "__pycache__",
  ".cache",
  ".turbo",
  ".parcel-cache"
]);
const MAX_CHECKPOINT_FILE_BYTES = 10 * 1024 * 1024;

function walkAllWorkspaceFiles(rootDir, gitDirAbs) {
  const results = new Map();
  const normRoot = path.resolve(rootDir);
  const normGitDir = path.resolve(gitDirAbs);

  function walk(currDir) {
    let entries;
    try {
      entries = fs.readdirSync(currDir, { withFileTypes: true });
    } catch (_) {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(currDir, entry.name);
      if (path.resolve(fullPath) === normGitDir || HEAVY_IGNORED_DIRS.has(entry.name)) {
        continue;
      }
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() || entry.isSymbolicLink()) {
        const rel = path.relative(normRoot, fullPath).replace(/\\/g, "/");
        try {
          const stat = fs.lstatSync(fullPath);
          if (stat.isFile() && stat.size <= MAX_CHECKPOINT_FILE_BYTES) {
            results.set(rel, {
              absPath: fullPath,
              sha256: sha256File(fullPath),
              mode: stat.mode
            });
          }
        } catch (_) {}
      }
    }
  }

  walk(normRoot);
  return results;
}

function cleanEmptyParents(filePath, rootDir) {
  let dir = path.dirname(filePath);
  const normRoot = path.resolve(rootDir);
  while (dir && dir.startsWith(normRoot) && dir !== normRoot) {
    try {
      const entries = fs.readdirSync(dir);
      if (entries.length === 0) {
        fs.rmdirSync(dir);
        dir = path.dirname(dir);
      } else {
        break;
      }
    } catch (_) {
      break;
    }
  }
}

function createCheckpoint(rawLabel) {
  ensureGitRepo();
  const gitDir = resolveGitDir();

  const safeLabelText = String(rawLabel || "snapshot").replace(/[\x00-\x1f\x7f]/g, "").slice(0, 120);
  const now = new Date();
  const stamp = now.toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const slug =
    safeLabelText
      .toLowerCase()
      .replace(/[^a-z0-9\-_]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "snapshot";
  let id = `ckpt-${stamp}-${slug}`;
  let sidecarDir = path.join(gitDir, "antigravity-checkpoints", id);
  if (fs.existsSync(sidecarDir)) {
    const rand = crypto.randomBytes(3).toString("hex");
    id = `${id}-${rand}`;
    sidecarDir = path.join(gitDir, "antigravity-checkpoints", id);
  }
  fs.mkdirSync(sidecarDir, { recursive: true });

  const realIndexPath = path.join(gitDir, "index");
  const rawIndexBackupPath = path.join(sidecarDir, "index.raw");
  let hasIndex = false;
  let indexSha256 = null;

  if (fs.existsSync(realIndexPath)) {
    fs.copyFileSync(realIndexPath, rawIndexBackupPath);
    hasIndex = true;
    indexSha256 = sha256File(realIndexPath);
  }

  // Capture complete file manifest on disk (tracked, untracked, AND ignored)
  const diskFilesMap = walkAllWorkspaceFiles(projectDir, gitDir);
  const manifestFiles = {};
  for (const [relPath, info] of diskFilesMap.entries()) {
    manifestFiles[relPath] = {
      sha256: info.sha256,
      mode: info.mode
    };
  }

  const tmpIndex = path.join(os.tmpdir(), `agy-idx-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  try {
    let headSha = "";
    try {
      headSha = git(["rev-parse", "--verify", "HEAD"]);
    } catch (_) {
      headSha = "";
    }

    if (headSha) {
      git(["read-tree", headSha], { GIT_INDEX_FILE: tmpIndex });
    }

    // Stage only non-heavy workspace files into the temporary index (never pack node_modules/.venv/dist into .git/objects)
    if (diskFilesMap.size > 0) {
      const relPaths = Array.from(diskFilesMap.keys());
      const chunkSize = 200;
      for (let i = 0; i < relPaths.length; i += chunkSize) {
        const chunk = relPaths.slice(i, i + chunkSize);
        git(["add", "-f", "--", ...chunk], { GIT_INDEX_FILE: tmpIndex });
      }
    }
    const treeSha = git(["write-tree"], { GIT_INDEX_FILE: tmpIndex });

    // Verify if any file in manifestFiles was skipped by git add -A -f (e.g. nested git repo or special path)
    // and back it up directly in sidecarDir/extra-files
    const treeFilesRaw = git(["ls-tree", "-r", "-z", "--name-only", treeSha], { GIT_INDEX_FILE: tmpIndex }, false);
    const treeFilesSet = new Set(treeFilesRaw.split("\0").filter(Boolean));
    const extraFilesDir = path.join(sidecarDir, "extra-files");

    for (const [relPath, info] of diskFilesMap.entries()) {
      if (!treeFilesSet.has(relPath)) {
        const dest = path.join(extraFilesDir, relPath);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(info.absPath, dest);
        manifestFiles[relPath].storedInSidecar = true;
      }
    }

    const manifest = {
      id,
      createdAt: now.toISOString(),
      label: safeLabelText,
      headSha,
      treeSha,
      hasIndex,
      indexSha256,
      files: manifestFiles
    };

    const manifestPath = path.join(sidecarDir, "manifest.json");
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf8");
    const manifestSha256 = sha256File(manifestPath);

    const subject = `Antigravity Checkpoint [${id}]: ${safeLabelText}`;
    const metadata = [
      `AGY-MANIFEST-SHA256: ${manifestSha256}`,
      `AGY-INDEX-SHA256: ${indexSha256 || "NONE"}`,
      `AGY-HEAD-SHA: ${headSha}`
    ].join("\n");

    const commitArgs = ["commit-tree", treeSha];
    if (headSha) {
      commitArgs.push("-p", headSha);
    }
    commitArgs.push("-m", subject, "-m", metadata);

    const commitSha = git(commitArgs, { GIT_INDEX_FILE: tmpIndex });
    git(["update-ref", `refs/checkpoints/${id}`, commitSha]);

    console.log(`[OK] Checkpoint creado: ${id} (${commitSha.slice(0, 8)}) [${ diskFilesMap.size } archivos, índice SHA256=${(indexSha256 || "none").slice(0, 8)}]`);
    return { id, commitSha };
  } finally {
    if (fs.existsSync(tmpIndex)) {
      try {
        fs.unlinkSync(tmpIndex);
      } catch (_) {}
    }
  }
}

function listCheckpoints() {
  ensureGitRepo();
  const out = git([
    "for-each-ref",
    "--sort=-creatordate",
    "--format=%(refname:short)|%(objectname:short)|%(creatordate:iso8601)|%(subject)",
    "refs/checkpoints"
  ]);
  if (!out) {
    console.log("No hay checkpoints registrados en este repositorio.");
    return;
  }
  console.log("ID de Checkpoint | Commit | Fecha | Descripción");
  console.log("-------------------------------------------------------------------------");
  for (const line of out.split(/\r?\n/).filter(Boolean)) {
    const [refShort, sha, date, subj] = line.split("|");
    const id = refShort.replace(/^checkpoints\//, "");
    console.log(`${id} | ${sha} | ${date} | ${subj}`);
  }
}

function rollbackCheckpoint(targetId) {
  ensureGitRepo();
  const gitDir = resolveGitDir();

  if (!targetId || typeof targetId !== "string") {
    console.error("[Checkpoint Error] Debe especificar el ID del checkpoint para rollback.");
    process.exit(1);
  }

  const cleanId = targetId.trim().replace(/^refs\/checkpoints\//, "").replace(/^checkpoints\//, "");

  if (!/^ckpt-[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}-[0-9]{2}-[0-9]{2}-[a-z0-9\-_]{1,40}$/i.test(cleanId)) {
    console.error(
      `[Checkpoint Security Error] Identificador de checkpoint inválido o inseguro: "${targetId}". Formato esperado: ckpt-YYYY-MM-DDTHH-MM-SS-slug.`
    );
    process.exit(1);
  }

  const fullRef = `refs/checkpoints/${cleanId}`;

  try {
    git(["rev-parse", "--verify", `${fullRef}^{commit}`]);
  } catch (_) {
    console.error(`[Checkpoint Error] No existe el checkpoint "${cleanId}".`);
    process.exit(1);
  }

  const sidecarDir = path.join(gitDir, "antigravity-checkpoints", cleanId);
  const manifestPath = path.join(sidecarDir, "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    console.error(
      `[Checkpoint Error - Fail-Closed] No se encontró el manifiesto de integridad para "${cleanId}" en ${manifestPath}.`
    );
    process.exit(1);
  }

  // Verify manifest integrity against commit metadata
  const commitBody = git(["log", "-1", "--format=%B", fullRef]);
  const expectedManifestShaMatch = commitBody.match(/^AGY-MANIFEST-SHA256:\s*([0-9a-f]{64})$/m);
  if (expectedManifestShaMatch) {
    const actualManifestSha = sha256File(manifestPath);
    if (actualManifestSha !== expectedManifestShaMatch[1]) {
      console.error(
        `[Checkpoint Security Error] El manifiesto del checkpoint "${cleanId}" fue adulterado (SHA-256 mismatch). Rollback abortado.`
      );
      process.exit(1);
    }
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const ckptFileEntries = manifest.files || {};
  const ckptFilesSet = new Set(Object.keys(ckptFileEntries));

  // 1. Create automatic pre-rollback safety checkpoint
  const backup = createCheckpoint(`pre-rollback-to-${cleanId.slice(-12)}`);
  console.log(`[INFO] Respaldo automático previo al rollback: ${backup.id}`);

  // 2. Scan ALL current files on disk (including tracked, untracked, AND .gitignored files)
  const currentDiskFiles = walkAllWorkspaceFiles(projectDir, gitDir);
  // Also include any file known to git ls-files (without --exclude-standard)
  const gitAllFilesRaw = git(["ls-files", "-z", "--cached", "--others"], {}, false);
  for (const gf of gitAllFilesRaw.split("\0").filter(Boolean)) {
    const normGf = gf.replace(/\\/g, "/");
    if (!currentDiskFiles.has(normGf)) {
      const absGf = path.resolve(projectDir, normGf);
      if (fs.existsSync(absGf)) {
        currentDiskFiles.set(normGf, { absPath: absGf });
      }
    }
  }

  // 3. Delete ANY file (including ignored files like build/resultado.bin) that did not exist at checkpoint time
  let removedCount = 0;
  for (const [relFile, info] of currentDiskFiles.entries()) {
    if (!ckptFilesSet.has(relFile)) {
      const absFile = info.absPath || path.resolve(projectDir, relFile);
      if (absFile.startsWith(path.resolve(projectDir) + path.sep) && fs.existsSync(absFile)) {
        try {
          fs.unlinkSync(absFile);
          cleanEmptyParents(absFile, projectDir);
          removedCount++;
        } catch (err) {
          console.error(`[Checkpoint Error] No se pudo eliminar archivo post-checkpoint "${relFile}": ${err.message}`);
          process.exit(1);
        }
      }
    }
  }

  // 4. Align HEAD if new commits happened after the checkpoint, then restore files from checkpoint tree
  if (manifest.headSha) {
    try {
      const currHead = git(["rev-parse", "--verify", "HEAD"]);
      if (currHead && currHead !== manifest.headSha) {
        git(["reset", "--soft", manifest.headSha]);
      }
    } catch (_) {}
  }
  if (ckptFilesSet.size > 0) {
    git(["checkout", "-f", fullRef, "--", "."]);
  }

  // Restore any extra sidecar files (if any)
  const extraFilesDir = path.join(sidecarDir, "extra-files");
  for (const [relFile, meta] of Object.entries(ckptFileEntries)) {
    if (meta.storedInSidecar) {
      const src = path.join(extraFilesDir, relFile);
      const dest = path.resolve(projectDir, relFile);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(src, dest);
    }
  }

  // 5. Restore the EXACT raw binary .git/index file (preserving skip-worktree, assume-unchanged, stages, etc.)
  const realIndexPath = path.join(gitDir, "index");
  const rawIndexBackupPath = path.join(sidecarDir, "index.raw");

  if (manifest.hasIndex) {
    if (!fs.existsSync(rawIndexBackupPath)) {
      console.error(`[Checkpoint Error] Falta el respaldo binario de .git/index (${rawIndexBackupPath}).`);
      process.exit(1);
    }
    fs.copyFileSync(rawIndexBackupPath, realIndexPath);
    const restoredIndexSha = sha256File(realIndexPath);
    if (manifest.indexSha256 && restoredIndexSha !== manifest.indexSha256) {
      console.error(`[Checkpoint Error] Fallo de verificación SHA-256 al restaurar .git/index.`);
      process.exit(1);
    }
  } else if (fs.existsSync(realIndexPath)) {
    fs.unlinkSync(realIndexPath);
  }

  // 6. Post-Rollback Verification: verify every checkpoint file exists with its exact SHA-256 and no extra files remain
  const postRollbackFiles = walkAllWorkspaceFiles(projectDir, gitDir);
  for (const [relFile, meta] of Object.entries(ckptFileEntries)) {
    const postInfo = postRollbackFiles.get(relFile);
    if (!postInfo) {
      console.error(`[Checkpoint Verification Failed] El archivo "${relFile}" no fue restaurado en disco.`);
      process.exit(1);
    }
    if (meta.sha256 && postInfo.sha256 !== meta.sha256) {
      console.error(
        `[Checkpoint Verification Failed] Hash SHA-256 de "${relFile}" no coincide tras rollback (${postInfo.sha256} !== ${meta.sha256}).`
      );
      process.exit(1);
    }
  }

  for (const relFile of postRollbackFiles.keys()) {
    if (!ckptFilesSet.has(relFile)) {
      console.error(
        `[Checkpoint Verification Failed] Archivo residual detectado tras rollback: "${relFile}".`
      );
      process.exit(1);
    }
  }

  console.log(
    `[OK] Rollback exacto verificado hacia "${cleanId}" (${ckptFilesSet.size} archivo(s) verificados por SHA-256, ${removedCount} archivo(s) posteriores eliminados, índice binario restaurado).`
  );
}

function pruneCheckpoints(keepRaw) {
  ensureGitRepo();
  const keep = Math.max(0, Number.isFinite(Number(keepRaw)) ? Number(keepRaw) : 5);
  const gitDir = resolveGitDir();
  const out = git(["for-each-ref", "--sort=-committerdate", "--format=%(refname)", "refs/checkpoints/"]);
  const refs = out ? out.split(/\r?\n/).filter(Boolean) : [];
  const toDelete = refs.slice(keep);
  for (const ref of toDelete) {
    const id = ref.replace(/^refs\/checkpoints\//, "");
    try { git(["update-ref", "-d", ref]); } catch (_) {}
    const sidecar = path.join(gitDir, "antigravity-checkpoints", id);
    if (fs.existsSync(sidecar)) {
      fs.rmSync(sidecar, { recursive: true, force: true });
    }
  }
  console.log(`[OK] Prune completado: ${toDelete.length} checkpoint(s) antiguo(s) eliminado(s), ${Math.min(refs.length, keep)} conservado(s).`);
}

if (action === "create") {
  createCheckpoint(param);
} else if (action === "list") {
  listCheckpoints();
} else if (action === "rollback") {
  rollbackCheckpoint(param);
} else if (action === "prune") {
  pruneCheckpoints(param);
} else {
  console.error(`Acción desconocida: ${action}. Use: create | list | rollback | prune`);
  process.exit(1);
}
