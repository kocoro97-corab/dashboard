@echo off
REM Start the Toss read-only relay on the home PC. Closing this window stops it.
cd /d "%~dp0"
node --env-file=toss-relay.env server.mjs
pause
