@echo off
setlocal
cd /d "%~dp0" || exit /b 1

where node.exe >nul 2>&1
if errorlevel 1 (
  echo Node.js is required. Install Node.js 24, then reopen PowerShell.
  exit /b 1
)

if "%~1"=="" (
  node.exe -e "fetch('http://127.0.0.1:3000/',{redirect:'error',signal:AbortSignal.timeout(1500)}).then(async r=>process.exit(r.ok && /name=.application-name. content=.requirement-review./.test(await r.text()) ? 0 : 1)).catch(()=>process.exit(1))"
  if not errorlevel 1 (
    echo Review app is already running: http://127.0.0.1:3000/#/review
    exit /b 0
  )
)

if not exist "node_modules\vite\bin\vite.js" (
  where npm.cmd >nul 2>&1
  if errorlevel 1 (
    echo npm is required for installing project dependencies.
    exit /b 1
  )
  call npm.cmd exec --yes --package=pnpm@11.25.0 -- pnpm install --frozen-lockfile
  if errorlevel 1 exit /b 1
)

set "PSModulePath="
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-review.ps1" %*
exit /b %errorlevel%
