@echo off
cd /d "%~dp0helper"
where node >nul 2>nul || (echo [!] Node.js is not installed. https://nodejs.org & pause & exit /b 1)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0helper\autostart.ps1"
pause