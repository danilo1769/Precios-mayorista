@echo off
chcp 65001 >nul
title Actualizar y publicar PrecioPlaza (DANE SIPSA)
cd /d "%~dp0"
echo.
echo [1/3] Descargando precios oficiales en vivo desde DANE SIPSA...
node lib/sync.js
if errorlevel 1 (
  echo.
  echo ERROR: No se pudo descargar desde el DANE.
  pause
  exit /b 1
)
echo.
echo [2/3] Guardando cambios en Git...
git add data/sipsa_snapshot.json data/sipsa_data.js
git diff --cached --quiet
if %errorlevel%==0 (
  echo Sin cambios nuevos en los datos del DANE.
  pause
  exit /b 0
)
git commit -m "Actualización automática SIPSA"
echo.
echo [3/3] Publicando en GitHub Pages...
git push origin main
echo.
echo Listo! En ~1 minuto tu pagina quedara actualizada en:
echo https://danilo1769.github.io/Precios-mayorista/
pause
