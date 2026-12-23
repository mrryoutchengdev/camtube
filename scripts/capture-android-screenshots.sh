#!/usr/bin/env bash
set -euo pipefail

APK_PATH="${1:-android/app/build/outputs/apk/debug/app-debug.apk}"
OUT_DIR="${2:-android-screenshots}"
PACKAGE_NAME="com.camtube.webapp"
MAIN_ACTIVITY="${PACKAGE_NAME}/.MainActivity"

if [ ! -f "$APK_PATH" ]; then
  echo "Error: APK not found at $APK_PATH"
  exit 1
fi

mkdir -p "$OUT_DIR"

echo "Waiting for emulator package manager..."
adb wait-for-device
for _ in $(seq 1 60); do
  if [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; then
    break
  fi
  sleep 2
done

# Disable animations for deterministic screenshots
adb shell settings put global window_animation_scale 0 || true
adb shell settings put global transition_animation_scale 0 || true
adb shell settings put global animator_duration_scale 0 || true
adb shell input keyevent 82 || true # Wake/dismiss keyguard if present

echo "Installing $APK_PATH..."
adb install -r -g "$APK_PATH"

set_nav_mode() {
  local mode="$1"
  if [ "$mode" = "3button" ]; then
    adb shell cmd overlay disable com.android.internal.systemui.navbar.gestural >/dev/null 2>&1 || true
    adb shell cmd overlay enable com.android.internal.systemui.navbar.threebutton >/dev/null 2>&1 || true
  else
    adb shell cmd overlay disable com.android.internal.systemui.navbar.threebutton >/dev/null 2>&1 || true
    adb shell cmd overlay enable com.android.internal.systemui.navbar.gestural >/dev/null 2>&1 || true
  fi
  sleep 2
}

set_night_mode() {
  local mode="$1"
  if [ "$mode" = "dark" ]; then
    adb shell cmd uimode night yes >/dev/null 2>&1 || true
  else
    adb shell cmd uimode night no >/dev/null 2>&1 || true
  fi
  sleep 2
}

capture_case() {
  local nav="$1"
  local theme="$2"
  local file_name="$3"

  echo "=== Capturing: nav=${nav}, theme=${theme} -> ${file_name} ==="
  set_nav_mode "$nav"
  set_night_mode "$theme"

  adb shell am force-stop "$PACKAGE_NAME" || true
  sleep 1
  adb shell am start -W -n "$MAIN_ACTIVITY" >/dev/null 2>&1 || adb shell am start -n "$MAIN_ACTIVITY"
  # Give WebView time to initialize and render initial layout
  sleep 10

  adb exec-out screencap -p > "${OUT_DIR}/${file_name}"
  test -s "${OUT_DIR}/${file_name}" || {
    echo "Error: Screenshot ${file_name} is empty"
    exit 1
  }
  echo "Saved ${OUT_DIR}/${file_name} ($(stat -c%s "${OUT_DIR}/${file_name}") bytes)"
}

capture_case "3button" "light" "01-light-3button-home.png"
capture_case "3button" "dark" "02-dark-3button-home.png"
capture_case "gesture" "light" "03-light-gesture-home.png"
capture_case "gesture" "dark" "04-dark-gesture-home.png"

{
  echo "=== Device Properties ==="
  echo "SDK: $(adb shell getprop ro.build.version.sdk | tr -d '\r')"
  echo "Release: $(adb shell getprop ro.build.version.release | tr -d '\r')"
  echo "Model: $(adb shell getprop ro.product.model | tr -d '\r')"
  echo ""
  echo "=== Window Size & Density ==="
  adb shell wm size || true
  adb shell wm density || true
  echo ""
  echo "=== Window Insets Snapshot ==="
  adb shell dumpsys window displays | head -n 60 || true
  echo ""
  echo "=== Nav Bar Overlays ==="
  adb shell cmd overlay list | grep -i navbar || true
} > "${OUT_DIR}/window-info.txt" 2>&1

ls -lh "$OUT_DIR"
