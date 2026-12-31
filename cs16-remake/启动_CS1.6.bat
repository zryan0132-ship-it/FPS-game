@echo off
chcp 65001 >nul
title Counter-Strike 1.6 Desktop Launcher
echo 正在启动 Counter-Strike 1.6 桌面独立版...
powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0launcher\server.ps1" -LaunchApp
