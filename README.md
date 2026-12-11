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

Alles liegt in `localStorage` (ein JSON-Objekt, Schlüssel `gekkos.data`, Schema-Version 5). Der Coach kann unter ⚙ die Daten als JSON exportieren und per Chat/Mail teilen; andere importieren die Datei (ersetzt die lokalen Daten). Beim ersten Start werden Demo-Daten erzeugt. Bei Änderungen an App-Dateien in `sw.js` die Konstante `CACHE` hochzählen, sonst bleibt die alte Version im Cache.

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

## Gegner-Datenbank

- Import unter ⚙ «Gegner-Datenbank importieren» (`gegner-db.json`, Format `gekkos-gegner` v1, erzeugt von der Gegneranalyse; Beispiel in `samples/`). Vorschau mit Zahlen, dann Ersetzen von Gegnern, Spielen und Ereignissen.
- Spiel-Termine werden automatisch einem Gegner zugeordnet (`matchNames` als Teilstring im Titel, oder `spiele[].appEventId`). Ansicht «Gegner» über den Knopf im Termine-Kopf oder «Gegner-Info» im Spiel-Termin: Bilanz, Scouting, Spieler, Spiele, Videos-Links, Schusskarte des Gegners.
- Sync: Gegner (inkl. Zusatzfelder in `notes`) und `events.opponent_id` werden synchronisiert. `opponentGames` und `opponentEvents` bleiben nur lokal (nicht in Supabase, nur im JSON-Export). Schema 6.

## Team-Synchronisation (optional)

Ohne Einrichtung läuft die App rein lokal. Mit Supabase (nur `fetch`, kein SDK, kein CDN) werden Termine, Zu-/Absagen, Kader, Spiel-Ereignisse, Übungen und Pläne zwischen Geräten abgeglichen.

- `supabase/schema.sql`: Tabellen (`teams`, `members`, `invites`, `players`, `events`, `rsvps`, `game_logs`, `drills`, `plans`, `opponents`), Row Level Security, `create_team()`, `join_team(code)`. `opponents` ist die Schnittstelle zur separaten Gegneranalyse (Beschreibung am Ende der Datei).
- `sync.js`: Login per E-Mail-Link oder Code (OTP), Beitritt per Einladungscode, Sync-Engine (Pull `updated_at > Cursor`, Push aus Dirty-Queue, Last-write-wins, Zusagen pro Spieler-Zeile). Die Zuordnung lokal <-> Tabelle steht an einer Stelle (`MAP`). Sync bei Start, beim Sichtbarwerden, jede Minute, kurz nach einer Änderung und per Knopf unter ⚙.
- Sync-Zustand und Sitzung liegen in `localStorage` unter `gekkos.sync`, nicht im Daten-Export.
- Einrichtung: `ANLEITUNG-START.md`. Android-APK: `android-build/ANLEITUNG-APK.md`.


## Vereinsdaten und Spielplan (Schema 7)

- **Einstellungen > Vereinsdaten laden**: ersetzt Demo-Daten durch den Kader 2026 (`data/kader-2026.json`, offizielle Verbandsstatistik in `player.official`), die Gegner-Datenbank (`data/gegner-db.json`) und die 25 Spiele 2026 als vergangene Termine mit Resultat (`event.result`). Nummern und Positionen sind offen und werden vom Coach nachgetragen. Übungen bleiben.
- **Stats > Verband 2026**: offizielle Tabelle, sortierbar.
- **Spielplan importieren (.ics)**: Teamkalender von https://inline-hockey.ch/games/exportiCal/t/2169 herunterladen und in den Einstellungen importieren. Zuordnung über UID (`event.icalUid`), sonst Datum und Titel. Testdatei: `samples/test-spielplan.ics`.
- Hinweis: `official`, `result`, `icalUid` und `note` sind lokal und werden von der Supabase-Synchronisation noch nicht übertragen.
