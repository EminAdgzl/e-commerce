@echo off
rem Windows acilisinda paneli baslatan kisayolu siler. Panel elle Baslat.bat ile acilmaya devam eder.
powershell -NoProfile -Command "Remove-Item ([Environment]::GetFolderPath('Startup') + '\Remaks Siparis Paneli.lnk') -ErrorAction SilentlyContinue"
echo Otomatik baslatma kapatildi.
pause
