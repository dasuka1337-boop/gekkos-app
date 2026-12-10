# Android-App (APK) für Gekkos

Die App läuft auch ohne APK: Auf Android einfach in Chrome öffnen und «App installieren». Eine APK brauchst du nur, wenn du die App als Datei verteilen willst (z.B. per WhatsApp oder Download-Link), ohne Play Store.

## Der einfachste Weg: PWABuilder (nichts installieren)

Voraussetzung: Die App ist schon online (GitHub Pages, siehe `ANLEITUNG-START.md`).

1. Gehe auf <https://www.pwabuilder.com>.
2. Gib die Adresse ein: `https://dasuka1337-boop.github.io/gekkos-app/` und tippe «Start».
3. Wähle «Package for stores», dann «Android» und «Generate Package» (Option «Other Android» bzw. «Test package», keine Play-Store-Anmeldung nötig).
4. Lade die ZIP-Datei herunter. Darin liegt eine fertige `.apk`.
5. Weiter bei «APK auf den Handys installieren» unten.

Hinweis: Diese APK ist eine Hülle, die die Online-Seite anzeigt. Dafür braucht sie beim ersten Start Internet, danach funktioniert der Offline-Cache wie im Browser.

## Eigener Weg: Capacitor (APK mit eingebauten Dateien)

Diesen Weg brauchst du nur, wenn PWABuilder nicht reicht. Er dauert ca. 1 Stunde (Downloads).

### 1. Programme installieren (Windows)

1. **Node.js** (Version 24 oder neuer, «LTS» oder «Current»): <https://nodejs.org>. Installer durchklicken.
2. **Git for Windows** (bringt «Git Bash» mit, wird für das Kopier-Skript gebraucht): <https://git-scm.com/download/win>.
3. **Android Studio**: <https://developer.android.com/studio>. Beim ersten Start den Standard-Assistenten durchklicken (lädt das Android SDK).
4. Java (JDK 21) ist in Android Studio eingebaut, nichts extra nötig.

### 2. Projekt vorbereiten

Öffne «Git Bash» im Ordner `gekkos-app/android-build` (Rechtsklick im Ordner, «Open Git Bash here») und gib nacheinander ein:

```bash
bash copy-web.sh        # kopiert die App-Dateien in den Ordner www
npm install             # lädt Capacitor (einmalig)
npx cap add android     # erzeugt das Android-Projekt (einmalig)
npx cap sync            # überträgt www ins Android-Projekt
npx cap open android    # öffnet Android Studio
```

Wenn du die App später änderst: `bash copy-web.sh` und `npx cap sync` wiederholen, dann in Android Studio neu bauen.

### 3. APK bauen (Android Studio)

1. Warten, bis unten rechts «Gradle sync» fertig ist (beim ersten Mal einige Minuten).
2. Menü **Build > Build Bundle(s) / APK(s) > Build APK(s)**.
3. Unten rechts erscheint «APK(s) generated successfully». Klick auf **locate**.
4. Die Datei heisst `app-debug.apk` (Ordner `android/app/build/outputs/apk/debug/`). Für den Teamgebrauch reicht die Debug-Version.

## APK auf den Handys installieren

1. Die `.apk`-Datei aufs Handy schicken (WhatsApp, E-Mail, Download-Link, USB-Kabel).
2. Datei antippen. Android fragt: «Installation aus unbekannten Quellen erlauben?» Ja, für diese eine App (z.B. Chrome oder Dateien) zulassen.
3. «Installieren» antippen. Fertig, das Gekkos-Symbol erscheint.

## Anmeldung in der APK

Der Anmelde-Link aus der E-Mail öffnet sich im Browser, nicht in der APK. Trage deshalb in der App unter ⚙ den **6-stelligen Code aus der E-Mail** ein («Mit Code anmelden»). Damit der Code in der E-Mail steht, muss die E-Mail-Vorlage in Supabase `{{ .Token }}` enthalten (siehe `ANLEITUNG-START.md`).

## iPhone

Für iPhones gibt es keine APK. Dort: Safari > Teilen > «Zum Home-Bildschirm».
