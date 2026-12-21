# toggle-factory-hooks.ps1
# Alterna ON <-> OFF los hooks de IA Factory en ~/.gemini/config/hooks.json (UTF-8 sin BOM)
$ErrorActionPreference = "Stop"
$hooksPath = Join-Path $env:USERPROFILE ".gemini\config\hooks.json"

if (-not (Test-Path $hooksPath)) {
    Write-Host "[ERROR] No se encontro $hooksPath" -ForegroundColor Red
    Start-Sleep -Seconds 2
    exit 1
}

$nextState = node -e "
const fs = require('fs');
const p = process.argv[1];
const j = JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
const g1 = j['antigravity-safety-and-scope-guard'];
const g2 = j['antigravity-stop-verification-gate'];
const next = !(g1 && g1.enabled);
if (g1) g1.enabled = next;
if (g2) g2.enabled = next;
fs.writeFileSync(p, JSON.stringify(j, null, 2) + '\n', 'utf8');
console.log(next ? 'ON' : 'OFF');
" $hooksPath

Write-Host "[OK] IA Factory Hooks -> $nextState" -ForegroundColor $(if ($nextState -eq "ON") { "Green" } else { "Yellow" })
Start-Sleep -Seconds 1
