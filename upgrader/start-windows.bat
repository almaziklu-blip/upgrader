@echo off
setlocal
cd /d "%~dp0"

echo ============================================
echo             UPGRADER - LOCAL START
echo ============================================

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed or is not in PATH.
  echo Install Node.js 22 LTS, restart PowerShell, and try again.
  pause
  exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
  echo [ERROR] npm was not found. Reinstall Node.js with npm enabled.
  pause
  exit /b 1
)

if not exist .env (
  copy .env.example .env >nul
  echo [INFO] Created .env from .env.example.
  echo Edit .env if you need to change the database or local admin ID.
)

where docker >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Docker Desktop is required for the bundled local PostgreSQL.
  echo Install and start Docker Desktop, then run this file again.
  pause
  exit /b 1
)

docker info >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Docker Desktop is installed but is not running.
  echo Start Docker Desktop and wait until it says Engine running.
  pause
  exit /b 1
)

echo [1/3] Starting PostgreSQL...
docker compose up -d db
if errorlevel 1 (
  echo [ERROR] Could not start PostgreSQL. Check Docker Desktop and port 5432.
  pause
  exit /b 1
)

if not exist node_modules (
  echo [2/3] Installing Node.js packages. This needs an internet connection...
  call npm install
  if errorlevel 1 (
    echo [ERROR] npm install failed. Check your internet connection and try again.
    pause
    exit /b 1
  )
) else (
  echo [2/3] Node.js packages already installed.
)

echo [3/3] Starting UPGRADER. Open http://localhost:5173 in your browser.
call npm run dev
pause
