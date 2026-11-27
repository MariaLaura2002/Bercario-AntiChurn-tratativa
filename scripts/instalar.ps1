# Instalação inicial (rodar uma vez). Uso, na raiz do AntiChurn: .\scripts\instalar.ps1
$raiz = Split-Path $PSScriptRoot -Parent
Write-Host "== Backend: criando .venv e instalando dependências ==" -ForegroundColor Cyan
Set-Location "$raiz\backend"
if (-not (Test-Path ".\.venv")) { python -m venv .venv }
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Write-Host "== Frontend: npm install ==" -ForegroundColor Cyan
Set-Location "$raiz\frontend"
npm install
Set-Location $raiz
Write-Host "Pronto. Use .\iniciar_tudo.ps1 ou os scripts separados." -ForegroundColor Green
