@echo off
rem Abre o app da Central de Estudos no Windows (duplo clique neste arquivo).
title Central de Estudos
cd /d "%~dp0"

where py >nul 2>nul
if %errorlevel%==0 (
  py -3 server.py --open
  goto fim
)
where python >nul 2>nul
if %errorlevel%==0 (
  python server.py --open
  goto fim
)

echo.
echo  Python nao encontrado.
echo  Instale em https://www.python.org/downloads/ e marque a opcao
echo  "Add python.exe to PATH" durante a instalacao. Depois abra este arquivo de novo.
echo.
pause
exit /b 1

:fim
if errorlevel 1 pause
