@echo off
rem Build dist\CutGift.exe (needs Node.js 20+; first run downloads build tools from npm)
cd /d "%~dp0"
if not exist node_modules\postject call npm install --no-audit --no-fund || goto :err
node build.js || goto :err
goto :eof
:err
echo Build that bai.
exit /b 1
