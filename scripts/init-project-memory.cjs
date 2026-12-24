#!/usr/bin/env node
/**
 * init-project-memory.cjs - Cross-Platform Project Initializer (IA Factory v5.3.0)
 *
 * - Detects stack automatically (Web, 3D/WebGL, Supabase/Postgres, Python, Firmware, Rust, Go, Node).
 * - Creates Web files (docs/FEATURE_MAP.md, docs/tokens.css, docs/COMPONENTS.md) ONLY when Web is detected.
 * - Links ONLY matching stack preference profiles (~/.gemini/preferences/<stack>.md) in AGENTS.md.
 * - Automatically initializes Git (main + dev) and creates a PRIVATE GitHub repo via `gh repo create --private`
 *   when no git remote exists (unless `--local-only` or `AGY_SKIP_GH_CREATE=1` is passed).
 */
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const argv = process.argv.slice(2);
const getArg = (flag, fallback = "") => {
  const idx = argv.indexOf(flag);
  return idx !== -1 && argv[idx + 1] ? argv[idx + 1] : fallback;
};

const projectDir = path.resolve(getArg("--dir", process.cwd()));
const projectName = getArg("--name", path.basename(projectDir));
const level = (getArg("--level", "standard") || "standard").toLowerCase();
const skipGitHooks = argv.includes("--skip-git-hooks");
const localOnly = argv.includes("--local-only") || process.env.AGY_SKIP_GH_CREATE === "1";
const force = argv.includes("--force");
const withDemo = argv.includes("--with-demo");
const enableDemo = argv.includes("--enable-demo");
const allowDemoInMainFlag = argv.includes("--allow-demo-in-main");
const disallowDemoInMainFlag = argv.includes("--disallow-demo-in-main");
const rescanArch = argv.includes("--rescan");

if (!["basic", "standard", "strict"].includes(level)) {
  console.error(`[FAIL] Nivel inválido: "${level}". Use basic | standard | strict.`);
  process.exit(1);
}
if (!fs.existsSync(projectDir)) {
  console.error(`[FAIL] La ruta no existe: ${projectDir}`);
  process.exit(1);
}

function runBin(bin, args, cwd = projectDir) {
  try {
    const out = execFileSync(bin, args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 30000,
      shell: false
    });
    return { ok: true, out: (out || "").trim() };
  } catch (err) {
    return {
      ok: false,
      out: ((err.stdout || "") + "\n" + (err.stderr || "") + "\n" + (err.message || "")).trim()
    };
  }
}

function detectStacks(dir) {
  const stacks = {
    web: false,
    mobile: false,
    reactNative: false,
    threeD: false,
    supabase: false,
    python: false,
    firmware: false,
    rust: false,
    go: false,
    node: false,
    libs: []
  };

  const pkgPath = path.join(dir, "package.json");
  if (fs.existsSync(pkgPath)) {
    stacks.node = true;
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8").replace(/^\uFEFF/, ""));
      const deps = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies };
      const check = (list, key) => {
        for (const lib of list) {
          if (deps[lib]) {
            stacks[key] = true;
            stacks.libs.push(lib);
          }
        }
      };
      check(["react-native", "expo"], "reactNative");
      check(["react-native", "expo", "@capacitor/core", "@capacitor/android"], "mobile");
      const isPureRN = Boolean((deps["react-native"] || deps["expo"]) && !deps["vite"] && !deps["next"] && !deps["react-dom"]);
      if (!isPureRN) {
        check(["react", "next", "vite", "vue", "svelte", "@angular/core", "astro", "nuxt", "remix"], "web");
      }
      check(["three", "@types/three", "@react-three/fiber", "babylonjs", "@babylonjs/core", "playcanvas", "pixi.js"], "threeD");
      check(["@supabase/supabase-js", "@supabase/ssr", "pg", "postgres", "prisma", "drizzle-orm"], "supabase");
    } catch (_) {}
  }

  const appJsonPath = path.join(dir, "app.json");
  if (fs.existsSync(appJsonPath)) {
    try {
      const appCfg = JSON.parse(fs.readFileSync(appJsonPath, "utf8").replace(/^\uFEFF/, ""));
      if (appCfg && appCfg.expo) {
        stacks.mobile = true;
        stacks.reactNative = true;
      }
    } catch (_) {}
  }

  if (fs.existsSync(path.join(dir, "index.html")) || fs.existsSync(path.join(dir, "public", "index.html"))) {
    stacks.web = true;
  }
  if (fs.existsSync(path.join(dir, "supabase", "config.toml"))) {
    stacks.supabase = true;
  }
  if (fs.existsSync(path.join(dir, "pyproject.toml")) || fs.existsSync(path.join(dir, "requirements.txt"))) {
    stacks.python = true;
    const reqPath = path.join(dir, "requirements.txt");
    if (fs.existsSync(reqPath)) {
      const req = fs.readFileSync(reqPath, "utf8");
      if (/^(?:trimesh|open3d|pyvista|shapely)\b/mi.test(req)) stacks.threeD = true;
      if (/^(?:psycopg|psycopg2|asyncpg|sqlalchemy|supabase)\b/mi.test(req)) stacks.supabase = true;
    }
  }
  if (fs.existsSync(path.join(dir, "platformio.ini")) || fs.existsSync(path.join(dir, "sdkconfig"))) {
    stacks.firmware = true;
  } else if (fs.existsSync(path.join(dir, "CMakeLists.txt"))) {
    const cm = fs.readFileSync(path.join(dir, "CMakeLists.txt"), "utf8");
    if (/idf\.cmake|idf_component_register/i.test(cm)) stacks.firmware = true;
  }
  if (fs.existsSync(path.join(dir, "Cargo.toml"))) stacks.rust = true;
  if (fs.existsSync(path.join(dir, "go.mod"))) stacks.go = true;

  return stacks;
}

function writeIfMissing(filePath, content) {
  if (fs.existsSync(filePath) && !force) {
    console.log(`  [OMITIDO] ${path.relative(projectDir, filePath)} ya existe.`);
    return false;
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, "utf8");
  console.log(`  [OK] ${path.relative(projectDir, filePath)} creado.`);
  return true;
}

const stacks = detectStacks(projectDir);
const activeStackNames = [];
const prefLinks = [];
if (stacks.web) {
  activeStackNames.push("web");
  prefLinks.push("- Web/UI: `~/.gemini/preferences/web-ui.md`");
}
if (stacks.reactNative) {
  activeStackNames.push("mobile");
  prefLinks.push("- Mobile (React Native/Expo): `~/.gemini/preferences/mobile-rn.md`");
} else if (stacks.mobile) {
  activeStackNames.push("mobile");
}
if (stacks.threeD) {
  activeStackNames.push("3d-webgl");
  prefLinks.push("- 3D/WebGL: `~/.gemini/preferences/3d-webgl.md`");
}
if (stacks.supabase) {
  activeStackNames.push("supabase");
  prefLinks.push("- Supabase/Postgres: `~/.gemini/preferences/supabase.md`");
}
if (stacks.python) {
  activeStackNames.push("python");
  prefLinks.push("- Python: `~/.gemini/preferences/python.md`");
}
if (stacks.firmware) {
  activeStackNames.push("firmware");
  prefLinks.push("- Firmware: `~/.gemini/preferences/firmware.md`");
}
if (stacks.node && !stacks.web) activeStackNames.push("node");
if (stacks.rust) activeStackNames.push("rust");
if (stacks.go) activeStackNames.push("go");

console.log("============================================================");
console.log(`IA Factory v5.3.0 — Inicialización: ${projectName}`);
console.log(`Stacks detectados: ${activeStackNames.join(", ") || "genérico"} | Nivel Gate: ${level.toUpperCase()}`);
console.log("============================================================");

// 1. AGENTS.md (compacto, sin rutas locales absolutas)
const agentsMd = `# Proyecto: ${projectName}

- **Stacks detectados:** ${activeStackNames.join(", ") || "genérico"}
- **Gatekeeper:** \`node "~/.gemini/config/scripts/verify-gate.cjs"\`
- **Resumen rápido de sesión:** \`node "~/.gemini/config/scripts/session-brief.cjs"\`

## Perfiles de Preferencias Activos (cargar solo estos)
<!-- stack-directives:start -->
${prefLinks.length > 0 ? prefLinks.join("\n") : "- Ningún perfil de stack especializado activo (solo reglas base de `~/.gemini/GEMINI.md`)."}
<!-- stack-directives:end -->

## Memoria del Proyecto
- \`docs/STATE.md\`: Estado vivo, últimos cambios y próximo paso.
- \`docs/ARCHITECTURE.md\` y \`docs/ARCHITECTURE_INDEX.json\`: Arquitectura, runtime, restricciones y catálogo determinista de módulos (generado por \`scan-project-arch.cjs\`).
${stacks.web ? "- `docs/FEATURE_MAP.md`: Rutas, flujos críticos y selectores `data-testid`.\n- `docs/COMPONENTS.md`: Catálogo de componentes UI/servicios reutilizables.\n" : stacks.reactNative ? "- `docs/COMPONENTS.md`: Catálogo de componentes UI/servicios reutilizables.\n" : ""}- \`docs/DECISIONS.md\`: Decisiones técnicas aprobadas (crear solo cuando haya decisiones formales).
`;
writeIfMissing(path.join(projectDir, "AGENTS.md"), agentsMd);

// 2. docs/STATE.md (archivo único unificado; migra legacy docs/PROJECT_STATE.md si existe)
const stateMdPath = path.join(projectDir, "docs", "STATE.md");
const legacyProjectStatePath = path.join(projectDir, "docs", "PROJECT_STATE.md");
if (!fs.existsSync(stateMdPath) && fs.existsSync(legacyProjectStatePath)) {
  fs.renameSync(legacyProjectStatePath, stateMdPath);
  console.log("  [MIGRATED] docs/PROJECT_STATE.md -> docs/STATE.md (archivo único de estado).");
}
const today = new Date().toISOString().slice(0, 10);
const stateMd = `# Estado Vivo: ${projectName}

Última actualización: ${today}

## Estado Actual
Proyecto inicializado con IA Factory v5.3.0 (stacks: ${activeStackNames.join(", ") || "genérico"}).

## Últimos Cambios
- Inicialización de memoria mínima (\`AGENTS.md\`, \`docs/STATE.md\`, \`.verify-gate.json\`).

## Próximo Paso
Definir o continuar la siguiente funcionalidad sobre una rama \`feature/*\` desde \`dev\`.
`;
writeIfMissing(stateMdPath, stateMd);

// Resolver valor efectivo de demoMode.allowInMain preservando el valor previo si no se pasa flag explícito
const verifyGatePath = path.join(projectDir, ".verify-gate.json");
let existingCfg = null;
if (fs.existsSync(verifyGatePath)) {
  try {
    existingCfg = JSON.parse(fs.readFileSync(verifyGatePath, "utf8").replace(/^\uFEFF/, ""));
  } catch (_) {
    existingCfg = null;
  }
}
const prevAllowDemoInMain = Boolean(
  existingCfg && existingCfg.demoMode && existingCfg.demoMode.allowInMain === true
);
const finalAllowDemoInMain = allowDemoInMainFlag
  ? true
  : disallowDemoInMainFlag
    ? false
    : prevAllowDemoInMain;

// 3. Archivos exclusivos de proyectos WEB (solo si stacks.web === true)
if (stacks.web) {
  writeIfMissing(
    path.join(projectDir, "docs", "FEATURE_MAP.md"),
    `# Mapa de Funcionalidades (Web / QA)\n\n| Feature / Pantalla | Ruta | Carpeta | Flujo Crítico | \`data-testid\` |\n| :--- | :--- | :--- | :--- | :--- |\n| Inicio | \`/\` | \`src/features/home/\` | Carga inicial | \`data-testid="app-header"\` |\n`
  );
  writeIfMissing(
    path.join(projectDir, "docs", "COMPONENTS.md"),
    `# Catálogo de Componentes (${projectName})\n\nConsultar aquí y en \`~/.gemini/components/COMPONENTS.md\` antes de crear componentes nuevos.\n`
  );
  writeIfMissing(
    path.join(projectDir, "docs", "tokens.css"),
    `:root {\n  --primary-light: #dbeafe;\n  --primary-base: #2563eb;\n  --primary-dark: #1e40af;\n  --primary-contrast: #ffffff;\n  --secondary-light: #f3f4f6;\n  --secondary-base: #6b7280;\n  --secondary-dark: #374151;\n  --secondary-contrast: #ffffff;\n  --surface-bg: #f8fafc;\n  --surface-card: #ffffff;\n  --text-main: #0f172a;\n  --text-muted: #64748b;\n  --border-base: #e2e8f0;\n}\n`
  );

  // Copiar primitivas React Motion obligatorias en proyectos React Web (nunca en RN puro)
  const pkgJsonPath = path.join(projectDir, "package.json");
  let isReactWebProj = false;
  if (fs.existsSync(pkgJsonPath)) {
    try {
      const p = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8").replace(/^\uFEFF/, ""));
      const d = { ...p.dependencies, ...p.devDependencies, ...p.peerDependencies };
      isReactWebProj = Boolean((d.react || d.next) && !stacks.reactNative);
    } catch (_) {}
  }
  if (isReactWebProj) {
    const motionSrcCandidates = [
      path.join(os.homedir(), ".gemini", "components", "motion"),
      path.join(__dirname, "..", "components", "motion")
    ];
    const motionSrcDir = motionSrcCandidates.find((d) => fs.existsSync(d));
    if (motionSrcDir) {
      const motionDestDir = path.join(projectDir, "src", "components", "motion");
      fs.mkdirSync(motionDestDir, { recursive: true });
      let copiedCount = 0;
      for (const f of fs.readdirSync(motionSrcDir)) {
        const destFile = path.join(motionDestDir, f);
        if (!fs.existsSync(destFile) || force) {
          fs.copyFileSync(path.join(motionSrcDir, f), destFile);
          copiedCount++;
        }
      }
      if (copiedCount > 0) {
        console.log(`  [OK] ${copiedCount} primitiva(s) React Motion instaladas en src/components/motion/.`);
      }
    }
  }

  // Scaffold de Modo Demo Co-evolución (--with-demo o --enable-demo)
  if (withDemo || enableDemo) {
    const demoHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${projectName} — Demo</title>
  </head>
  <body>
    <div id="demo-root"></div>
    <script type="module" src="/demo/main.tsx"></script>
  </body>
</html>
`;
    const demoMainTsx = `// Isolated Demo Entrypoint — never imported by src/ production code
const demoModules = import.meta.glob('../src/features/**/*.demo.ts', { eager: true });

const rootEl = document.getElementById('demo-root');
if (rootEl) {
  const keys = Object.keys(demoModules);
  rootEl.textContent =
    keys.length > 0
      ? \`Demo modules loaded: \${keys.join(', ')}\`
      : 'Demo mode ready. Add *.demo.ts modules under src/features/.';
}
`;
    writeIfMissing(path.join(projectDir, "demo.html"), demoHtml);
    writeIfMissing(path.join(projectDir, "demo", "main.tsx"), demoMainTsx);
    if (finalAllowDemoInMain) {
      const demoAppTsx = `// Isolated Demo App — mounted only from demo.html or src/routes/demo.tsx (React.lazy)
import React from 'react';

const demoModules = import.meta.glob('../src/features/**/*.demo.ts', { eager: true });

export default function DemoApp() {
  const keys = Object.keys(demoModules);
  return (
    <main data-testid="demo-app-root" style={{ padding: '1.5rem' }}>
      <h1>${projectName} — Modo Demo</h1>
      {keys.length > 0 ? (
        <ul>
          {keys.map((k) => (
            <li key={k}>{k}</li>
          ))}
        </ul>
      ) : (
        <p>Sin módulos demo aún. Agregá archivos *.demo.ts dentro de src/features/.</p>
      )}
    </main>
  );
}
`;
      const demoRouteTsx = `// Isolated /demo route — allowed inside main when demoMode.allowInMain === true
import React, { Suspense, lazy } from 'react';

const DemoApp = lazy(() => import('../../demo/DemoApp'));

export default function DemoRoute() {
  return (
    <Suspense fallback={<div style={{ padding: '1.5rem' }}>Cargando demo...</div>}>
      <DemoApp />
    </Suspense>
  );
}
`;
      const demoToggleLinkTsx = `// Reusable navigation button to the isolated /demo route (no toggleDemo/isDemoMode/demo imports in src/)
import React from 'react';

export interface DemoToggleLinkProps {
  href?: string;
  label?: string;
  className?: string;
  onNavigate?: (href: string) => void;
}

export function DemoToggleLink({
  href = '/demo',
  label = 'Modo Demo',
  className,
  onNavigate
}: DemoToggleLinkProps) {
  return (
    <a
      href={href}
      data-testid="demo-toggle-link"
      className={className}
      onClick={(e) => {
        if (onNavigate) {
          e.preventDefault();
          onNavigate(href);
        }
      }}
    >
      {label}
    </a>
  );
}
`;
      writeIfMissing(path.join(projectDir, "demo", "DemoApp.tsx"), demoAppTsx);
      writeIfMissing(path.join(projectDir, "src", "routes", "demo.tsx"), demoRouteTsx);
      writeIfMissing(path.join(projectDir, "src", "components", "DemoToggleLink.tsx"), demoToggleLinkTsx);
      console.log('  [OK] Scaffold de toggle demo aislado creado: demo/DemoApp.tsx, src/routes/demo.tsx, src/components/DemoToggleLink.tsx.');
    }
    console.log('  [HINT] Scripts recomendados en package.json: "dev:demo": "vite --open /demo.html", "build:demo": "vite build --outDir dist-demo"');
  }
} else {
  console.log("  [INFO] Proyecto no-web detectado: omitidos FEATURE_MAP.md, tokens.css y primitivas web framer-motion.");
  if (withDemo || enableDemo) {
    console.log("  [INFO] --enable-demo activado en proyecto no-web: solo se actualizó .verify-gate.json (no se crearon demo.html ni demo/main.tsx).");
  }
}

// 3b. Scaffold Mobile (solo React Native / Expo, nunca Capacitor Web): AppModal.tsx animado con react-native-reanimated
if (stacks.reactNative) {
  writeIfMissing(
    path.join(projectDir, "docs", "COMPONENTS.md"),
    `# Catálogo de Componentes (${projectName})\n\nConsultar aquí y en \`~/.gemini/components/COMPONENTS.md\` antes de crear componentes nuevos.\n- \`src/components/ui/AppModal.tsx\`: Modal animado reutilizable (reemplaza Alert.alert/Alert.prompt).\n`
  );
  const mobileModalCandidates = [
    path.join(os.homedir(), ".gemini", "components", "mobile", "AppModal.tsx"),
    path.join(__dirname, "..", "components", "mobile", "AppModal.tsx")
  ];
  const mobileModalSrc = mobileModalCandidates.find((p) => fs.existsSync(p));
  if (mobileModalSrc) {
    const destModal = path.join(projectDir, "src", "components", "ui", "AppModal.tsx");
    fs.mkdirSync(path.dirname(destModal), { recursive: true });
    if (!fs.existsSync(destModal) || force) {
      fs.copyFileSync(mobileModalSrc, destModal);
      console.log("  [OK] AppModal.tsx (React Native + Reanimated) instalado en src/components/ui/AppModal.tsx.");
    }
  }
}

// 4. .verify-gate.json
if (enableDemo && fs.existsSync(verifyGatePath)) {
  try {
    const rawCfg = fs.readFileSync(verifyGatePath, "utf8").replace(/^\uFEFF/, "");
    const parsedCfg = JSON.parse(rawCfg);
    parsedCfg.demoMode = {
      enabled: true,
      allowInMain: finalAllowDemoInMain
    };
    fs.writeFileSync(verifyGatePath, JSON.stringify(parsedCfg, null, 2) + "\n", "utf8");
    console.log(`  [OK] .verify-gate.json actualizado con demoMode (enabled: true, allowInMain: ${finalAllowDemoInMain}).`);
  } catch (err) {
    console.error(`[FAIL] No se pudo actualizar .verify-gate.json con --enable-demo: ${err.message}`);
    process.exit(1);
  }
} else {
  const initialGateConfig = {
    level,
    baseBranch: "dev",
    stacks: activeStackNames,
    customChecks: [],
    customRules: []
  };
  if (withDemo || enableDemo) {
    initialGateConfig.demoMode = {
      enabled: true,
      allowInMain: finalAllowDemoInMain
    };
  }
  writeIfMissing(verifyGatePath, JSON.stringify(initialGateConfig, null, 2) + "\n");
}

// 4b. Escaneo arquitectónico profundo (proyectos existentes o --rescan)
const hasExistingCode =
  rescanArch ||
  ["src", "app", "pages", "lib", "api", "routes", "demo"].some((d) => fs.existsSync(path.join(projectDir, d)));
if (hasExistingCode) {
  try {
    const { scanProjectArchitecture } = require(path.join(__dirname, "scan-project-arch.cjs"));
    const archIndex = scanProjectArchitecture(projectDir, { dryRun: false, writeDocs: true });
    console.log(
      `  [OK] Arquitectura escaneada: runtimes=[${archIndex.runtimes.join(", ") || "genérico"}] | módulos=${Object.keys(archIndex.modules).length} | demo=${archIndex.demoAssets.length} (montada=${archIndex.demoMountedInRouter}).`
    );
    for (const [doc, info] of Object.entries(archIndex.docValidation || {})) {
      if (info.action === "replaced") {
        console.log(`  [ARCH-DOC-REPLACED] ${doc}: ${info.reasons.join("; ")}`);
      }
    }
    if (archIndex.demoAssets.length > 0 && finalAllowDemoInMain && !archIndex.demoMountedInRouter) {
      console.log(
        "  [WARN] demoMode.allowInMain=true y existen activos demo, pero /demo NO está montada en el router principal (ej. src/App.tsx)."
      );
    }
  } catch (err) {
    console.log(`  [WARN] No se pudo ejecutar scan-project-arch.cjs: ${err.message}`);
  }
}

// 5. .gitignore seguro (merge idempotente de estado efímero de IA Factory)
try {
  const { ensureGitignoreHasEphemeralEntries } = require(path.join(__dirname, "ephemeral-state.cjs"));
  const giRes = ensureGitignoreHasEphemeralEntries(projectDir);
  if (giRes.created) {
    console.log("  [OK] .gitignore creado con exclusiones de seguridad y estado efímero.");
  } else if (giRes.added.length > 0) {
    console.log(`  [OK] .gitignore actualizado (agregadas ${giRes.added.length} exclusión(es) de estado efímero).`);
  } else {
    console.log("  [OMITIDO] .gitignore ya incluye todas las exclusiones de estado efímero.");
  }
} catch (_) {
  writeIfMissing(
    path.join(projectDir, ".gitignore"),
    `node_modules/\n.venv/\nvenv/\ndist/\nbuild/\n.next/\n.env\n.env.*\n!.env.example\n.demo-local/\nlocal-demo/\n*.pem\n*.key\n.verify-audit-receipt.json\n.verify-qa-receipt.json\n.verify-e2e-receipt.json\n.verify-android-receipt.json\ndocs/GATE_BLOCKED.lock\ndocs/GATE_STRICT_PENDING.lock\ndocs/GATE_AUDIT.log\n`
  );
}

// 6. Inicialización automática de Git (main + dev) y repo PRIVADO en GitHub
const gitDir = path.join(projectDir, ".git");
let isGitRepo = fs.existsSync(gitDir) || runBin("git", ["rev-parse", "--is-inside-work-tree"]).ok;

if (!isGitRepo) {
  console.log("  [GIT] No se detectó repositorio Git. Inicializando ramas main y dev...");
  const initRes = runBin("git", ["init", "-b", "main"]);
  if (!initRes.ok) {
    runBin("git", ["init"]);
    runBin("git", ["checkout", "-b", "main"]);
  }
  runBin("git", ["add", "AGENTS.md", "docs", ".verify-gate.json", ".gitignore"]);
  const commitRes = runBin("git", ["commit", "-m", "[Chore](Init): Initialize project memory and verification gate"]);
  if (commitRes.ok) {
    runBin("git", ["checkout", "-b", "dev"]);
    console.log("  [OK] Repositorio Git inicializado en ramas main y dev.");
  } else {
    console.log(`  [WARN] git init hecho pero commit inicial omitido (${commitRes.out.slice(0, 120)}).`);
  }
  isGitRepo = true;
}

if (isGitRepo && !localOnly) {
  const remoteRes = runBin("git", ["remote", "get-url", "origin"]);
  if (!remoteRes.ok) {
    const ghAuth = runBin("gh", ["auth", "status"]);
    if (ghAuth.ok) {
      const safeRepoName = projectName
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, "-")
        .replace(/^-+|-+$/g, "") || "project";
      console.log(`  [GITHUB] Creando repositorio PRIVADO "${safeRepoName}" en GitHub...`);
      const createRes = runBin("gh", [
        "repo",
        "create",
        safeRepoName,
        "--private",
        "--source=.",
        "--remote=origin",
        "--push"
      ]);
      if (createRes.ok) {
        // Push dev branch too if it exists
        if (runBin("git", ["rev-parse", "--verify", "dev"]).ok) {
          runBin("git", ["push", "-u", "origin", "dev"]);
        }
        console.log(`  [OK] Repo privado "${safeRepoName}" creado y sincronizado en GitHub.`);
      } else {
        console.log(`  [WARN] No se pudo crear el repo en GitHub automáticamente: ${createRes.out.slice(0, 200)}`);
      }
    } else {
      console.log("  [INFO] gh CLI no autenticado; repositorio queda solo en local (ejecute 'gh auth login' para creación automática).");
    }
  } else {
    console.log(`  [INFO] Remoto origin ya configurado: ${remoteRes.out}`);
  }
}

// 7. Git Hooks locales (.git/hooks/pre-commit, pre-push, post-merge, post-checkout)
if (isGitRepo && !skipGitHooks && fs.existsSync(gitDir)) {
  const hooksDir = path.join(gitDir, "hooks");
  fs.mkdirSync(hooksDir, { recursive: true });
  const gateScriptAbs = path.join(os.homedir(), ".gemini", "config", "scripts", "verify-gate.cjs").replace(/\\/g, "/");
  const archScriptAbs = path.join(os.homedir(), ".gemini", "config", "scripts", "scan-project-arch.cjs").replace(/\\/g, "/");
  const preCommit = `#!/bin/sh\n# IA Factory v5.3.0 Pre-Commit Gate (cached by diff hash)\nnode "${gateScriptAbs}"\n`;
  const prePush = `#!/bin/sh\n# IA Factory v5.3.0 Pre-Push Gate\nnode "${gateScriptAbs}" --pr\n`;
  const postMerge = `#!/bin/sh\n# IA Factory v5.3.0 Auto-Rescan Architecture Index\nnode "${archScriptAbs}" >/dev/null 2>&1 || true\n`;
  const postCheckout = `#!/bin/sh\n# IA Factory v5.3.0 Auto-Rescan Architecture Index on branch switch\nif [ "$3" = "1" ]; then node "${archScriptAbs}" >/dev/null 2>&1 || true; fi\n`;
  for (const [name, body] of [["pre-commit", preCommit], ["pre-push", prePush], ["post-merge", postMerge], ["post-checkout", postCheckout]]) {
    const p = path.join(hooksDir, name);
    fs.writeFileSync(p, body, "utf8");
    try { fs.chmodSync(p, 0o755); } catch (_) {}
  }
  console.log("  [OK] Hooks .git/hooks/pre-commit, pre-push, post-merge y post-checkout instalados.");
}

console.log("============================================================");
console.log("Inicialización IA Factory v5.3.0 completada.");
console.log("============================================================");
