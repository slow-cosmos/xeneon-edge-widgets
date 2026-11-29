@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo [!] Node.js is not installed. https://nodejs.org & pause & exit /b 1)
set LOG=%~dp0package-log.txt
echo ==== %date% %time% ==== > "%LOG%"
for %%W in (edge-steam edge-lol edge-lyrics edge-deck edge-clock edge-nintendo edge-wishlist) do (
  echo ===== %%W =====
  echo ===== %%W ===== >> "%LOG%"
  call npx --yes icuewidget-cli package "widgets\%%W" >> "%LOG%" 2>&1
  if errorlevel 1 (echo [!] %%W failed) else (echo [OK] %%W)
)
echo.
echo Log saved to package-log.txt
pause
