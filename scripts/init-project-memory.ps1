<#
.SYNOPSIS
    Wrapper PowerShell hacia init-project-memory.cjs (IA Factory v5.2.0, multiplataforma).
#>
param(
    [string]$ProjectPath = (Get-Location).Path,
    [string]$ProjectName = "",
    [ValidateSet("basic", "standard", "strict")]
    [string]$Level = "standard",
    [switch]$SkipGitHooks = $false,
    [switch]$LocalOnly = $false,
    [switch]$Force = $false
)

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$CjsScript = Join-Path $ScriptDir "init-project-memory.cjs"

$NodeArgs = @($CjsScript, "--dir", $ProjectPath, "--level", $Level)
if ($ProjectName) { $NodeArgs += @("--name", $ProjectName) }
if ($SkipGitHooks) { $NodeArgs += "--skip-git-hooks" }
if ($LocalOnly) { $NodeArgs += "--local-only" }
if ($Force) { $NodeArgs += "--force" }

& node $NodeArgs
exit $LASTEXITCODE
