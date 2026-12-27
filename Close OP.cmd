@echo off
title OP
cd /d "%~dp0"
node server\start.js stop
pause
