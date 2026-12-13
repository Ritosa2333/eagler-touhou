@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
set "PYMODE="
py -3 -c "import sys; raise SystemExit(0 if sys.version_info >= (3, 10) else 1)" >nul 2>nul
if not errorlevel 1 set "PYMODE=PY"
if not defined PYMODE (
    python -c "import sys; raise SystemExit(0 if sys.version_info >= (3, 10) else 1)" >nul 2>nul
    if not errorlevel 1 set "PYMODE=PYTHON"
)
if not defined PYMODE (
    echo [错误] 没有找到 Python 3.10+。
    echo   请安装 Python 3：winget install Python.Python.3.12
    echo   或 https://www.python.org/downloads/windows/
    pause
    exit /b 1
)
if "%PYMODE%"=="PY" (
    py -3 "%~dp0record_dosbox_th04.py" %*
) else (
    python "%~dp0record_dosbox_th04.py" %*
)
set "RC=%ERRORLEVEL%"
echo.
pause
exit /b %RC%
