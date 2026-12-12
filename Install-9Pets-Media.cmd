@echo off
setlocal
cd /d "%~dp0" || exit /b 1
title 9Pets Media
echo Downloading and verifying 9Pets media packs. Allow about 5 GB of free space.
where python.exe >nul 2>nul
if errorlevel 1 (
    py -3 -X utf8 tools\install_media.py
) else (
    python -X utf8 tools\install_media.py
)
if errorlevel 1 (
    pause
    exit /b 1
)
call Start-9Pets.cmd
