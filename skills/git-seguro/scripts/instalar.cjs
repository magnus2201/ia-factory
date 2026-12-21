#!/usr/bin/env node
// Installs git-seguro hooks for the current user (without overwriting GEMINI.md with stale policies):
//   1. copies this skill to ~/.gemini/config/skills/git-seguro
//   2. sets `git config --global core.hooksPath` to the skill's hooks folder
// Usage:  node instalar.cjs            install or update
//         node instalar.cjs --desinstalar
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const HOME = os.homedir();
const SRC = path.resolve(__dirname, "..");
const DEST = path.join(HOME, ".gemini", "config", "skills", "git-seguro");
const HOOKS = path.join(DEST, "hooks").split(path.sep).join("/");

const git = (...args) => {
  try {
    return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
};

function uninstall() {
  if (git("config", "--global", "core.hooksPath") === HOOKS) {
    execFileSync("git", ["config", "--global", "--unset", "core.hooksPath"]);
    console.log("- hooks globales desactivados");
  }
  fs.rmSync(DEST, { recursive: true, force: true });
  console.log(`- skill borrada de ${DEST}`);
  console.log("git-seguro desinstalado.");
}

function install() {
  if (!git("--version")) {
    console.error("No encuentro git. Instalalo desde https://git-scm.com y volvé a correr esto.");
    process.exit(1);
  }

  const current = git("config", "--global", "core.hooksPath");
  if (current && current !== HOOKS) {
    console.error(`git ya usa otros hooks globales (core.hooksPath = ${current}).`);
    process.exit(1);
  }

  if (path.resolve(SRC) !== path.resolve(DEST)) {
    fs.rmSync(DEST, { recursive: true, force: true });
    fs.cpSync(SRC, DEST, { recursive: true });
  }
  for (const rel of ["hooks/pre-commit", "hooks/pre-push", "hooks/lib/scan-secrets.sh"]) {
    const file = path.join(DEST, rel);
    if (fs.existsSync(file)) {
      fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n"));
      try { fs.chmodSync(file, 0o755); } catch {}
    }
  }
  console.log(`- skill instalada en ${DEST}`);

  execFileSync("git", ["config", "--global", "core.hooksPath", HOOKS]);
  console.log(`- hooks activados para todos los repos (core.hooksPath = ${HOOKS})`);
}

process.argv.includes("--desinstalar") ? uninstall() : install();
