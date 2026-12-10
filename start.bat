@echo off
chcp 65001 >nul
cd /d "%~dp0"
node server.js
if errorlevel 1 (
  echo.
  echo Не удалось запустить AutoSelect. Проверьте, что установлен Node.js 22.5 или новее.
  pause
)
