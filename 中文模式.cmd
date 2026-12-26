@echo off
chcp 65001 >nul
title GitHub Desktop Chinese Mode
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js not found. Install Node.js, or add node.exe to PATH.
  echo.
  pause
  exit /b 1
)
node "%~dp0tools\zh-mode.cjs"
echo.
pause
