@echo off
setlocal
chcp 65001 >nul
where py >nul 2>nul
if not errorlevel 1 (
  py -3 "%~dp0side_by_side_th04.py" --visual-diff %*
) else (
  python "%~dp0side_by_side_th04.py" --visual-diff %*
)
set "RESULT=%ERRORLEVEL%"
echo.
echo Capture finished. See the console output above for the visual diff report path.
pause
exit /b %RESULT%
