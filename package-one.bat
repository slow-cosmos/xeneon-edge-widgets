@echo off
rem usage: package-one.bat <widget-folder-name>
cd /d "%~dp0"
where node >nul 2>nul || (echo [!] Node.js is not installed. https://nodejs.org & pause & exit /b 1)
set "W=%~1"
set "LOG=%~dp0package-log.txt"
echo ==== %date% %time% %W% ==== > "%LOG%"
echo Packaging %W% ...
call npx --yes icuewidget-cli package "widgets\%W%" >> "%LOG%" 2>&1
if errorlevel 1 (echo [!] Failed. See package-log.txt & type "%LOG%" & pause & exit /b 1)
echo [OK] Done. Import the new .icuewidget file in the widgets folder into iCUE.
dir /b widgets\*.icuewidget
pause