@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 22 or newer is required.
  echo Install Node.js from https://nodejs.org and try again.
  pause
  exit /b 1
)

node install.mjs --gui
if errorlevel 1 (
  echo.
  echo The visual installer stopped. Read the message above.
  pause
)
