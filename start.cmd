@echo off
setlocal
cd /d "%~dp0" || exit /b 1
set "VIRTUAL_ENV="
set "UV_PROJECT_ENVIRONMENT="
set "PYTHONPATH="
set "PYTHONHOME="
set "MODELLOOP_VAR="
set "PORT="
where uv.exe >nul 2>&1
if errorlevel 1 (
  echo Install uv for Windows, then run start.cmd again. See https://docs.astral.sh/uv/
  exit /b 1
)
uv.exe sync --project backend --locked --no-dev
if errorlevel 1 exit /b 1
echo Open http://127.0.0.1:3116/ when the server is ready.
backend\.venv\Scripts\python.exe -I -X utf8 -m modelloop
exit /b %errorlevel%
