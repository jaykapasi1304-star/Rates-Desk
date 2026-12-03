@echo off
rem Restarts the Rates Desk server: stops the copy running now (only Python processes running rdserver.py) and starts it again quietly, as at login.
cd /d "%~dp0"
echo Restarting Rates Desk...
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -like 'py*' -and $_.CommandLine -like '*rdserver.py*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"
timeout /t 3 /nobreak >nul
where pyw >nul 2>nul && (start "" pyw -3 rdserver.py --quiet) || (start "" pythonw rdserver.py --quiet)
