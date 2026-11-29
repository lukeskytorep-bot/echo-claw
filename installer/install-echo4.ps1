param(
  [ValidateSet('local-link','git')][string]$Source = 'local-link',
  [string]$GitRef = '',
  [string]$OpenClawBin = '',
  [switch]$ForceConflicts,
  [switch]$AcceptCapabilities
)
$ErrorActionPreference = 'Stop'
if (-not $AcceptCapabilities) { Write-Error 'Review openclaw.plugin.json capabilities, then rerun with -AcceptCapabilities.'; exit 2 }
# Resolve an actual executable or npm shim, not a PowerShell function/alias.
if ($OpenClawBin) { $env:ECHO_OPENCLAW_BIN = $OpenClawBin }
if (-not $env:ECHO_OPENCLAW_BIN) {
  $cli = Get-Command openclaw.cmd, openclaw.exe, openclaw.ps1 -CommandType Application,ExternalScript -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($cli) { $env:ECHO_OPENCLAW_BIN = $cli.Source }
}
Write-Host 'ECHO-4 installation (includes preflight and conflict plan)...'
$argsList = @("$PSScriptRoot/echo4-install.mjs", 'install', '--source', $Source, '--accept-capabilities', '--json')
if ($GitRef) { $argsList += @('--git-ref', $GitRef) }
if ($ForceConflicts) { $argsList += '--force-conflicts' }
node @argsList
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Write-Host 'Installation recorded. Runtime acceptance still requires the host self-test. Run from an external PowerShell:'
Write-Host "  node `"$PSScriptRoot/echo4-host-self-test.mjs`""
