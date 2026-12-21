# disable-scope-guard.ps1
# Sets "antigravity-safety-and-scope-guard".enabled = false in ~/.gemini/config/hooks.json (UTF-8 no BOM)
$ErrorActionPreference = "Stop"
$hooksPath = Join-Path $env:USERPROFILE ".gemini\config\hooks.json"

if (-not (Test-Path $hooksPath)) {
    Write-Host "[ERROR] No se encontro $hooksPath" -ForegroundColor Red
    Start-Sleep -Seconds 2
    exit 1
}

node -e "
const fs = require('fs');
const p = process.argv[1];
const j = JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
if (!j['antigravity-safety-and-scope-guard']) { console.error('Missing guard entry'); process.exit(1); }
j['antigravity-safety-and-scope-guard'].enabled = false;
fs.writeFileSync(p, JSON.stringify(j, null, 2) + '\n', 'utf8');
" $hooksPath

if ($LASTEXITCODE -ne 0) {
    Write-Host "[ERROR] No se pudo actualizar hooks.json" -ForegroundColor Red
    Start-Sleep -Seconds 2
    exit 1
}
Write-Host "[OK] antigravity-safety-and-scope-guard -> enabled: false (UTF-8 sin BOM)" -ForegroundColor Yellow
Start-Sleep -Seconds 1
