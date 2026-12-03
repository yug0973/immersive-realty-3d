@echo off
cd /d "%~dp0"
title MONOVERSE dev server
call npm run dev -- --open
pause
