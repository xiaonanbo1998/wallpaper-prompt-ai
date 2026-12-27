@echo off
start "backend" cmd /c "cd /d %~dp0backend && uv run uvicorn app.main:app --port 8000"
start "frontend" cmd /c "cd /d %~dp0frontend && npm run dev"
echo 后端 http://localhost:8000  前端 http://localhost:5173
