# Gekkos-App: Schritt für Schritt starten

Alles ist vorbereitet. Es fehlen nur ein paar Klicks von dir. Reihenfolge einhalten, jeder Schritt dauert wenige Minuten.

## 1. App online stellen (GitHub Pages)

1. Öffne <https://github.com/apps/claude/installations/select_target>.
2. Wähle dein Konto (`dasuka1337-boop`), dann **«Only select repositories»** und nur **gekkos-app**. «Install» klicken.
3. Schreibe Claude im Chat: **«erledigt»**.
4. Claude lädt die Dateien hoch und schaltet GitHub Pages ein. Danach läuft die App unter:
   **https://dasuka1337-boop.github.io/gekkos-app/** (kann 1 bis 2 Minuten dauern).

## 2. Team-Datenbank einrichten (Supabase, gratis)

1. Konto erstellen: <https://supabase.com> > «Start your project» (Anmeldung mit GitHub geht am schnellsten).
2. «New project»: Name `gekkos`, ein Datenbank-Passwort festlegen (aufschreiben), Region **Frankfurt (eu-central-1)** oder Zürich, falls angeboten. «Create new project» und ein paar Minuten warten.
3. Links **SQL Editor** > «New query». Öffne die Datei `supabase/schema.sql` aus dem Projekt, kopiere den ganzen Inhalt hinein und klicke **Run**. Es muss «Success» erscheinen.
4. Links **Project Settings > API**: kopiere die **Project URL** (`https://xxxx.supabase.co`) und den **anon public** Key (langer Text). Den «service_role»-Key niemals in die App eintragen.
5. Links **Authentication > URL Configuration**: bei «Site URL» und unter «Redirect URLs» eintragen: `https://dasuka1337-boop.github.io/gekkos-app/` (Save).
6. Links **Authentication > Email Templates > Magic Link**: im Text die Zeile `Your code is: {{ .Token }}` ergänzen (falls nicht vorhanden). So können sich iPhone-Nutzer mit einem Code anmelden. Save.
7. Öffne die App, **⚙ Einstellungen > Team-Synchronisation**: URL und Key einfügen, deine E-Mail eintragen, «Anmeldelink per E-Mail senden». Link in der E-Mail öffnen (auf demselben Gerät).
8. Nach der Anmeldung: Teamname eintragen > **«Team erstellen»**. Tipp: Vorher unter «Daten» die Demo-Daten leeren und deinen echten Kader erfassen (oder umgekehrt, beides geht), denn beim Erstellen werden die Daten dieses Geräts hochgeladen.

Gratis-Limit von Supabase: 500 MB Datenbank, reicht für ein Team locker. Projekte ohne Aktivität werden nach 7 Tagen pausiert; mit «Restore» im Dashboard sofort wieder da (die Pause kommt nur bei komplett unbenutzten Projekten vor).

## 3. App auf den Handys installieren

- **iPhone:** Adresse in **Safari** öffnen > Teilen-Symbol > **«Zum Home-Bildschirm»** > Hinzufügen.
- **Android:** In **Chrome** öffnen > Menü (drei Punkte) > **«App installieren»**.

## 4. Spieler einladen

1. Als Coach: ⚙ > Team-Synchronisation > «Einladung erstellen»: Rolle «Spieler», den Spieler aus dem Kader wählen, «Einladungscode erstellen».
2. Code (z.B. `K7MQ-3XWA`) dem Spieler schicken. Er installiert die App, trägt unter ⚙ URL und Key ein (am besten mitschicken), meldet sich mit seiner E-Mail an und gibt unter «Team beitreten» den Code ein.
3. iPhone-Hinweis: Der E-Mail-Link öffnet sich in Safari, nicht in der Home-Bildschirm-App. In der App darum den **Code aus der E-Mail** («Mit Code anmelden») benutzen.
4. Spieler sehen Termine, Videos und Statistik und können nur ihre eigene Zu-/Absage ändern.

## 5. Optional: Android-APK

Meist nicht nötig (Chrome-Installation reicht). Wenn doch: `android-build/ANLEITUNG-APK.md` (einfachster Weg: <https://www.pwabuilder.com>).

## Wenn etwas nicht klappt

- «Fehler» unter Team-Synchronisation: Text lesen (häufig: URL/Key falsch, kein Internet). Die App funktioniert lokal trotzdem weiter.
- Änderungen gehen nie verloren: Sie warten auf dem Gerät und werden später gesendet.
