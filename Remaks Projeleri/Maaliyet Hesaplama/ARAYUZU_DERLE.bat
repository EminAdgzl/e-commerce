@echo off
chcp 65001 >nul
title Remaks - Arayuzu yeniden derle
cd /d "%~dp0"
echo Arayuz yeniden derleniyor...
call npm run build
echo.
echo Bitti. BASLAT.bat ile sistemi baslatabilirsiniz.
pause
