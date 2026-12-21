#!/usr/bin/env node
/**
 * install.cjs - Cross-Platform Installer & Certifier for IA Factory v5.2.0 (Lean Deterministic Core)
 */
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const force = process.argv.includes("--force") || process.argv.includes("-Force");
const skipTests = process.argv.includes("--skip-tests");

const pkgDir = __dirname;
const versionCfg = JSON.parse(fs.readFileSync(path.join(pkgDir, "version.json"), "utf8"));
const geminiHome = path.join(os.homedir(), ".gemini");
const configDir = path.join(geminiHome, "config");
const scriptsDest = path.join(configDir, "scripts");
const skillsDest = path.join(configDir, "skills");
const mcpDest = path.join(configDir, "mcp");
const componentsDest = path.join(geminiHome, "components");
const preferencesDest = path.join(geminiHome, "preferences");

function copyRecursive(src, dest, overwrite = true) {
  if (!fs.existsSync(src)) return { copied: 0, skipped: 0 };
  fs.mkdirSync(dest, { recursive: true });
  let copied = 0;
  let skipped = 0;
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name);
    const d = path.join(dest, ent.name);
    if (ent.isDirectory()) {
      const sub = copyRecursive(s, d, overwrite);
      copied += sub.copied;
      skipped += sub.skipped;
    } else if (!overwrite && fs.existsSync(d)) {
      skipped++;
    } else {
      fs.copyFileSync(s, d);
      copied++;
    }
  }
  return { copied, skipped };
}

console.log("====================================================================");
console.log(`   INSTALACION IA FACTORY v${versionCfg.version} (${versionCfg.codename})`);
console.log("====================================================================");

[scriptsDest, skillsDest, preferencesDest].forEach((d) => fs.mkdirSync(d, { recursive: true }));

// 1. Copiar version.json y scripts
fs.copyFileSync(path.join(pkgDir, "version.json"), path.join(configDir, "version.json"));
fs.copyFileSync(path.join(pkgDir, "version.json"), path.join(scriptsDest, "version.json"));
for (const f of fs.readdirSync(path.join(pkgDir, "scripts"))) {
  if (f.endsWith(".cjs") || f.endsWith(".ps1")) {
    fs.copyFileSync(path.join(pkgDir, "scripts", f), path.join(scriptsDest, f));
  }
}
console.log("  [OK] Scripts v" + versionCfg.version + " instalados en ~/.gemini/config/scripts/");

// 2. Generar hooks.json con rutas dinámicas del usuario actual (incluyendo search tools y free-worker MCP)
const preGuardAbs = path.join(scriptsDest, "pre-tool-guard.cjs").replace(/\\/g, "/");
const stopGuardAbs = path.join(scriptsDest, "stop-gate-guard.cjs").replace(/\\/g, "/");
const hooksJsonPath = path.join(configDir, "hooks.json");

let mergedHooks = {};
if (fs.existsSync(hooksJsonPath) && !force) {
  fs.copyFileSync(hooksJsonPath, hooksJsonPath + ".bak");
  try {
    mergedHooks = JSON.parse(fs.readFileSync(hooksJsonPath, "utf8").replace(/^\uFEFF/, ""));
  } catch (_) {
    mergedHooks = {};
  }
}

mergedHooks["antigravity-safety-and-scope-guard"] = {
  enabled: true,
  PreToolUse: [
    {
      matcher:
        "read_file|view_file|grep_search|find_by_name|list_dir|run_command|write_file|edit_file|write_to_file|replace_file_content|multi_replace_file_content|call_mcp_tool|offload_scrape_extract|offload_summarize_text|offload_draft_task|free_providers_status",
      hooks: [{ type: "command", command: `node "${preGuardAbs}"`, timeout: 180 }]
    }
  ]
};
mergedHooks["antigravity-stop-verification-gate"] = {
  enabled: true,
  Stop: [{ type: "command", command: `node "${stopGuardAbs}"`, timeout: 120 }]
};

fs.writeFileSync(hooksJsonPath, JSON.stringify(mergedHooks, null, 2) + "\n", "utf8");
console.log("  [OK] hooks.json configurado (UTF-8 sin BOM, con cobertura MCP y search tools).");

// 3. Reglas globales delgadas GEMINI.md + Perfiles de Preferencias por Stack
const geminiDest = path.join(geminiHome, "GEMINI.md");
const geminiSrc = path.join(pkgDir, "rules", "GEMINI.md");
if (fs.existsSync(geminiSrc)) {
  if (fs.existsSync(geminiDest)) fs.copyFileSync(geminiDest, geminiDest + ".bak");
  fs.copyFileSync(geminiSrc, geminiDest);
  console.log("  [OK] Reglas globales delgadas instaladas en ~/.gemini/GEMINI.md");
}

if (fs.existsSync(path.join(pkgDir, "preferences"))) {
  const prefRes = copyRecursive(path.join(pkgDir, "preferences"), preferencesDest, force);
  console.log(
    `  [OK] Perfiles de preferencias en ~/.gemini/preferences/ (${prefRes.copied} copiado(s), ${prefRes.skipped} preservado(s) sin sobrescribir).`
  );
}

// 4. Skills y Bóveda de Componentes
copyRecursive(path.join(pkgDir, "skills"), skillsDest);
console.log("  [OK] Skills sincronizadas en ~/.gemini/config/skills/");

if (fs.existsSync(path.join(pkgDir, "components"))) {
  copyRecursive(path.join(pkgDir, "components"), componentsDest);
  console.log("  [OK] Bóveda de componentes sincronizada en ~/.gemini/components/");
}

// 5. MCP Nativo Free-Worker + Registro seguro en ~/.gemini/antigravity/mcp_config.json
if (fs.existsSync(path.join(pkgDir, "mcp"))) {
  copyRecursive(path.join(pkgDir, "mcp"), mcpDest);
  console.log("  [OK] MCP free-worker sincronizado en ~/.gemini/config/mcp/");
}

const antigravityDir = path.join(geminiHome, "antigravity");
const mcpConfigPath = path.join(antigravityDir, "mcp_config.json");
const freeWorkerAbs = path.join(mcpDest, "free-worker-mcp.cjs");
if (fs.existsSync(freeWorkerAbs)) {
  fs.mkdirSync(antigravityDir, { recursive: true });
  let mcpCfg = { mcpServers: {} };
  if (fs.existsSync(mcpConfigPath)) {
    fs.copyFileSync(mcpConfigPath, mcpConfigPath + ".bak");
    try {
      mcpCfg = JSON.parse(fs.readFileSync(mcpConfigPath, "utf8").replace(/^\uFEFF/, ""));
    } catch (_) {
      mcpCfg = { mcpServers: {} };
    }
  }
  if (!mcpCfg || typeof mcpCfg !== "object") mcpCfg = { mcpServers: {} };
  if (!mcpCfg.mcpServers || typeof mcpCfg.mcpServers !== "object") mcpCfg.mcpServers = {};
  mcpCfg.mcpServers["free-worker"] = {
    command: "node",
    args: [freeWorkerAbs],
    env: mcpCfg.mcpServers["free-worker"] && mcpCfg.mcpServers["free-worker"].env ? mcpCfg.mcpServers["free-worker"].env : {}
  };
  fs.writeFileSync(mcpConfigPath, JSON.stringify(mcpCfg, null, 2) + "\n", "utf8");
  console.log("  [OK] MCP 'free-worker' registrado en ~/.gemini/antigravity/mcp_config.json");
}

const gitSeguroInstaller = path.join(skillsDest, "git-seguro", "scripts", "instalar.cjs");
if (fs.existsSync(gitSeguroInstaller)) {
  try {
    execFileSync(process.execPath, [gitSeguroInstaller], { stdio: "ignore" });
    console.log("  [OK] Hooks base de git-seguro verificados.");
  } catch (_) {}
}

if (!skipTests) {
  console.log(`\nEjecutando Suite Adversarial v${versionCfg.version}...`);
  execFileSync(process.execPath, [path.join(scriptsDest, "test-ia-factory-adversarial.cjs")], { stdio: "inherit" });
  console.log(`\nEjecutando Suite de Arquitectura y Stack Gates v${versionCfg.version}...`);
  execFileSync(process.execPath, [path.join(scriptsDest, "test-arch-and-stack-gates.cjs")], { stdio: "inherit" });
  console.log(`\nEjecutando Suite de Certificación v${versionCfg.version}...`);
  execFileSync(process.execPath, [path.join(scriptsDest, "test-ia-factory.cjs")], { stdio: "inherit" });
  console.log(`\n[CERTIFICADO] IA Factory v${versionCfg.version} instalada y operativa al 100%.`);
}
