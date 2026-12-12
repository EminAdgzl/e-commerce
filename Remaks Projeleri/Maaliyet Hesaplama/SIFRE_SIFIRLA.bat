@echo off
chcp 65001 >nul
title Remaks - Sifreleri sifirla
cd /d "%~dp0"
echo.
echo   Tum kullanicilara yeni gecici sifre uretilecek.
echo   Sadece tek kullanici icin: SIFRE_SIFIRLA.bat kullaniciadi
echo.
pause
node server\reset-passwords.ts %1
if errorlevel 1 ( pause & exit /b 1 )
start "" notepad "ILK_GIRIS_BILGILERI.txt"
pause
