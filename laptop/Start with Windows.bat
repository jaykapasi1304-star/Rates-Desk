@echo off
cd /d "%~dp0"
set "S=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Rates Desk server.bat"
> "%S%" echo @echo off
>> "%S%" echo cd /d "%~dp0"
>> "%S%" echo where pyw ^>nul 2^>nul ^&^& start "" pyw -3 rdserver.py --quiet ^|^| start "" pythonw rdserver.py --quiet
echo Rates Desk will now start quietly every time you log in to Windows.
echo The nightly jobs run at 02:37 IST if the laptop is on, otherwise as soon as it wakes.
echo To stop this, delete: "%S%"
pause
