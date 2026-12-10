# Import-Format «gekkos-events» (KI-Videoanalyse)

Dieses Format liefert das lokale Analyse-Tool (läuft auf dem PC des Coaches). Die App importiert es unter ⚙ Einstellungen, «KI-Analyse importieren» (Datei `.json` oder `.csv`). Eine Beispieldatei liegt in `samples/ki-beispiel.json`.

## JSON

```json
{
  "format": "gekkos-events", "version": 1,
  "game":  {"date": "2026-12-03", "opponent": "Basel Bulldogs", "eventId": "(optional, App-ID des Termins)"},
  "video": {"url": "(optional, NAS-Link)", "half": 1, "offsetSec": 12.5},
  "events": [
    {"half": 1, "clockSec": 754.2, "videoSec": 766.7, "type": "shot_on_goal", "team": "home",
     "player": 17, "assists": [9], "onIce": [4, 9, 17, 22, 1], "x": 0.82, "y": 0.41, "confidence": 0.87, "note": ""}
  ]
}
```

| Feld | Pflicht | Bedeutung |
|---|---|---|
| `format`, `version` | ja | Immer `"gekkos-events"` und `1`. |
| `game.eventId` | nein | ID des App-Termins (steht im JSON-Export der App). Hat Vorrang. |
| `game.date`, `game.opponent` | nein | Zuordnung per Datum (`YYYY-MM-DD`) und Gegnername (Teilstring im Termintitel, ohne Gross-/Kleinschreibung). Ohne Treffer wählt man das Spiel in der Vorschau von Hand. |
| `video.url` | nein | Link zur Videodatei. Wird dem Termin als Video hinzugefügt, falls die URL dort noch nicht vorkommt. |
| `video.half` | nein | Spielteil, den das Video zeigt (fehlt: ganzes Spiel). |
| `video.offsetSec` | nein | Sekunde im Video, bei der die Spieluhr des Teils auf 00:00 steht. |
| `events[].half` | ja (Default `video.half`, sonst 1) | Spielteil (1, 2, ...). |
| `events[].clockSec` | siehe unten | Spielzeit im Teil in Sekunden (Uhr, wie im Live-Log). |
| `events[].videoSec` | siehe unten | Sekunde im Video. |
| `events[].type` | ja | Siehe Tabelle unten. |
| `events[].team` | ja | `"home"` (Gekkos) oder `"away"` (Gegner). |
| `events[].player` | nein | Trikotnummer (Schütze / Hauptspieler, nur bei `home`). |
| `events[].assists` | nein | Trikotnummern der Assists (bei Toren, max. 2). |
| `events[].onIce` | nein | Trikotnummern auf dem Feld (4 Feldspieler + Goalie). Die Goalie-Nummer wird als Goalie erkannt, der Rest als Linie (für +/-). |
| `events[].x`, `y` | nein | Schussposition, 0..1 (siehe Koordinaten). |
| `events[].confidence` | nein | 0..1; fehlt es, gilt 1. |
| `events[].note` | nein | Freitext. |

**Zeit:** Entweder `clockSec` oder `videoSec` muss vorhanden sein. Fehlt `clockSec`, gilt `clockSec = videoSec - video.offsetSec` (der Offset ist in der Vorschau korrigierbar). Ist `video.half` gesetzt und gehört das Ereignis zu einem anderen Teil, kann es nur mit `clockSec` importiert werden.

**Koordinaten:** `x` läuft in Angriffsrichtung von 0 bis 1, `y` quer dazu (0 = links, 1 = rechts in Angriffsrichtung gesehen). `x = 1` ist **immer das Tor, auf das geschossen wird**: bei `team: "home"` das Gegnertor, bei `team: "away"` unser Tor. Die Spielrichtung pro Teil muss das Tool also selbst herausrechnen. Feld 40 x 20 m, Torlinie bei x = 0.925 (37 m).

## Typ-Mapping

| `type` | `team: "home"` wird zu | `team: "away"` wird zu |
|---|---|---|
| `goal` | Tor | Gegentor |
| `shot_on_goal` | Schuss aufs Tor | Schuss aufs Tor (Gegner) |
| `shot_missed` | Schuss daneben/geblockt (daneben) | dito (Gegner) |
| `shot_blocked` | Schuss daneben/geblockt (geblockt) | dito (Gegner) |
| `faceoff_won` | Bully gewonnen | Bully verloren |
| `faceoff_lost` | Bully verloren | Bully gewonnen |
| `turnover` | Ballverlust | übersprungen |
| `takeaway` | Ballgewinn | übersprungen |
| `penalty` | Strafe | übersprungen |
| `save` | Parade | übersprungen |

Unbekannte Typen werden ignoriert und in der Vorschau gezählt. `x`/`y` werden nur bei Toren und Schüssen übernommen. Bei Gegenschüssen und Gegentoren werden keine Spieler gespeichert.

## CSV

Kopfzeile (Komma oder Semikolon, UTF-8, Felder bei Bedarf in Anführungszeichen):

```
half,clockSec,videoSec,type,team,player,assists,onIce,x,y,confidence,note
1,203.0,,goal,home,9,7,7|9|3|4|1,0.84,0.5,0.93,
1,,1024.5,shot_on_goal,home,19,,7|9|3|4|1,0.79,0.62,0.5,nur Videozeit
```

Listen (`assists`, `onIce`) werden mit `|` getrennt. Die CSV enthält keine Spiel- und Video-Angaben: Das Spiel wählt man in der Vorschau, der Video-Offset (für `videoSec`) ist dort ebenfalls einstellbar.

## Ablauf in der App

1. Datei wählen. Die App ordnet das Spiel zu (eventId, sonst Datum + Gegner) und zeigt eine **Vorschau**: Anzahl pro Ereignistyp, Zahl der Ereignisse mit niedriger Konfidenz (Schwelle einstellbar, Standard 0.6), Duplikate.
2. «nur hohe Konfidenz» lässt alle Ereignisse unter der Schwelle weg.
3. **Duplikate:** ein bereits vorhandenes Ereignis gleichen Typs im selben Teil innerhalb von ±3 s. Sie werden standardmässig übersprungen.
4. Importierte Ereignisse erhalten `source: "ki"`, sind im Log mit «KI» markiert und in der Statistik über «Quelle» filterbar. Ist `video.url` angegeben, wird das Video dem Termin hinzugefügt.

## Export aus der App

Der Coach kann die Ereignisse eines Spiels im selben Format exportieren: im Termin (Spiel) oder in der Statistik (einzelnes Spiel) über «Ereignisse exportieren». Optionen: Format JSON oder CSV (Spalten wie oben), Quelle (alle / manuell / KI), «KI nur ab Konfidenz». Ausgabe als Download oder in die Zwischenablage.

- App-Typen werden zurückgemappt (Gegentor = `goal` mit `team: "away"`); `clockSec` ist die Spieluhr, `confidence` steht nur bei KI-Ereignissen, zusätzlich `source` (`live`, `assistent`, `ki`; ignoriert der Import).
- Das JSON enthält `game` (Datum, Gegner, `eventId`) und `video` (URL, Teil, Offset des ersten Spiel-Videos, nicht der Highlights).
- Ein Re-Import der exportierten Datei ergibt nur Duplikate.
- Gedacht als Eingabe für den Highlights-Befehl des lokalen Video-Tools (Ereigniszeiten, Spieler und Tore pro Spiel).

Videos haben die Art «Spiel» oder «Highlights». Highlights werden separat aufgelistet, haben keinen Spielbeginn-Offset und werden nicht für ▶ im Log verwendet.
