@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
if exist "runtime\node.exe" (
  "runtime\node.exe" demo.js --open
) else (
  node demo.js --open
)
if errorlevel 1 pause
