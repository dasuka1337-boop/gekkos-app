# Gekkos Team (PWA-Prototyp)

Offline-fähige Web-App für das Inline-Hockey-Team Gekkos (Nationalliga B): Termine mit An-/Abmeldung, Kader, Live-Tagging im Spiel, Statistik und Trainingsplanung. Reines HTML/CSS/JS, kein Build-Schritt, keine externen Abhängigkeiten.

## Lokal testen

```bash
cd gekkos-app
python3 -m http.server 8000
```

Dann `http://localhost:8000` im Browser öffnen. Der Service Worker braucht `localhost` oder HTTPS (über `file://` läuft die App, aber ohne Offline-Cache). Für Tests auf dem Handy im gleichen WLAN: `http://<IP-des-Rechners>:8000` (installieren/offline geht dort nur mit HTTPS, z.B. via GitHub Pages, Netlify oder Cloudflare Pages).

## Installieren

- **iPhone (Safari):** Seite öffnen, Teilen-Symbol antippen, «Zum Home-Bildschirm» wählen, «Hinzufügen».
- **Android (Chrome):** Menü (drei Punkte), «App installieren» bzw. «Zum Startbildschirm hinzufügen».

## Bedienung in Kürze

- **⚙ (oben rechts):** Rolle («Ich bin» Coach oder Spieler), Länge der Spielteile, Export/Import/Reset.
- **Termine:** Karte antippen für Details. Spieler sagen zu/ab (mit Grund). Coach legt Termine an, bearbeitet sie und kann Status einzelner Spieler durch Antippen ändern.
- **Live:** Spiel wählen, Linie (4 Feldspieler + Goalie) setzen, Uhr starten, Ereignisse antippen. Bei «Tor»: Schütze, dann bis zu 2 Assists. Jedes Ereignis speichert Spielzeit und Echtzeit (ISO) fürs Video. «CSV-Export» liefert `game, half, game_clock, wall_time, type, players` (erste Nummer = Schütze/Hauptspieler).
- **Live, Assistent:** Umschalter «Assistent» oben im Live-Tab für eine zweite Person. Position auf dem Rink antippen, Ergebnis (Tor, aufs Tor, daneben, geblockt) und Team wählen, bei Gekkos optional die Schützennummer. Das Ereignis wird wie ein normales Log-Ereignis gespeichert (plus `x`, `y`, `source: "assistent"`). «⇄ Richtung» dreht die Angriffsrichtung des aktuellen Teils (Standard: 1. Teil nach rechts, 2. nach links). Der Assistent hat eine eigene Uhr (Start/Pause), die man mit dem Spiel abgleicht.
- **Stats:** Schusskarte (Saison oder Spiel, Filter Gekkos/Gegner/Spieler) mit Zonen-Tabelle (Slot, Halbfeld, Distanz); «Quelle» filtert alle Stats auf manuell oder KI. Spaltenköpfe antippen zum Sortieren; oben Saison oder einzelnes Spiel wählen. Schussquote = Tore/Schüsse, Fangquote = Paraden/(Paraden + Gegentore), +/- zählt die Feldspieler der Linie bei Toren/Gegentoren.
- **Training:** Übungsbibliothek und Plan pro Training (Reihenfolge, Gesamtdauer, Endzeit).

## Daten

Alles liegt in `localStorage` (ein JSON-Objekt, Schlüssel `gekkos.data`, Schema-Version 4). Der Coach kann unter ⚙ die Daten als JSON exportieren und per Chat/Mail teilen; andere importieren die Datei (ersetzt die lokalen Daten). Beim ersten Start werden Demo-Daten erzeugt. Bei Änderungen an App-Dateien in `sw.js` die Konstante `CACHE` hochzählen, sonst bleibt die alte Version im Cache.

## KI-Analyse importieren

Unter ⚙ «KI-Analyse importieren» lassen sich Ereignisse aus der lokalen Videoanalyse (JSON oder CSV) einem Spiel hinzufügen, mit Vorschau, Konfidenz-Schwelle und Duplikat-Erkennung. Format und Typ-Mapping: `IMPORT-FORMAT.md`, Testdatei: `samples/ki-beispiel.json` (Datum 2026-12-03, passt nur am Tag der Demo-Daten; sonst Spiel in der Vorschau wählen).

## Ereignisse exportieren

Coach: im Spiel-Termin oder in der Statistik (einzelnes Spiel) «Ereignisse exportieren» (JSON/CSV, Filter Quelle und Konfidenz, Herunterladen oder Kopieren). Gleiches Format wie der Import (`IMPORT-FORMAT.md`), gedacht für den Highlights-Befehl des lokalen Video-Tools.

## Videos vom NAS

1. Auf dem NAS einen Freigabelink erstellen. Synology: File Station, Rechtsklick auf die Videodatei, «Freigeben», Link kopieren (ohne Passwort oder mit). QNAP: File Station, Datei wählen, «Teilen».
2. Videos haben die Art «Spiel» oder «Highlights» (eigene Gruppe, ohne Spielbeginn, nie für ▶). In der App (als Coach): Termin öffnen, «+ Video», Bezeichnung (z.B. «1. Drittel»), Link, Teil und Spielbeginn eintragen.
3. Spielbeginn setzen: «Ansehen» öffnen, Video bis zum Anpfiff des Teils laufen lassen und «Spielbeginn hier setzen» drücken. Danach springt jedes ▶ im Live-Log und in der Statistik (pro Spiel) 5 Sekunden vor das Ereignis.

Hinweise:
- Für die Wiedergabe in der App muss der Link direkt auf die Videodatei zeigen (MP4/H.264 ist am besten). Sonst «Im Browser öffnen / Herunterladen» nutzen.
- Der NAS-Upload von 100 Mbit/s reicht für etwa 5 bis 10 gleichzeitige HD-Zuschauer.
- Datenschutz: Jeder mit dem Link hat Zugriff. Wenn möglich Ablaufdatum und/oder Passwort setzen.

## Später: APK mit Capacitor

```bash
npm init -y
npm i @capacitor/core @capacitor/cli @capacitor/android
npx cap init "Gekkos Team" ch.gekkos.team --web-dir=.
npx cap add android
npx cap sync
npx cap open android   # Android Studio: Build > Build APK(s)
```

Hinweis: `--web-dir=.` kopiert den ganzen Ordner; besser die App-Dateien in einen Unterordner `www/` legen und `--web-dir=www` nutzen. Für iOS analog `@capacitor/ios` (Mac mit Xcode nötig).

## Nächste Schritte: Sync mit Supabase

1. Supabase-Projekt anlegen; Tabellen `players`, `events`, `rsvps`, `exercises`, `game_events` (entsprechend dem JSON-Schema in `store.js`).
2. Auth (E-Mail-Magic-Link) und Row-Level-Security: Coach darf schreiben, Spieler nur eigene Zu-/Absagen.
3. `store.js` um `Store.sync()` erweitern: lokal weiterhin zuerst schreiben (offline-first), Änderungen mit Zeitstempel in eine Queue legen und bei Verbindung hochladen; Realtime-Abos für Termine und Zusagen.
4. Optional: Web-Push für Terminerinnerungen, Videosynchronisation über die `wall_time`-Spalte.
