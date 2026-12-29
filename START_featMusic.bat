@echo off
chcp 65001 >nul
title featMusic
cd /d "%~dp0"

set "NODE_EXE=C:\Program Files\nodejs\node.exe"
if not exist "%NODE_EXE%" set "NODE_EXE=node"
set "PATH=C:\Program Files\nodejs;%~dp0bin;%PATH%"
set "NEXT_TELEMETRY_DISABLED=1"

echo.
echo   ● featMusic
echo   ──────────────────────────────────
echo   Запуск локального сервера http://127.0.0.1:3000 ...
echo.

if not exist "node_modules\next\dist\bin\next" (
  echo   Устанавливаю зависимости...
  call "C:\Program Files\nodejs\npm.cmd" install --no-audit --no-fund
)

if exist ".next\BUILD_ID" (
  start "" /b "%NODE_EXE%" "node_modules\next\dist\bin\next" start -p 3000 -H 127.0.0.1
) else (
  start "" /b "%NODE_EXE%" "node_modules\next\dist\bin\next" dev -p 3000 -H 127.0.0.1
)

timeout /t 1 /nobreak >nul
start "" "http://127.0.0.1:3000"
echo   Открываю браузер. Не закрывай это окно, пока слушаешь музыку.
echo.
pause
