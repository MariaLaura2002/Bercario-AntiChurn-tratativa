# Inicia o React (Vite) na porta 5176. Uso: .\iniciar_front.ps1
Set-Location $PSScriptRoot
if (-not (Test-Path ".\node_modules")) { npm install }
npm run dev
