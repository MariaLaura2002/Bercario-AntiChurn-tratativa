# Abre DUAS janelas do PowerShell: 1) API  2) React. Fechar a janela = encerrar o serviço.
$raiz = $PSScriptRoot
Start-Process powershell -ArgumentList "-NoExit", "-ExecutionPolicy", "Bypass", "-File", "`"$raiz\backend\iniciar_api.ps1`""
Start-Sleep -Seconds 3
Start-Process powershell -ArgumentList "-NoExit", "-ExecutionPolicy", "Bypass", "-File", "`"$raiz\frontend\iniciar_front.ps1`""
Write-Host "API:   http://127.0.0.1:8000/docs"
Write-Host "React: http://localhost:5173  (a base leva ~10-20 s para carregar na 1a vez)"
