@echo off
chcp 65001 >nul
title Remaks
cd /d "%~dp0"

where npm >nul 2>nul
if errorlevel 1 (
  echo Node.js bulunamadı. Node.js kurulu olmalı: https://nodejs.org
  goto hata
)

if not exist ".env.local" (
  echo .env.local dosyası yok. .env.example dosyasını kopyalayıp doldurman gerekiyor.
  goto hata
)

rem Site zaten açıksa ikinci kez başlatma, sadece tarayıcıyı aç.
netstat -ano | findstr /r /c:":3000 .*LISTENING" >nul
if not errorlevel 1 (
  echo Site zaten çalışıyor, tarayıcı açılıyor.
  start "" http://localhost:3000
  timeout /t 3 >nul
  exit /b 0
)

if not exist "node_modules" (
  echo Paketler kuruluyor, ilk seferde birkaç dakika sürebilir...
  call npm install
  if errorlevel 1 goto hata
)

echo.
echo   Site:  http://localhost:3000
echo   Panel: http://localhost:3000/admin
echo.
echo   Siteyi kapatmak için bu pencereyi kapat.
echo.

rem Sunucu ayağa kalkınca tarayıcıyı bir kez açar.
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for($i=0;$i -lt 120;$i++){try{(New-Object Net.Sockets.TcpClient).Connect('127.0.0.1',3000);Start-Process 'http://localhost:3000';break}catch{Start-Sleep 1}}"

call npm run dev
if errorlevel 1 goto hata
exit /b 0

:hata
echo.
echo Site başlatılamadı. Yukarıdaki mesajı Claude'a gönderebilirsin.
pause
exit /b 1
