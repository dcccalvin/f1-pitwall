@echo off
rem Double-click to start Pit Wall with live F1 data. Add "--demo" for the demo race.
cd /d "%~dp0"
rem --background (used by tools/schedule-sessions.ps1): no browser window, no pause at the end.
set "PW_BG="
if /i "%~1"=="--background" set "PW_BG=1"
where node >nul 2>nul || (echo Node.js is not installed. Get it from https://nodejs.org & pause & exit /b 1)
rem Installs anything new after an update (takes a few seconds when nothing changed).
echo Checking dependencies...
call npm install --omit=dev --no-audit --no-fund --loglevel=error || (pause & exit /b 1)
if defined PW_BG goto background
start "" http://localhost:3000
node server/index.js %*
pause
exit /b

:background
rem Started by the session schedule: write the log to a file, not this window. A click in a
rem console window pauses any program writing to it (Windows QuickEdit), which would freeze
rem the timing; with nothing written here, a stray click is harmless.
if not exist logs mkdir logs
echo Pit Wall is running. Its log is in %~dp0logs\pitwall.log
node server/index.js %* >> logs\pitwall.log 2>&1
