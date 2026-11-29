@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo [!] Node.js is not installed. & pause & exit /b 1)
node nintendo-login.js
pause
