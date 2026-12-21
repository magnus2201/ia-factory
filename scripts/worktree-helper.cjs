#!/usr/bin/env node
/**
 * worktree-helper.cjs - Isolated Git Worktree Manager for Parallel Conversations (IA Factory v5.2.7)
 *
 * Prevents parallel conversations on the same repository from overwriting each other's
 * uncommitted changes or switching HEAD underneath each other.
 *
 * Usage:
 *   node "~/.gemini/config/scripts/worktree-helper.cjs" start <slug> [--dir <repo>] [--base dev]
 *   node "~/.gemini/config/scripts/worktree-helper.cjs" list [--dir <repo>]
 *   node "~/.gemini/config/scripts/worktree-helper.cjs" finish [--dir <worktree>]
 */
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const argv = process.argv.slice(2);
const action = (argv[0] || "list").toLowerCase();
const getArg = (flag, fallback = "") => {
  const idx = argv.indexOf(flag);
  return idx !== -1 && argv[idx + 1] ? argv[idx + 1] : fallback;
};

const targetDir = path.resolve(getArg("--dir", process.cwd()));

function git(args, cwd = targetDir) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"]
  }).trim();
}

function safeSlug(raw) {
  return String(raw || "task")
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "task";
}

function resolveBaseRef(repoRoot, requestedBase) {
  const candidates = requestedBase
    ? [`origin/${requestedBase}`, requestedBase]
    : ["origin/dev", "dev", "origin/main", "main", "HEAD"];
  for (const ref of candidates) {
    try {
      git(["rev-parse", "--verify", ref], repoRoot);
      return ref;
    } catch (_) {}
  }
  return "HEAD";
}

if (action === "list") {
  console.log(git(["worktree", "list"]));
  process.exit(0);
}

if (action === "start") {
  const rawSlug = argv[1] && !argv[1].startsWith("--") ? argv[1] : `conv-${Date.now().toString(36)}`;
  const slug = safeSlug(rawSlug);
  const baseArg = getArg("--base", "dev");

  const commonGitDir = path.resolve(targetDir, git(["rev-parse", "--git-common-dir"]));
  const mainRoot = path.dirname(commonGitDir);
  const repoName = path.basename(mainRoot);
  const branchName = `feature/${slug}`;
  const wtDir = path.join(path.dirname(mainRoot), `${repoName}-wt-${slug}`);

  if (fs.existsSync(wtDir)) {
    console.log(`[OK] Worktree existente listo: ${wtDir}`);
    process.exit(0);
  }

  try { git(["fetch", "origin", baseArg], mainRoot); } catch (_) {}
  const baseRef = resolveBaseRef(mainRoot, baseArg);

  let branchExists = false;
  try {
    git(["rev-parse", "--verify", branchName], mainRoot);
    branchExists = true;
  } catch (_) {}

  if (branchExists) {
    git(["worktree", "add", wtDir, branchName], mainRoot);
  } else {
    git(["worktree", "add", "-b", branchName, wtDir, baseRef], mainRoot);
  }

  // Share node_modules via junction/symlink if present in mainRoot so no reinstall is needed
  const srcNm = path.join(mainRoot, "node_modules");
  const dstNm = path.join(wtDir, "node_modules");
  if (fs.existsSync(srcNm) && !fs.existsSync(dstNm)) {
    try {
      fs.symlinkSync(srcNm, dstNm, process.platform === "win32" ? "junction" : "dir");
      console.log(`  [OK] node_modules enlazado por junction/symlink sin reinstalar.`);
    } catch (_) {}
  }

  console.log(`[OK] Worktree aislado creado:`);
  console.log(`  Ruta: ${wtDir}`);
  console.log(`  Rama: ${branchName} (base: ${baseRef})`);
  process.exit(0);
}

if (action === "finish") {
  const topLevel = git(["rev-parse", "--show-toplevel"]);
  const commonGitDir = path.resolve(topLevel, git(["rev-parse", "--git-common-dir"], topLevel));
  const mainRoot = path.dirname(commonGitDir);

  if (path.resolve(topLevel) === path.resolve(mainRoot)) {
    console.error("[FAIL] No estás dentro de un worktree secundario; no se elimina el repositorio principal.");
    process.exit(1);
  }

  const dirty = git(["status", "--porcelain"], topLevel);
  if (dirty) {
    console.error("[FAIL] El worktree aún tiene cambios sin commitear. Commiteá y mergeá antes de eliminarlo.");
    process.exit(1);
  }

  // Remove node_modules junction first so `git worktree remove` never tries to unlink inside it
  const dstNm = path.join(topLevel, "node_modules");
  try {
    if (fs.lstatSync(dstNm).isSymbolicLink()) {
      fs.unlinkSync(dstNm);
    }
  } catch (_) {}

  try { process.chdir(mainRoot); } catch (_) {}
  git(["worktree", "remove", topLevel], mainRoot);
  console.log(`[OK] Worktree eliminado limpiamente: ${topLevel}`);
  process.exit(0);
}

console.error(`Uso: worktree-helper.cjs <start <slug>|list|finish> [--dir <ruta>] [--base dev]`);
process.exit(1);
