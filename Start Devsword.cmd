@echo off
rem Starts Dev'sword. The first time it also installs what the app needs, which takes a minute or two.
rem The app then lives in the tray, at the bottom right of the taskbar. This window can close.
title Dev'sword
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto nonode
if not exist "node_modules\koffi\package.json" call :install
if not exist "node_modules\electron\dist\electron.exe" call :electron
if not exist "node_modules\electron\dist\electron.exe" goto failed
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0." --show
exit /b 0

:install
echo Installing what Dev'sword needs. This happens only once.
call npm install --no-fund --no-audit
exit /b

:electron
echo Downloading Electron, which the app runs on. This happens only once.
node "node_modules\electron\install.js"
exit /b

:nonode
echo Dev'sword needs Node.js, and it is not on this PC yet.
echo.
echo   1. Get it from https://nodejs.org and install it.
echo   2. Open this file again.
echo.
pause
exit /b 1

:failed
echo.
echo Something went wrong while installing. Check your internet connection and open this file again.
echo If it keeps happening, tell us what is written above: https://github.com/medevenci/devsword-app/issues
echo.
pause
exit /b 1
