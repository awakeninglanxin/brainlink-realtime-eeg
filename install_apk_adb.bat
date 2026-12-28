@echo off
setlocal EnableExtensions
title BrainLink APK - One-click ADB Install
echo ============================================================
echo   BrainLink APK - One-click ADB Install (ADV-exempt channel)
echo ============================================================
echo.

rem 1) Locate adb (no non-ASCII literals in this script)
set "ADB="
if exist "%~dp0adb.exe" set "ADB=%~dp0adb.exe"
for /d %%D in ("E:\Program Files\vivo*") do (
    if not defined ADB if exist "%%~D\pcsuite\adb_41\adb.exe" set "ADB=%%~D\pcsuite\adb_41\adb.exe"
    if not defined ADB if exist "%%~D\pcsuite\adb\adb.exe" set "ADB=%%~D\pcsuite\adb\adb.exe"
)
if not defined ADB (
    for /f "delims=" %%A in ('where adb 2^>nul') do if not defined ADB set "ADB=%%A"
)
if not defined ADB (
    echo [ERROR] adb.exe not found.
    echo Download Android platform-tools and put adb.exe next to this script:
    echo   https://developer.android.com/studio/releases/platform-tools
    echo.
    pause
    exit /b 1
)
echo [OK] adb: %ADB%

rem 2) Locate signed APK (argument or first non-blank *.apk in this folder)
set "APK=%~1"
if not defined APK (
    for %%F in ("%~dp0*.apk") do (
        echo %%~nxF | findstr /i "unsign" >nul
        if errorlevel 1 if not defined APK set "APK=%%~F"
    )
)
if not defined APK (
    echo [ERROR] No signed APK found. Pass it as first argument or put it in this folder.
    echo.
    pause
    exit /b 1
)
echo [OK] apk : %APK%
echo.

rem 3) Check connected device
"%ADB%" devices
set "DEV="
for /f "skip=1 tokens=1,2" %%A in ('"%ADB%" devices') do (
    if "%%B"=="device" set "DEV=%%A"
)
if not defined DEV (
    echo.
    echo [ERROR] No authorized device found. On the phone:
    echo   1. Settings - System - Developer options - USB debugging: ON
    echo   2. Settings - Security - USB install via USB: ON
    echo   3. Connect USB, choose "Transfer files (MTP)", tap "Allow" on the RSA prompt
    echo   4. Disable "Install unknown apps / Malware install block" if still blocked
    echo.
    pause
    exit /b 1
)
echo [OK] device: %DEV%
echo.

rem 4) Install (ADB is an official ADV-exempt channel)
echo [..] Installing via adb install...
"%ADB%" install -r -d "%APK%"
set "RC=%ERRORLEVEL%"
echo.
if not "%RC%"=="0" (
    echo [..] adb install blocked (code %RC%). Trying shell pm install fallback...
    "%ADB%" push "%APK%" /data/local/tmp/brainlink_install.apk
    "%ADB%" shell "pm install -r -d /data/local/tmp/brainlink_install.apk"
    set "RC=%ERRORLEVEL%"
    if not "%RC%"=="0" (
        echo [..] Signature mismatch with old package; uninstalling old package and retrying...
        "%ADB%" shell "pm uninstall -k --user 0 com.yuanbao.brainlink"
        "%ADB%" shell "pm install -r -d /data/local/tmp/brainlink_install.apk"
        set "RC=%ERRORLEVEL%"
    )
)
echo.
if not "%RC%"=="0" (
    echo [ERROR] Install failed (code %RC%). Common causes:
    echo   - INSTALL_FAILED_USER_RESTRICTED: turn OFF "Install via USB" restrictions / iManager block
    echo   - INSTALL_FAILED_NO_MATCHING_ABIS: APK ABI mismatch
    echo   - INSTALL_FAILED_UPDATE_INCOMPATIBLE: uninstall existing app first, then retry
    echo.
    pause
    exit /b %RC%
)
echo [OK] Enabling and launching app...
"%ADB%" shell "pm enable com.yuanbao.brainlink"
"%ADB%" shell "am start -n com.yuanbao.brainlink/.MainActivity"
echo [OK] Verifying installed package path...
"%ADB%" shell pm path com.yuanbao.brainlink
echo.
echo ============================================================
echo   INSTALL OK - brainlink is on your device
echo ============================================================
echo.
pause
