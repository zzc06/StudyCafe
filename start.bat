@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "PATH=C:\Program Files\nodejs;%PATH%"
if not exist node_modules call npm install --no-audit --no-fund
start "" http://localhost:3000
node server/index.js
pause
