@echo off
chcp 65001 >nul

rem ---- backend ----
cd /d "%~dp0backend"
if not exist ".venv\Scripts\uvicorn.exe" (
    echo [!] 后端未安装：请先执行 cd backend ^&^& uv sync
    pause
    exit /b 1
)
start "backend" cmd /c ".venv\Scripts\uvicorn.exe app.main:app --port 8000"

rem ---- frontend ----
cd /d "%~dp0frontend"
if not exist "node_modules" (
    echo [!] 前端未安装：请先执行 cd frontend ^&^& npm install
    pause
    exit /b 1
)
start "frontend" cmd /c "npm run dev"

echo 后端 http://localhost:8000  前端 http://localhost:5173
