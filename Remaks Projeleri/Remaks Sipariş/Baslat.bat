@echo off
title Remaks Siparis Paneli
cd /d "%~dp0"
set "PANEL_URL=http://127.0.0.1:4310"

rem Pencere Node.js kurulmadan once acilmis bir programdan baslatildiysa PATH eski olabilir.
where node >nul 2>nul
if errorlevel 1 set "PATH=%ProgramFiles%\nodejs;%PATH%"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js bulunamadi. https://nodejs.org adresinden kurup tekrar deneyin.
  pause
  exit /b 1
)

rem Panel zaten aciksa ikinci kopyayi baslatma, yalnizca tarayiciyi ac.
powershell -NoProfile -Command "try { $null = Invoke-WebRequest -UseBasicParsing '%PANEL_URL%/healthz' -TimeoutSec 2; exit 0 } catch { exit 1 }"
if not errorlevel 1 (
  echo Panel zaten acik: %PANEL_URL%
  if not defined REMAKS_TARAYICI_ACMA start "" "%PANEL_URL%"
  exit /b 0
)

if not exist node_modules (
  echo Ilk kurulum yapiliyor, birkac dakika surebilir...
  call npm ci --no-audit --no-fund
  if errorlevel 1 (
    echo Kurulum basarisiz oldu. Internet baglantinizi kontrol edin.
    pause
    exit /b 1
  )
)

rem Arayuz dosyalari degistiyse yeniden derle.
powershell -NoProfile -Command "$built = Get-Item 'dist\web\index.html' -ErrorAction SilentlyContinue; if (-not $built) { exit 1 }; $newest = Get-ChildItem 'web' -Recurse -File | Sort-Object LastWriteTime -Descending | Select-Object -First 1; if ($newest.LastWriteTime -gt $built.LastWriteTime) { exit 1 }; exit 0"
if errorlevel 1 (
  echo Arayuz hazirlaniyor...
  call npm run build
  if errorlevel 1 (
    echo Arayuz hazirlanamadi. Yukaridaki hatayi kontrol edin.
    pause
    exit /b 1
  )
)

if not defined REMAKS_TARAYICI_ACMA start "" cmd /c "timeout /t 3 >nul & start "" %PANEL_URL%"

echo.
echo Panel calisiyor: %PANEL_URL%
echo Bu pencereyi kapatirsaniz panel de kapanir.
echo.
:calistir
node server/main.ts
rem Panel hatayla durduysa (bellek, beklenmedik hata) kendiliginden yeniden baslar.
if errorlevel 1 (
  echo.
  echo Panel beklenmedik sekilde durdu. 15 saniye sonra yeniden baslatiliyor...
  echo Tamamen kapatmak icin bu pencereyi kapatin.
  timeout /t 15 >nul
  goto calistir
)

echo.
echo Panel durdu. Yukarida hata varsa bu pencereyi kapatmadan okuyun.
pause
