@echo off
setlocal
cd /d "%~dp0"
if not defined TM_VENV set "TM_VENV=.venv"
if not defined TM_PORT set "TM_PORT=8000"
if not exist "%TM_VENV%\Scripts\python.exe" (
    if defined TM_PYTHON (
        "%TM_PYTHON%" -m venv "%TM_VENV%" || exit /b 1
    ) else (
        where py >nul 2>nul
        if errorlevel 1 (
            python -m venv "%TM_VENV%" || exit /b 1
        ) else (
            py -3 -m venv "%TM_VENV%" || exit /b 1
        )
    )
)
"%TM_VENV%\Scripts\python.exe" -m pip install -r requirements.txt || exit /b 1
if not exist "ui\dist\index.html" (
    pushd ui
    call npm install || exit /b 1
    call npm run build || exit /b 1
    popd
)
echo Open http://127.0.0.1:%TM_PORT% in a WebGL-enabled browser.
"%TM_VENV%\Scripts\python.exe" -m uvicorn api:app --host 127.0.0.1 --port %TM_PORT%

