@echo off
chcp 65001 >nul
title PrecioPlaza - Canasta Familiar en Vivo
cd /d "%~dp0"
echo Iniciando PrecioPlaza en http://localhost:3000 ...
start "" "http://localhost:3000"
node server.js
pause
