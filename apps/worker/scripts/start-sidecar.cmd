@echo off
setlocal
cd /d "%~dp0..\tts-sidecar"
if not exist ".venv\Scripts\python.exe" (
  echo [NovelVerse] Missing .venv in apps\worker\tts-sidecar. Create it with: uv venv --python 3.11 .venv
  exit /b 1
)
".venv\Scripts\python.exe" server.py
