/**
 * ephemeral-state.cjs - Single Source of Truth for IA Factory Ephemeral Files
 *
 * Ensures generated receipts, locks, logs, and local demo folders are:
 *   1. Idempotently merged into existing or new `.gitignore` files by `init-project-memory.cjs`.
 *   2. Deterministically blocked from staging/commits by `verify-gate.cjs` (`[EPHEMERAL-STATE-COMMITTED]`).
 */
const fs = require("fs");
const path = require("path");

const EPHEMERAL_GITIGNORE_LINES = [
  ".demo-local/",
  "local-demo/",
  ".verify-audit-receipt.json",
  ".verify-qa-receipt.json",
  ".verify-e2e-receipt.json",
  ".verify-android-receipt.json",
  "docs/.verify-*-receipt.json",
  "docs/GATE_BLOCKED.lock",
  "docs/GATE_STRICT_PENDING.lock",
  "docs/GATE_AUDIT.log"
];

const BASE_GITIGNORE_LINES = [
  "node_modules/",
  ".venv/",
  "venv/",
  "dist/",
  "build/",
  ".next/",
  ".env",
  ".env.*",
  "!.env.example",
  "*.pem",
  "*.key",
  ...EPHEMERAL_GITIGNORE_LINES
];

const EPHEMERAL_FILE_PATTERNS = [
  /(?:^|\/)\.verify-(?:audit|qa|e2e|android|[a-z0-9-]+)-receipt\.json$/i,
  /(?:^|\/)docs\/GATE_(?:BLOCKED|STRICT_PENDING)\.lock$/i,
  /(?:^|\/)docs\/GATE_AUDIT\.log$/i
];

function isEphemeralFactoryFile(relPath) {
  const norm = String(relPath || "").replace(/\\/g, "/");
  return EPHEMERAL_FILE_PATTERNS.some((re) => re.test(norm));
}

/**
 * Idempotently appends missing IA Factory ephemeral-state entries to `.gitignore`.
 * Never overwrites existing user entries.
 * Returns `{ created: boolean, added: string[] }`.
 */
function ensureGitignoreHasEphemeralEntries(projectDir) {
  const giPath = path.join(projectDir, ".gitignore");
  if (!fs.existsSync(giPath)) {
    fs.writeFileSync(giPath, BASE_GITIGNORE_LINES.join("\n") + "\n", "utf8");
    return { created: true, added: [...BASE_GITIGNORE_LINES] };
  }

  const raw = fs.readFileSync(giPath, "utf8");
  const existingLines = new Set(
    raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#"))
  );

  const missing = EPHEMERAL_GITIGNORE_LINES.filter((entry) => !existingLines.has(entry));
  if (missing.length === 0) {
    return { created: false, added: [] };
  }

  const needsLeadingNewline = raw.length > 0 && !raw.endsWith("\n");
  const block = `${needsLeadingNewline ? "\n" : ""}\n# IA Factory ephemeral state (never commit)\n${missing.join("\n")}\n`;
  fs.writeFileSync(giPath, raw + block, "utf8");
  return { created: false, added: missing };
}

module.exports = {
  EPHEMERAL_GITIGNORE_LINES,
  BASE_GITIGNORE_LINES,
  isEphemeralFactoryFile,
  ensureGitignoreHasEphemeralEntries
};
