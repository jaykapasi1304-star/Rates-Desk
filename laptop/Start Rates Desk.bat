@echo off
title Rates Desk server
cd /d "%~dp0"
echo Starting Rates Desk at http://localhost:8787 ...
where py >nul 2>nul && (py -3 rdserver.py %*) || (python rdserver.py %*)
pause
