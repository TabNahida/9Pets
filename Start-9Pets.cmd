@echo off
setlocal
cd /d "%~dp0" || exit /b 1
title 9Pets
echo 9Pets - http://127.0.0.1:8787/
echo Keep this window open while using 9Pets. Press Ctrl+C to stop.
where python.exe >nul 2>nul
if errorlevel 1 (
    py -3 -X utf8 -m pipeline serve --open
) else (
    python -X utf8 -m pipeline serve --open
)
if errorlevel 1 pause
