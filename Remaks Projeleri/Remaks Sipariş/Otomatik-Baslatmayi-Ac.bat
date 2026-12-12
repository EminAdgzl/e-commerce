@echo off
rem Windows'a giris yapildiginda paneli kucultulmus pencerede kendiliginden baslatir.
rem Kapatmak icin Otomatik-Baslatmayi-Kapat.bat dosyasina cift tiklayin.
cd /d "%~dp0"
powershell -NoProfile -Command "$s = New-Object -ComObject WScript.Shell; $l = $s.CreateShortcut([Environment]::GetFolderPath('Startup') + '\Remaks Siparis Paneli.lnk'); $l.TargetPath = '%~dp0Baslat.bat'; $l.WorkingDirectory = '%~dp0'; $l.WindowStyle = 7; $l.Description = 'Remaks siparis paneli'; $l.Save()"
if errorlevel 1 (
  echo Otomatik baslatma ayarlanamadi.
) else (
  echo Tamam. Panel bundan sonra Windows acilisinda kendiliginden baslayacak.
)
pause
