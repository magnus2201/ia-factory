<#
.SYNOPSIS
    Instalador y Certificador de IA Factory v5.1.0 para Antigravity 2.0 (Wrapper PowerShell hacia install.cjs multiplataforma)
.PARAMETER Force
    Sobrescribe hooks.json en lugar de fusionar configuraciones previas.
#>
param(
    [switch]$Force = $false
)

$ErrorActionPreference = "Stop"
$InstallerCjs = Join-Path $PSScriptRoot "install.cjs"
$ArgsList = @($InstallerCjs)
if ($Force) { $ArgsList += "--force" }

& node @ArgsList
if ($LASTEXITCODE -ne 0) {
    Write-Error "La instalacion o suite de certificacion v5.1.0 reporto fallos."
    exit 1
}
