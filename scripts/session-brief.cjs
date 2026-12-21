#!/usr/bin/env node
/**
 * session-brief.cjs - One-shot compact project brief (<=40 lines) to replace 6 upfront doc reads.
 */
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const args = process.argv.slice(2);
const dirIdx = args.indexOf("--dir");
const projectDir = path.resolve(dirIdx !== -1 && args[dirIdx + 1] ? args[dirIdx + 1] : process.cwd());

function git(gArgs) {
  try {
    return execFileSync("git", gArgs, {
      cwd: projectDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 5000,
      shell: false
    }).replace(/\r?\n$/, "");
  } catch (_) {
    return "";
  }
}

const name = path.basename(projectDir);
const branch = git(["rev-parse", "--abbrev-ref", "HEAD"]) || "(no-git)";
const statusLines = git(["-c", "core.quotepath=false", "status", "--short"]).split(/\r?\n/).filter(Boolean);
const recentCommits = git(["log", "-n", "3", "--oneline"]).split(/\r?\n/).filter(Boolean);

let scriptsSummary = "";
const pkgPath = path.join(projectDir, "package.json");
if (fs.existsSync(pkgPath)) {
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8").replace(/^\uFEFF/, ""));
    if (pkg.scripts) scriptsSummary = Object.keys(pkg.scripts).slice(0, 8).join(", ");
  } catch (_) {}
}

let activePrefs = [];
const agentsPath = path.join(projectDir, "AGENTS.md");
if (fs.existsSync(agentsPath)) {
  const txt = fs.readFileSync(agentsPath, "utf8");
  const matches = txt.match(/~\/\.gemini\/preferences\/[a-z0-9\-]+\.md/gi) || [];
  activePrefs = Array.from(new Set(matches));
}

const statePath = path.join(projectDir, "docs", "STATE.md");
const hasStateFile = fs.existsSync(statePath);

let archSummaryLines = [];
const archIndexPath = path.join(projectDir, "docs", "ARCHITECTURE_INDEX.json");
const currentGitHead = git(["rev-parse", "HEAD"]);
const hasScannableDirs = ["src", "app", "pages", "lib", "api", "routes", "components", "demo"].some((d) =>
  fs.existsSync(path.join(projectDir, d))
);
if (hasScannableDirs) {
  let needsAutoRescan = !fs.existsSync(archIndexPath);
  if (!needsAutoRescan && currentGitHead) {
    try {
      const existingArch = JSON.parse(fs.readFileSync(archIndexPath, "utf8").replace(/^\uFEFF/, ""));
      if (!existingArch.gitHead || existingArch.gitHead !== currentGitHead || existingArch.schemaVersion < 3) {
        needsAutoRescan = true;
      }
    } catch (_) {
      needsAutoRescan = true;
    }
  }
  if (needsAutoRescan) {
    try {
      const { scanProjectArchitecture } = require(path.join(__dirname, "scan-project-arch.cjs"));
      scanProjectArchitecture(projectDir, { dryRun: false, writeDocs: true });
    } catch (_) {}
  }
}
let demoGateCfg = null;
const gateCfgPath = path.join(projectDir, ".verify-gate.json");
if (fs.existsSync(gateCfgPath)) {
  try {
    const g = JSON.parse(fs.readFileSync(gateCfgPath, "utf8").replace(/^\uFEFF/, ""));
    if (g && typeof g.demoMode === "object") demoGateCfg = g.demoMode;
  } catch (_) {}
}
if (fs.existsSync(archIndexPath)) {
  try {
    const arch = JSON.parse(fs.readFileSync(archIndexPath, "utf8").replace(/^\uFEFF/, ""));
    if (Array.isArray(arch.runtimes) && arch.runtimes.length > 0) {
      const cIds = Array.isArray(arch.runtimeConstraints) ? arch.runtimeConstraints.map((c) => c.id).join(", ") : "";
      archSummaryLines.push(`Runtime: ${arch.runtimes.join(", ")}${cIds ? ` | Constraints: ${cIds}` : ""}`);
    }
    if (Array.isArray(arch.layout) && arch.layout.length > 0) {
      archSummaryLines.push(`Arch layout: ${arch.layout.slice(0, 10).join(", ")}`);
    }
    if (Array.isArray(arch.existingDuplicates) && arch.existingDuplicates.length > 0) {
      archSummaryLines.push(`Existing collisions/dups: ${arch.existingDuplicates.length} (see docs/ARCHITECTURE.md)`);
    }
    if (Array.isArray(arch.demoAssets) && arch.demoAssets.length > 0) {
      const modeStr = demoGateCfg ? `enabled=${Boolean(demoGateCfg.enabled)} allowInMain=${Boolean(demoGateCfg.allowInMain)}` : "config=missing";
      archSummaryLines.push(
        `Demo: ${modeStr} | assets(${arch.demoAssets.length}): ${arch.demoAssets.slice(0, 4).join(", ")} | mountedInRouter=${Boolean(arch.demoMountedInRouter)}`
      );
    }
  } catch (_) {}
} else if (demoGateCfg && demoGateCfg.enabled) {
  archSummaryLines.push(`Demo: enabled=${Boolean(demoGateCfg.enabled)} allowInMain=${Boolean(demoGateCfg.allowInMain)} | (run scan-project-arch.cjs for inventory)`);
}

console.log(`=== SESSION BRIEF: ${name} (${branch}) ===`);
console.log(`Dir: ${projectDir}`);
if (scriptsSummary) console.log(`npm scripts: ${scriptsSummary}`);
if (activePrefs.length > 0) console.log(`Active preference profiles: ${activePrefs.join(", ")}`);
for (const al of archSummaryLines) console.log(al);
console.log(`Working tree (${statusLines.length} changes): ${statusLines.slice(0, 8).join(" | ") || "clean"}`);
if (recentCommits.length > 0) {
  console.log("Recent commits:");
  for (const c of recentCommits) console.log(`  - ${c}`);
}
if (hasStateFile) {
  const lines = fs.readFileSync(statePath, "utf8").split(/\r?\n/).filter((l) => l.trim()).slice(0, 18);
  console.log(`--- ${path.relative(projectDir, statePath)} ---`);
  for (const l of lines) console.log(l);
} else {
  console.log("State: (no docs/STATE.md yet — run init-project-memory.cjs)");
}
