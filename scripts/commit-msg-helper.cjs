#!/usr/bin/env node
/**
 * commit-msg-helper.cjs - Deterministic-First Commit Message Extractor & Validator (IA Factory v5.1)
 *
 * Usage:
 *   node commit-msg-helper.cjs suggest [--dir <path>]
 *   node commit-msg-helper.cjs validate "<message>"
 */
const { execFileSync } = require("child_process");
const path = require("path");

const VALID_ACTIONS = [
  "Feat",
  "Fix",
  "Refactor",
  "Style",
  "Build",
  "Chore",
  "Docs",
  "Test",
  "Perf",
  "Revert"
];

const COMMIT_MSG_REGEX = new RegExp(
  `^\\[(${VALID_ACTIONS.join("|")})\\]\\([^)\\r\\n]+\\): [A-Z][^\\r\\n]*$`
);

function validateCommitMessage(msg) {
  const trimmed = String(msg || "").trim();
  const errors = [];
  if (!trimmed) {
    errors.push("Commit message is empty.");
    return { valid: false, errors, length: 0 };
  }
  if (trimmed.includes("\n")) {
    errors.push("Primary commit subject must be a single line.");
  }
  if (!COMMIT_MSG_REGEX.test(trimmed)) {
    errors.push(
      `Must match "[Action](Component): Imperative description" starting with a capital letter. Valid actions: ${VALID_ACTIONS.join(", ")}.`
    );
  }
  if (trimmed.endsWith(".")) {
    errors.push("Must not end with a trailing period.");
  }
  if (trimmed.length > 72) {
    errors.push(`Too long (${trimmed.length}/72 chars max).`);
  }
  return { valid: errors.length === 0, errors, length: trimmed.length, message: trimmed };
}

function runGit(args, cwd) {
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"]
    }).replace(/\r?\n$/, "");
  } catch (_) {
    return "";
  }
}

function inferActionAndComponent(files) {
  if (!files || files.length === 0) {
    return { action: "Chore", component: "*", areas: [] };
  }

  const areas = new Set();
  let hasTests = false;
  let hasDocs = false;
  let hasConfig = false;
  let hasStyle = false;
  let hasNewCode = false;
  let hasNew = false;

  for (const f of files) {
    const cleanPath = f.path.replace(/\\/g, "/");
    const isNew = f.status.startsWith("A") || f.status === "??";
    if (isNew) hasNew = true;
    const isTest = /(\.test\.|\.spec\.|__tests__|tests\/)/i.test(cleanPath);
    const isDoc = /\.(md|txt)$/i.test(cleanPath) || cleanPath.startsWith("docs/");
    const isCfg = /(package\.json|package-lock\.json|tsconfig|\.verify-gate\.json|\.eslintrc|vite\.config)/i.test(cleanPath);
    const isSty = /\.(css|scss|tokens\.css)$/i.test(cleanPath);
    if (isTest) hasTests = true;
    else if (isDoc) hasDocs = true;
    else if (isCfg) hasConfig = true;
    else if (isSty) hasStyle = true;
    else if (isNew) hasNewCode = true;

    const parts = cleanPath.split("/");
    if (parts.length === 1) {
      areas.add(parts[0]);
    } else if (parts[0] === "src" && parts.length >= 3) {
      areas.add(parts[1]);
    } else {
      areas.add(parts[0]);
    }
  }

  const areaList = Array.from(areas);
  const component =
    areaList.length === 1
      ? areaList[0].replace(/\.[^.]+$/, (ext) => (areaList[0].includes("package.json") ? ext : ""))
      : areaList.length > 3
      ? "*"
      : areaList.slice(0, 2).join(",");

  let action = "Feat";
  if (files.every((f) => /(\.test\.|\.spec\.|__tests__|tests\/)/i.test(f.path))) action = "Test";
  else if (files.every((f) => /\.(md|txt)$/i.test(f.path) || f.path.startsWith("docs/"))) action = "Docs";
  else if (files.every((f) => /\.(css|scss)$/i.test(f.path))) action = "Style";
  else if (files.every((f) => /(package\.json|lock|config|hooks\.json)/i.test(f.path))) action = "Chore";
  else if (hasNewCode || (hasNew && !hasTests && !hasDocs && !hasConfig)) action = "Feat";
  else if (hasStyle && areaList.length === 1) action = "Style";
  else action = "Fix";

  return { action, component: component || "*", areas: areaList };
}

function suggestCommitContext(cwd) {
  let raw = runGit(["diff", "--cached", "--name-status"], cwd);
  let source = "staged";
  if (!raw.trim()) {
    raw = runGit(["-c", "core.quotepath=false", "status", "--porcelain"], cwd);
    source = "working_tree";
  }

  const files = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = source === "staged" ? line.split(/\t+/) : [line.slice(0, 2).trim(), line.slice(3).trim()];
    if (parts.length >= 2) {
      let p = parts[parts.length - 1].replace(/^"|"$/g, "");
      if (p.includes(" -> ")) p = p.split(" -> ").pop().trim();
      files.push({ status: parts[0], path: p });
    }
  }

  const stat = runGit(
    source === "staged" ? ["diff", "--cached", "--shortstat"] : ["diff", "--shortstat"],
    cwd
  );
  const { action, component, areas } = inferActionAndComponent(files);
  return {
    source,
    fileCount: files.length,
    files: files.slice(0, 20),
    shortstat: stat || "no diff stats",
    suggestedAction: action,
    suggestedComponent: component,
    areas,
    template: `[${action}](${component}): <Imperative verb + specific change in English, <=72 chars, no period>`
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const cmd = args[0] || "suggest";
  if (cmd === "validate") {
    const msg = args.slice(1).join(" ");
    const res = validateCommitMessage(msg);
    console.log(JSON.stringify(res, null, 2));
    process.exit(res.valid ? 0 : 1);
  } else {
    let targetDir = process.cwd();
    const dirIdx = args.indexOf("--dir");
    if (dirIdx !== -1 && args[dirIdx + 1]) targetDir = path.resolve(args[dirIdx + 1]);
    const suggestion = suggestCommitContext(targetDir);
    console.log(JSON.stringify(suggestion, null, 2));
    process.exit(0);
  }
}

module.exports = {
  VALID_ACTIONS,
  COMMIT_MSG_REGEX,
  validateCommitMessage,
  suggestCommitContext
};
