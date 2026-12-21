#!/usr/bin/env node
/**
 * android-ui-probe.cjs - Zero-Dependency Deterministic Android ADB Runtime Probe (IA Factory v5.2.5)
 *
 * Uses native Android ADB instrumentation (0 LLM tokens, 0 OpenCV):
 *   1. `adb devices`: verifies an active connected Android device (exit code 2 if none).
 *   2. `adb shell dumpsys gfxinfo <package>`: measures real GPU/UI-thread frame fluidity
 *      (Total frames, Janky frames %, 95th/99th percentile ms).
 *   3. `adb shell uiautomator dump`: detects native Android `AlertDialog` / `AlertController` overlays.
 *   4. `adb logcat -d *:E`: checks for native `FATAL EXCEPTION` or `ReactNativeJS` runtime errors.
 *   5. Emits `.verify-android-receipt.json` when `--write-receipt` is passed.
 */
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

function findAdbBinary() {
  const envHome = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || "";
  const candidates = [];
  if (envHome) {
    candidates.push(path.join(envHome, "platform-tools", process.platform === "win32" ? "adb.exe" : "adb"));
  }
  if (process.platform === "win32") {
    const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
    candidates.push(path.join(localApp, "Android", "Sdk", "platform-tools", "adb.exe"));
    candidates.push("C:\\Android\\platform-tools\\adb.exe");
  } else {
    candidates.push(path.join(os.homedir(), "Android", "Sdk", "platform-tools", "adb"));
    candidates.push(path.join(os.homedir(), "Library", "Android", "sdk", "platform-tools", "adb"));
  }
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  try {
    execFileSync("adb", ["version"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 5000 });
    return "adb";
  } catch (_) {
    return null;
  }
}

function detectAndroidPackage(projectDir) {
  const appJson = path.join(projectDir, "app.json");
  if (fs.existsSync(appJson)) {
    try {
      const cfg = JSON.parse(fs.readFileSync(appJson, "utf8").replace(/^\uFEFF/, ""));
      if (cfg && cfg.expo && cfg.expo.android && cfg.expo.android.package) {
        return String(cfg.expo.android.package);
      }
    } catch (_) {}
  }
  const gradleFiles = [
    path.join(projectDir, "android", "app", "build.gradle"),
    path.join(projectDir, "android", "app", "build.gradle.kts")
  ];
  for (const gf of gradleFiles) {
    if (!fs.existsSync(gf)) continue;
    try {
      const txt = fs.readFileSync(gf, "utf8");
      const m = txt.match(/applicationId\s*(?:=\s*)?["']([^"']+)["']/);
      if (m && m[1]) return m[1];
    } catch (_) {}
  }
  return "";
}

function parseGfxInfo(raw) {
  const text = String(raw || "");
  const totalMatch = text.match(/Total frames rendered:\s*(\d+)/i);
  const jankyMatch = text.match(/Janky frames:\s*(\d+)\s*\(([0-9.]+)%\)/i);
  const p95Match = text.match(/95th percentile:\s*(\d+)ms/i);
  const p99Match = text.match(/99th percentile:\s*(\d+)ms/i);
  return {
    totalFrames: totalMatch ? Number(totalMatch[1]) : 0,
    jankyFrames: jankyMatch ? Number(jankyMatch[1]) : 0,
    jankyPct: jankyMatch ? Number(jankyMatch[2]) : 0,
    p95Ms: p95Match ? Number(p95Match[1]) : 0,
    p99Ms: p99Match ? Number(p99Match[1]) : 0
  };
}

function detectNativeAlertInUiDump(xml) {
  const text = String(xml || "");
  return /android\.app\.AlertDialog|com\.android\.internal\.app\.AlertController|id\/alertTitle/i.test(text);
}

function parseLogcatErrors(raw) {
  const lines = String(raw || "").split(/\r?\n/);
  return lines
    .filter((l) => /FATAL EXCEPTION|ReactNativeJS.*(?:Error|Exception|Unhandled)|AndroidRuntime\s*:\s*FATAL/i.test(l))
    .slice(-10);
}

function runAdb(adbBin, args, timeoutMs = 10000) {
  return execFileSync(adbBin, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: timeoutMs
  });
}

function main() {
  const argv = process.argv.slice(2);
  const getArg = (flag, fallback = "") => {
    const idx = argv.indexOf(flag);
    return idx !== -1 && argv[idx + 1] ? argv[idx + 1] : fallback;
  };
  const projectDir = path.resolve(getArg("--dir", process.cwd()));
  const pkgName = getArg("--package") || detectAndroidPackage(projectDir);
  const writeReceipt = argv.includes("--write-receipt");
  const maxJankyPct = Number(getArg("--max-janky-pct", "15")) || 15;
  const maxP95Ms = Number(getArg("--max-p95-ms", "32")) || 32;

  const adbBin = findAdbBinary();
  if (!adbBin) {
    console.error("[ANDROID-PROBE-NO-DEVICE] adb no encontrado en PATH ni en ANDROID_HOME/platform-tools. No se pudo completar la verificación runtime en celular.");
    process.exit(2);
  }

  let devicesOut = "";
  try {
    devicesOut = runAdb(adbBin, ["devices"]);
  } catch (e) {
    console.error(`[ANDROID-PROBE-NO-DEVICE] Error ejecutando adb devices: ${e.message}`);
    process.exit(2);
  }

  const connectedDevices = devicesOut
    .split(/\r?\n/)
    .slice(1)
    .map((l) => l.trim())
    .filter((l) => l && /\tdevice$/.test(l))
    .map((l) => l.split(/\s+/)[0]);

  if (connectedDevices.length === 0) {
    console.error("[ANDROID-PROBE-NO-DEVICE] No hay ningún dispositivo Android conectado por ADB. No se pudo completar la verificación runtime en celular (conectá el celular por USB/Wi-Fi ADB o usá --skip-android-probe).");
    process.exit(2);
  }

  const serial = connectedDevices[0];
  let gfx = { totalFrames: 0, jankyFrames: 0, jankyPct: 0, p95Ms: 0, p99Ms: 0 };
  if (pkgName) {
    try {
      const gfxOut = runAdb(adbBin, ["-s", serial, "shell", "dumpsys", "gfxinfo", pkgName]);
      gfx = parseGfxInfo(gfxOut);
    } catch (_) {}
  }

  let nativeAlertDialogDetected = false;
  try {
    runAdb(adbBin, ["-s", serial, "shell", "uiautomator", "dump", "/sdcard/agy_ui_dump.xml"], 12000);
    const xml = runAdb(adbBin, ["-s", serial, "shell", "cat", "/sdcard/agy_ui_dump.xml"], 8000);
    nativeAlertDialogDetected = detectNativeAlertInUiDump(xml);
    try { runAdb(adbBin, ["-s", serial, "shell", "rm", "-f", "/sdcard/agy_ui_dump.xml"], 5000); } catch (_) {}
  } catch (_) {}

  let crashErrors = [];
  try {
    const logOut = runAdb(adbBin, ["-s", serial, "logcat", "-d", "-t", "200", "*:E"], 8000);
    crashErrors = parseLogcatErrors(logOut);
  } catch (_) {}

  const violations = [];
  if (nativeAlertDialogDetected) {
    violations.push("[ANDROID-NATIVE-DIALOG-RUNTIME] Se detectó un android.app.AlertDialog nativo abierto en pantalla.");
  }
  if (crashErrors.length > 0) {
    violations.push(`[ANDROID-RUNTIME-CRASH] Se detectaron ${crashErrors.length} error(es) fatales en logcat.`);
  }
  if (gfx.totalFrames >= 10 && (gfx.jankyPct > maxJankyPct || gfx.p95Ms > maxP95Ms)) {
    violations.push(`[ANDROID-JANK-VIOLATION] Fluidez degradada en ${pkgName}: janky=${gfx.jankyPct}% (máx ${maxJankyPct}%), p95=${gfx.p95Ms}ms (máx ${maxP95Ms}ms).`);
  }

  const status = violations.length === 0 ? "PASS" : "FAIL";
  console.log("====================================================");
  console.log("  ANDROID ADB RUNTIME PROBE (IA Factory v5.2.5)");
  console.log("====================================================");
  console.log(`Device: ${serial} | Package: ${pkgName || "(no detectado)"}`);
  console.log(`Frames: ${gfx.totalFrames} | Janky: ${gfx.jankyFrames} (${gfx.jankyPct}%) | P95: ${gfx.p95Ms}ms | P99: ${gfx.p99Ms}ms`);
  console.log(`Native AlertDialog: ${nativeAlertDialogDetected} | Crash errors: ${crashErrors.length}`);
  for (const v of violations) console.log(`  ✖ ${v}`);

  if (writeReceipt) {
    const receipt = {
      generatedBy: "android-ui-probe.cjs",
      status,
      deviceSerial: serial,
      packageName: pkgName || null,
      verifiedAt: new Date().toISOString(),
      totalFrames: gfx.totalFrames,
      jankyFrames: gfx.jankyFrames,
      jankyPct: gfx.jankyPct,
      p95Ms: gfx.p95Ms,
      p99Ms: gfx.p99Ms,
      nativeAlertDialogDetected,
      crashErrorsCount: crashErrors.length,
      violations
    };
    fs.writeFileSync(path.join(projectDir, ".verify-android-receipt.json"), JSON.stringify(receipt, null, 2) + "\n", "utf8");
  }

  if (status === "PASS") {
    console.log("VERDICT: ANDROID UI PROBE PASSED");
    process.exit(0);
  } else {
    console.log("VERDICT: ANDROID UI PROBE FAILED");
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  findAdbBinary,
  detectAndroidPackage,
  parseGfxInfo,
  detectNativeAlertInUiDump,
  parseLogcatErrors
};
