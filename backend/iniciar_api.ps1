# Inicia a API AntiChurn (porta 8000). Uso: .\iniciar_api.ps1
Set-Location $PSScriptRoot
if (Test-Path ".\.venv\Scripts\Activate.ps1") { . .\.venv\Scripts\Activate.ps1 }
elseif (Test-Path "C:\Dados\.venv\Scripts\Activate.ps1") { . C:\Dados\.venv\Scripts\Activate.ps1 }
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
