$ErrorActionPreference = 'Stop'

$venvRoot = Join-Path $env:LOCALAPPDATA 'PromptVault\ketab-ocr'
$requirements = Join-Path $PSScriptRoot 'requirements.txt'
$venvPython = $null
$importCheck = "import importlib, sys; names=('fastapi','uvicorn','ketab_ocr','pypdf','multipart'); exec('for name in names:\n try:\n  importlib.import_module(name)\n except Exception as error:\n  print(name, error); sys.exit(1)')"

if (Get-Command py -ErrorAction SilentlyContinue) {
  foreach ($version in @('3.12', '3.11', '3.10')) {
    $versionTag = $version.Replace('.', '')
    $candidateRoot = Join-Path $venvRoot "py$versionTag"
    $candidatePython = Join-Path $candidateRoot 'Scripts\python.exe'

    if (-not (Test-Path $candidatePython)) {
      & py "-$version" -m venv $candidateRoot
      if ($LASTEXITCODE -ne 0) { continue }
    }

    & $candidatePython -c $importCheck *> $null
    if ($LASTEXITCODE -ne 0) {
      Write-Host "Installing OCR dependencies with Python $version..."
      & $candidatePython -m pip install -r $requirements
      if ($LASTEXITCODE -ne 0) { continue }
      & $candidatePython -c $importCheck
      if ($LASTEXITCODE -ne 0) { continue }
    }

    $venvPython = $candidatePython
    break
  }
} else {
  $pythonCommand = Get-Command python -ErrorAction SilentlyContinue
  if ($pythonCommand) {
    $candidateRoot = Join-Path $venvRoot 'py-system'
    $candidatePython = Join-Path $candidateRoot 'Scripts\python.exe'
    if (-not (Test-Path $candidatePython)) {
      & $pythonCommand.Source -m venv $candidateRoot
      if ($LASTEXITCODE -ne 0) { throw 'Could not create the OCR Python environment.' }
    }
    & $candidatePython -c $importCheck *> $null
    if ($LASTEXITCODE -ne 0) {
      & $candidatePython -m pip install -r $requirements
      if ($LASTEXITCODE -ne 0) { throw 'Could not install OCR dependencies.' }
      & $candidatePython -c $importCheck
      if ($LASTEXITCODE -ne 0) { throw 'OCR dependencies could not be imported after installation.' }
    }
    $venvPython = $candidatePython
  }
}

if (-not $venvPython) {
  throw 'Python 3.10, 3.11, or 3.12 is required. Install Python and retry.'
}

$secret = (& $venvPython -c "import secrets; print(secrets.token_hex(32))").Trim()
if ($LASTEXITCODE -ne 0 -or -not $secret) { throw 'Could not create a temporary local OCR secret.' }

$env:OCR_SECRET = $secret
$env:OCR_ORIGINS = 'http://localhost:3000,http://127.0.0.1:3000'
$env:OCR_WORK_DIR = Join-Path $env:TEMP 'promptvault-ketab-jobs'
$env:NEXT_PUBLIC_OCR_URL = 'http://127.0.0.1:8001'

$stdout = Join-Path $env:TEMP 'promptvault-ocr-api.stdout.log'
$stderr = Join-Path $env:TEMP 'promptvault-ocr-api.stderr.log'
$apiProcess = Start-Process `
  -FilePath $venvPython `
  -ArgumentList @('-m', 'uvicorn', 'app:app', '--host', '127.0.0.1', '--port', '8001', '--workers', '1') `
  -WorkingDirectory $PSScriptRoot `
  -WindowStyle Hidden `
  -PassThru `
  -RedirectStandardOutput $stdout `
  -RedirectStandardError $stderr

try {
  $ready = $false
  for ($attempt = 0; $attempt -lt 60; $attempt++) {
    $apiProcess.Refresh()
    if ($apiProcess.HasExited) {
      $details = Get-Content -LiteralPath $stderr -Raw -ErrorAction SilentlyContinue
      throw "Local OCR API stopped during startup. Details: $details"
    }
    try {
      $health = Invoke-RestMethod -Uri 'http://127.0.0.1:8001/health' -TimeoutSec 2
      if ($health.ok) {
        $ready = $true
        break
      }
    } catch {
      Start-Sleep -Seconds 1
    }
  }

  if (-not $ready) {
    throw "Local OCR API did not become ready. See $stderr"
  }

  Write-Host 'OCR API is running on http://127.0.0.1:8001'
  Write-Host 'Starting the site on http://localhost:3000/pdf-to-word'
  Push-Location (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
  try {
    npm run dev -- --hostname 127.0.0.1 --port 3000
    if ($LASTEXITCODE -ne 0) { throw 'Next.js development server exited with an error.' }
  } finally {
    Pop-Location
  }
} finally {
  $apiProcess.Refresh()
  if (-not $apiProcess.HasExited) {
    Stop-Process -Id $apiProcess.Id -Force
  }
}
