param(
    [Parameter(Position=0)][ValidateSet('Setup','Backend','Frontend','Status','StopDatabase')][string]$Action='Status',
    [switch]$InitializeDatabase,
    [switch]$SeedCampus,
    [string]$PostgresBin='C:\Program Files\PostgreSQL\16\bin'
)
$ErrorActionPreference='Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $repoRoot
$pythonPath = Join-Path $repoRoot '.local/windows-venv/Scripts/python.exe'
if ($Action -eq 'Setup') {
    if (-not (Test-Path -LiteralPath $pythonPath)) {
        if (Get-Command uv -ErrorAction SilentlyContinue) { uv venv --python 3.12 .local/windows-venv }
        elseif (Get-Command py -ErrorAction SilentlyContinue) { py -3.12 -m venv .local/windows-venv }
        else { throw 'Install Python 3.12 with the py launcher, or uv, then rerun Setup.' }
        if ($LASTEXITCODE -ne 0) { throw 'Python environment creation failed.' }
    }
    if (Get-Command uv -ErrorAction SilentlyContinue) { uv pip install --python $pythonPath -r backend/requirements.txt }
    else { & $pythonPath -m pip install -r backend/requirements.txt }
    if ($LASTEXITCODE -ne 0) { throw 'Backend dependency installation failed.' }
    npm --prefix frontend ci
    if ($LASTEXITCODE -ne 0) { throw 'Frontend dependency installation failed.' }
} elseif ($Action -eq 'Frontend') {
    npm --prefix frontend run dev
    exit $LASTEXITCODE
} elseif (-not (Test-Path -LiteralPath $pythonPath)) {
    throw 'Run scripts/dev.ps1 Setup first.'
}
$arguments = @('scripts/local_dev.py', $Action.ToLowerInvariant(), '--postgres-bin', $PostgresBin)
if ($InitializeDatabase) { $arguments += '--initialize-database' }
if ($SeedCampus) { $arguments += '--seed-campus' }
& $pythonPath @arguments
if ($LASTEXITCODE -ne 0) { throw 'Local startup failed. Review the actionable error above.' }
