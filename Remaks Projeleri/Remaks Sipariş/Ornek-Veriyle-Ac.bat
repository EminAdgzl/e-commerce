@echo off
cd /d "%~dp0"
if not exist node_modules call npm install
if not exist dist\web\index.html call npm run build
start "" cmd /c "timeout /t 3 >nul & start http://127.0.0.1:4310"
echo Panel ornek veriyle calisiyor. Bu pencereyi kapatirsaniz panel de kapanir.
call npm run demo
pause
