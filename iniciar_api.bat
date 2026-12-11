@echo off
title Bercario AntiChurn - Inicializador
 
cd /d "%~dp0"
 
echo ==========================================
echo   BERCARIO ANTICHURN - INICIALIZANDO
echo ==========================================
echo.
 
echo [1/2] Iniciando API...
start "API - Bercario AntiChurn" powershell.exe -NoExit -ExecutionPolicy Bypass -File "%~dp0backend\iniciar_api.ps1"
 
timeout /t 3 /nobreak >nul
 
echo [2/2] Iniciando React...
start "React - Bercario AntiChurn" powershell.exe -NoExit -ExecutionPolicy Bypass -File "%~dp0frontend\iniciar_front.ps1"
 
echo.
echo ==========================================
echo   SERVICOS INICIADOS
echo ==========================================
echo.
echo API:
echo http://127.0.0.1:8007/docs
echo.
echo React:
echo http://localhost:5176
echo.
echo Fechar a janela da API ou React encerra
echo o respectivo servico.
echo.
echo Esta janela pode ser fechada.
echo ==========================================
 
pause
 