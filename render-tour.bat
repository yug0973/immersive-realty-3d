@echo off
setlocal
title MONOVERSE panorama render
cd /d "%~dp0tools\render" || goto fail

echo [1/5] Looking for the uv tool
call :finduv
if defined UV goto haveuv
echo Installing uv with winget...
winget install -e --id astral-sh.uv
call :finduv
if not defined UV goto nouv
:haveuv
echo Using "%UV%"

echo [2/5] Preparing the render environment with its own Python 3.11
".venv\Scripts\python.exe" -c "import sys; sys.exit(sys.version_info[:2] != (3, 11))" >nul 2>&1
if not errorlevel 1 goto haveenv
if exist ".venv" rmdir /s /q ".venv"
"%UV%" venv --python 3.11 --python-preference only-managed .venv
if errorlevel 1 goto fail
:haveenv
"%UV%" pip install --python ".venv\Scripts\python.exe" -r requirements.txt
if errorlevel 1 goto fail

echo [3/5] Backing up the current tour images
if exist "..\..\_tour_backup" goto backedup
xcopy "..\..\public\tour" "..\..\_tour_backup" /e /i /q /y
if errorlevel 1 goto fail
:backedup

echo [4/5] Checking the graphics card
set "RENDER_DEVICE="
nvidia-smi -L 2>nul | find /i "RTX" >nul
if not errorlevel 1 set "RENDER_DEVICE=OPTIX"
if defined RENDER_DEVICE echo NVIDIA RTX found, rendering on the GPU.
if not defined RENDER_DEVICE echo No RTX card found, rendering on the CPU. This can take many hours.

echo [5/5] Rendering. Keep the laptop plugged in and awake.
".venv\Scripts\python.exe" build.py --width 4096 --samples 64
if errorlevel 1 goto fail

echo.
echo Finished. Refresh the site with Ctrl+Shift+R.
pause
exit /b 0

:finduv
set "UV="
for /f "delims=" %%I in ('where uv 2^>nul') do if not defined UV set "UV=%%I"
if not defined UV if exist "%LOCALAPPDATA%\Microsoft\WinGet\Links\uv.exe" set "UV=%LOCALAPPDATA%\Microsoft\WinGet\Links\uv.exe"
if not defined UV for /f "delims=" %%I in ('dir /s /b "%LOCALAPPDATA%\Microsoft\WinGet\Packages\uv.exe" 2^>nul') do if not defined UV set "UV=%%I"
exit /b 0

:nouv
echo uv was installed but could not be found. Close this window and run the file again.
:fail
echo.
echo Stopped because of the error above. Copy that text and send it to Claude.
pause
exit /b 1
