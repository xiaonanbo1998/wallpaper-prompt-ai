@echo off
rem ASCII-only on purpose: UTF-8 Chinese text in .bat breaks cmd parsing on Windows 10.
setlocal

rem ---- backend ----
cd /d "%~dp0backend"
if not exist ".venv\Scripts\uvicorn.exe" (
    echo [ERROR] backend not installed. Run: cd backend ^&^& uv sync
    pause
    exit /b 1
)
start "backend" cmd /c "(.venv\Scripts\uvicorn.exe app.main:app --port 8000) || (echo [ERROR] backend failed to start && pause)"

rem ---- frontend ----
cd /d "%~dp0frontend"
if not exist "node_modules" (
    echo [ERROR] frontend not installed. Run: cd frontend ^&^& npm install
    pause
    exit /b 1
)
start "frontend" cmd /c "(npm run dev) || (echo [ERROR] frontend failed to start && pause)"

echo backend  http://localhost:8000
echo frontend http://localhost:5173
