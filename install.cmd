@echo off
setlocal

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 22 or newer is required.
  echo Install Node.js from https://nodejs.org and try again.
  pause
  exit /b 1
)

node "%~dp0install.mjs" --gui %*
if errorlevel 1 (
  echo.
  echo The visual installer stopped. Read the message above.
  pause
  exit /b 1
)
