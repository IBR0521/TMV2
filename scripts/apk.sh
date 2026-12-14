#!/usr/bin/env bash
#
# Build the driver app as an Android package you can install from a file.
#
# A web page may only read its position while it is on screen — the browsers
# agree on that and none of them will budge. A driver's phone spends the day in
# a cradle with the screen off. So the driver app is also shipped as a real
# Android app: the same screens, the same offline store, the same sync, inside
# a native shell that can keep a location service running.
#
#   pnpm apk            the app, pointed at the dev server on this laptop
#   pnpm apk --install  the same, pushed straight onto a plugged-in phone
#
# CAP_SERVER_URL points it somewhere else — the staging or production address
# once there is one. The default is localhost, which reaches this laptop
# through `adb reverse` and, being localhost, still counts as a secure origin,
# so the service worker and everything offline keeps working.
set -euo pipefail

cd "$(dirname "$0")/.."

# ---------------------------------------------------------------------------
# The toolchain
# ---------------------------------------------------------------------------
# Found rather than assumed, and named in the error when it is missing, so the
# failure tells you what to install instead of what Gradle could not do.
if [ -z "${JAVA_HOME:-}" ]; then
  for candidate in /opt/homebrew/opt/openjdk@21 /opt/homebrew/opt/openjdk \
                   /usr/local/opt/openjdk@21 "$HOME/Library/Java/JavaVirtualMachines/current"; do
    if [ -x "$candidate/bin/java" ]; then JAVA_HOME="$candidate"; break; fi
  done
fi

if [ -z "${JAVA_HOME:-}" ]; then
  echo "No Java. Install one:  brew install openjdk@21" >&2
  exit 1
fi
export JAVA_HOME

if [ -z "${ANDROID_HOME:-}" ]; then
  for candidate in "$HOME/Library/Android/sdk" /opt/homebrew/share/android-commandlinetools; do
    if [ -d "$candidate" ]; then ANDROID_HOME="$candidate"; break; fi
  done
fi

if [ -z "${ANDROID_HOME:-}" ]; then
  echo "No Android SDK. Install one:  brew install --cask android-commandlinetools" >&2
  exit 1
fi
export ANDROID_HOME
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export PATH="$ANDROID_HOME/platform-tools:$PATH"

echo "java: $JAVA_HOME"
echo "sdk:  $ANDROID_HOME"
echo "app:  ${CAP_SERVER_URL:-http://localhost:3000/d}"

# ---------------------------------------------------------------------------
# Build
# ---------------------------------------------------------------------------
# sync copies the fallback page and re-reads capacitor.config.ts, which is
# where CAP_SERVER_URL is picked up — so the address is baked in at build time
# and a build for the laptop can never be mistaken for one for production.
npx cap sync android

( cd android && ./gradlew --no-daemon assembleDebug )

APK="android/app/build/outputs/apk/debug/app-debug.apk"
[ -f "$APK" ] || { echo "Gradle finished but $APK is not there." >&2; exit 1; }

echo
echo "Built $APK ($(du -h "$APK" | cut -f1))"

# ---------------------------------------------------------------------------
# Onto the phone
# ---------------------------------------------------------------------------
if [ "${1:-}" = "--install" ]; then
  command -v adb >/dev/null || { echo "adb is not on PATH ($ANDROID_HOME/platform-tools)" >&2; exit 1; }

  adb devices | grep -q "device$" || {
    echo "No phone. Plug it in, turn on USB debugging, and allow the prompt on the screen." >&2
    exit 1
  }

  # Forwarding is only for a build pointed at this laptop. A build pointed at
  # a real address reaches it over the phone's own network, and forwarding
  # ports for it would be theatre — worse, the line it printed said the app
  # was wired to this machine when it was not.
  case "${CAP_SERVER_URL:-http://localhost:3000/d}" in
    *localhost*|*127.0.0.1*)
      # The phone's own localhost becomes this laptop's. It is what lets the
      # app reach a dev server with no network setup, and localhost is a
      # secure origin, so the service worker installs exactly as it would in
      # production.
      #
      # Both ports, and the second one is the one that is easy to forget. The
      # app comes from Next.js on 3000, but signing in does not go through
      # Next.js at all: the browser talks to Supabase Auth directly, on 54321.
      # Forward only 3000 and you get a login screen that renders perfectly
      # and then says the email and password do not match an account — because
      # the request went to the phone's own loopback, where nothing is
      # listening. Storage uploads and the live Today feed go the same way.
      adb reverse tcp:3000 tcp:3000 >/dev/null

      SUPABASE_PORT="$(
        grep -E '^NEXT_PUBLIC_SUPABASE_URL=' .env.local 2>/dev/null \
          | sed -E 's|.*://[^:/]+:([0-9]+).*|\1|' \
          | grep -E '^[0-9]+$' || true
      )"

      if [ -n "${SUPABASE_PORT:-}" ]; then
        adb reverse "tcp:$SUPABASE_PORT" "tcp:$SUPABASE_PORT" >/dev/null
        echo "forwarded: 3000 (the app) and $SUPABASE_PORT (sign-in, uploads, live updates)"
      else
        echo "NEXT_PUBLIC_SUPABASE_URL names no local port, so only 3000 is forwarded." >&2
      fi
      ;;
    *)
      echo "Pointed at ${CAP_SERVER_URL}, so nothing is forwarded: the phone"
      echo "reaches it over its own network and does not need this laptop."
      ;;
  esac

  adb install -r "$APK"
  echo "Installed. Open TruckMates Driver on the phone."
else
  echo "Copy it to the phone and tap it, or re-run with --install while it is plugged in."
fi
