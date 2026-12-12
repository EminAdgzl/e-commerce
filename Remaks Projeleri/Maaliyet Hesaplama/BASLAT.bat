@echo off
chcp 65001 >nul
title Remaks Maliyet Sistemi
cd /d "%~dp0"

echo.
echo   ==========================================
echo     REMAKS MOBILYA - Maliyet ^& Fiyat Sistemi
echo   ==========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo   [HATA] Node.js bulunamadi.
  echo   https://nodejs.org adresinden Node.js 24 veya ustunu kurup tekrar deneyin.
  echo.
  pause
  exit /b 1
)

rem Zaten calisiyorsa sadece tarayiciyi ac
netstat -ano | findstr /r /c:":3737 .*LISTENING" >nul 2>nul
if not errorlevel 1 (
  echo   Sistem zaten calisiyor, tarayici aciliyor...
  start "" http://localhost:3737
  timeout /t 2 >nul
  exit /b 0
)

if not exist "node_modules\" (
  echo   [1/3] Paketler yukleniyor ^(ilk calistirmada bir kez, 1-2 dakika^)...
  call npm install --no-audit --no-fund
  if errorlevel 1 goto :hata
)

if not exist "web\dist\index.html" (
  echo   [2/3] Arayuz derleniyor...
  call npm run build
  if errorlevel 1 goto :hata
)

if not exist "data\remaks.db" (
  echo   [3/3] Veritabani ilk kez olusturuluyor...
  node server\seed.ts
  if errorlevel 1 goto :hata
  echo.
  echo   Ilk giris bilgileri: ILK_GIRIS_BILGILERI.txt
  start "" notepad "ILK_GIRIS_BILGILERI.txt"
)

echo.
echo   Tarayici aciliyor: http://localhost:3737
echo   Sistemi kapatmak icin bu pencereyi kapatin.
echo.
start "" cmd /c "timeout /t 2 >nul & start "" http://localhost:3737"
node server\index.ts
if errorlevel 1 goto :hata
exit /b 0

:hata
echo.
echo   [HATA] Bir sorun olustu. Yukaridaki mesaji kontrol edin.
pause
exit /b 1
