#!/usr/bin/env bash
# Kopiert die App-Dateien aus dem Ordner darueber nach www/ (Capacitor webDir).
# Windows: in "Git Bash" ausfuehren (wird mit Git for Windows installiert) oder: bash copy-web.sh
set -euo pipefail
cd "$(dirname "$0")"
SRC=".."
rm -rf www && mkdir -p www
for f in index.html app.css manifest.webmanifest store.js sync.js app.js live.js stats.js training.js rink.js import.js \
         icon-192.png icon-512.png apple-touch-icon.png; do
  cp "$SRC/$f" "www/$f"
done
# Der Service Worker wird in der APK nicht gebraucht (Dateien liegen ohnehin lokal in der App).
echo "OK: $(ls www | wc -l) Dateien in android-build/www"
