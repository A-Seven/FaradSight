@echo off
setlocal
cd /d "%~dp0"
set "PYCMD="
where py >nul 2>nul
if not errorlevel 1 set "PYCMD=py -3"
if not defined PYCMD (
    where python >nul 2>nul
    if not errorlevel 1 set "PYCMD=python"
)
if not defined PYCMD goto NOPY
%PYCMD% start.py %*
if errorlevel 1 pause
exit /b 0
:NOPY
echo Python 3 not found. Install from https://www.python.org/downloads/
pause
exit /b 1
