$ErrorActionPreference = "Stop"

$Projeto = "C:\Dados\10_antichurn\AntiChurn"
$Backend = Join-Path $Projeto "backend"
$Frontend = Join-Path $Projeto "frontend"

if (-not (Test-Path (Join-Path $Backend "iniciar_api.ps1"))) {
    Write-Host "Nao foi localizado: $Backend\iniciar_api.ps1" -ForegroundColor Red
    Read-Host "Pressione Enter para fechar"
    exit 1
}

if (-not (Test-Path (Join-Path $Frontend "package.json"))) {
    Write-Host "Nao foi localizado: $Frontend\package.json" -ForegroundColor Red
    Read-Host "Pressione Enter para fechar"
    exit 1
}

# Localiza primeiro a interface utilizada pela rota padrao do Windows.
$Ip = $null
try {
    $Rota = Get-NetRoute -AddressFamily IPv4 -DestinationPrefix "0.0.0.0/0" -ErrorAction Stop |
        Where-Object { $_.NextHop -ne "0.0.0.0" } |
        Sort-Object -Property RouteMetric, InterfaceMetric |
        Select-Object -First 1

    if ($Rota) {
        $Ip = Get-NetIPAddress -AddressFamily IPv4 -InterfaceIndex $Rota.InterfaceIndex -ErrorAction SilentlyContinue |
            Where-Object {
                $_.IPAddress -notlike "127.*" -and
                $_.IPAddress -notlike "169.254.*" -and
                $_.AddressState -eq "Preferred"
            } |
            Select-Object -First 1 -ExpandProperty IPAddress
    }
}
catch {
    $Ip = $null
}

# Plano B para ambientes corporativos com VPN ou metricas de rota especiais.
if (-not $Ip) {
    $Ip = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object {
            $_.IPAddress -notlike "127.*" -and
            $_.IPAddress -notlike "169.254.*" -and
            $_.AddressState -eq "Preferred" -and
            $_.PrefixOrigin -ne "WellKnown"
        } |
        Sort-Object -Property InterfaceMetric |
        Select-Object -First 1 -ExpandProperty IPAddress
}
if (-not $Ip) {
    Write-Host "Nao foi possivel identificar o IPv4 da rede local." -ForegroundColor Red
    Write-Host "Confirme se o computador esta conectado ao Wi-Fi ou cabo corporativo."
    Read-Host "Pressione Enter para fechar"
    exit 1
}

# Libera somente a porta do frontend no Firewall do Windows.
# Se o PowerShell nao estiver como administrador, o site ainda pode iniciar,
# mas outros computadores podem nao conseguir acessar ate a regra ser criada.
$Regra = "AntiChurn Vite Rede Local 5176"
try {
    if (-not (Get-NetFirewallRule -DisplayName $Regra -ErrorAction SilentlyContinue)) {
        New-NetFirewallRule -DisplayName $Regra -Direction Inbound -Action Allow `
            -Protocol TCP -LocalPort 5176 -Profile Domain,Private | Out-Null
        Write-Host "Regra do Firewall criada para a porta 5176." -ForegroundColor Green
    }
}
catch {
    Write-Host "Aviso: nao foi possivel criar a regra do Firewall automaticamente." -ForegroundColor Yellow
    Write-Host "Abra este script como administrador ou libere a porta TCP 5176 nos perfis Dominio e Privado." -ForegroundColor Yellow
}

$ComandoBackend = "Set-Location '$Backend'; Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force; .\iniciar_api.ps1"
$ComandoFrontend = "Set-Location '$Frontend'; npm.cmd run dev -- --host 0.0.0.0 --port 5176"

Start-Process powershell.exe -ArgumentList "-NoExit", "-ExecutionPolicy", "Bypass", "-Command", $ComandoBackend
Start-Sleep -Seconds 3
Start-Process powershell.exe -ArgumentList "-NoExit", "-ExecutionPolicy", "Bypass", "-Command", $ComandoFrontend
Start-Sleep -Seconds 3

$Url = "http://${Ip}:5176/"
Write-Host ""
Write-Host "CENTRAL ANTICHURN DISPONIVEL NA REDE" -ForegroundColor Green
Write-Host "Endereco para acesso: $Url" -ForegroundColor Cyan
Write-Host ""
Write-Host "Mantenha abertas as duas janelas: API e Vite." -ForegroundColor Yellow
Write-Host "Todos os acessos usam o banco salvo neste computador." -ForegroundColor Yellow
Write-Host "Para encerrar o site, pressione Ctrl+C nas duas janelas." -ForegroundColor Yellow
Write-Host ""

Start-Process $Url
Read-Host "Pressione Enter para fechar somente esta janela de inicializacao"
