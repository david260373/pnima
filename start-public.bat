@echo off
setlocal
cd /d "%~dp0"

set "CLOUDFLARED=%TEMP%\pnima-deploy\cloudflared.exe"
if not exist "%CLOUDFLARED%" (
  echo מוריד cloudflared...
  if not exist "%TEMP%\pnima-deploy" mkdir "%TEMP%\pnima-deploy"
  curl -L --fail -o "%CLOUDFLARED%" https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe
)

echo.
echo מפעיל את פנימה מקומית על פורט 8765...
start "pnima-server" cmd /c "python -m http.server 8765"

timeout /t 2 /nobreak >nul
echo.
echo פותח מנהרה ציבורית. הקישור יופיע בעוד כמה שניות.
echo השאירו את החלונות פתוחים. סגירת החלון תעצור את הגישה מהאינטרנט.
echo.
"%CLOUDFLARED%" tunnel --url http://127.0.0.1:8765