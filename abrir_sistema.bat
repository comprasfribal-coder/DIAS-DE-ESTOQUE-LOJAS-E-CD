@echo off
cd /d "%~dp0"
echo Iniciando servidor local para Dias de Estoque...
start "" http://localhost:8080/index.html
python -m http.server 8080
pause
