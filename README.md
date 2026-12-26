# Sportgruppe

App für eine Sportgruppe: Einladungslink teilen, Aktivitäten mit Screenshot eintragen, laufende Rangliste.

**Testversion:** https://jojo-oss-sys.github.io/sportgruppe/

Die Testversion läuft auf GitHub Pages ganz ohne Server. Alle Eingaben bleiben im jeweiligen Browser,
gemeinsame Gruppen mit Einladungslink gibt es nur mit dem Server (siehe unten).

## Starten

Doppelklick auf `start.cmd` oder `npm start`, dann http://localhost:3000 öffnen.
Nötig ist nur Node.js ab Version 22.13, es werden keine weiteren Pakete installiert.

## Punkte pro Kilometer

| Sportart | Punkte pro km | 1 Stunde Hobbytempo |
|---|---|---|
| Schwimmen | 40 | 2,3 km = 92 |
| Laufen | 10 | 10 km = 100 |
| Inliner | 5 | 17 km = 85 |
| Fahrrad | 4 | 22 km = 88 |

Die Leitung kann die Werte in der App unter „Verwalten“ ändern. Die Standardwerte stehen in `public/scoring.js`.

## Für Teilnehmer außerhalb des eigenen WLANs

Die App muss dafür auf einem Server mit HTTPS und dauerhaftem Speicher laufen. Ein `Dockerfile` liegt bei:

    docker build -t sportgruppe .
    docker run -d -p 3000:3000 -v sportgruppe-daten:/data sportgruppe

Datenbank und Screenshots liegen im Ordner `data` (im Container `/data`). Diesen Ordner sichern.

| Variable | Bedeutung | Standard |
|---|---|---|
| `PORT` | Port | 3000 |
| `DATA_DIR` | Speicherort | `./data` |
| `DEMO` | `1` zeigt den Knopf „Beispielgruppe“ auch öffentlich | aus |

## Tests

    npm test
