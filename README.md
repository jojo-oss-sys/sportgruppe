# Sportgruppe

Eine Gruppe sammelt gemeinsam Kilometer. Wer die Gruppe erstellt, verschickt einen Einladungslink.
Die Teilnehmer tragen ihre Aktivitäten ein und belegen sie mit einem Screenshot.
Die Rangliste zeigt laufend, wer vorne liegt.

Öffentliche Adresse: https://sportgruppe.threefold-cord-server.workers.dev

## Punkte

Punkte = Kilometer mal Gewichtung der Sportart. Inliner ist der Maßstab.

| Sportart  | 1 km zählt |
|-----------|------------|
| Inliner   | 1 Punkt    |
| Joggen    | 1,5 Punkte |
| Schwimmen | 5 Punkte   |
| Fahrrad   | 0,5 Punkte |
| E-Bike    | 0,2 Punkte |

Das ist die Vorbelegung jeder neuen Gruppe. Die Leitung kann in der App unter „Verwalten“
Gewichtungen ändern, Sportarten hinzufügen (höchstens 8), ausblenden oder löschen.
Eine Änderung gilt sofort, auch für alle bisherigen Einträge.

## Was die App kann

- Übersicht mit Treppchen, eigenem Stand, Serie (Wochen in Folge), Gruppenziel und letzten Einträgen
- Rangliste nach Woche, Monat oder gesamt, nach Punkten oder Kilometern, je Sportart
- Einträge mit Screenshot, Applaus, Prüfhinweis bei ungewöhnlich hohem Tempo
- Screenshot auslesen: Sportart, Strecke, Dauer und Datum füllen sich nach der Bildauswahl von selbst aus.
  Die Person prüft die Werte und trägt erst dann ein.
- Statistik: Punkte pro Woche, Anteil der Sportarten, Bestmarken
- Leitung: Sportarten und Gewichtung, Gruppenziel, Beitritt öffnen oder schließen, Einträge nicht werten,
  Teilnehmer zur Leitung machen, neuen Zugangslink ausstellen, entfernen, Einträge als Tabelle herunterladen, Gruppe löschen
- Ohne Passwort: Jedes Gerät merkt sich die Anmeldung. Unter „Mein Zugang“ gibt es einen persönlichen Link für weitere Geräte.

## Technik

- Cloudflare Worker (`src/worker.js`) liefert die Seiten aus `public/` und die Schnittstelle unter `/api/`.
- Alle Daten und Screenshots liegen in der Cloudflare-Datenbank D1 „sportgruppe“ (Standort EU),
  im Cloudflare-Konto „ThreefoldCord“. Die Tabellen legt der Server beim ersten Aufruf selbst an.
- Screenshots werden im Browser auf höchstens 700 KB verkleinert. Die Datenbank fasst im kostenlosen Tarif
  500 MB, das reicht für einige tausend Screenshots.
- Das Auslesen (`src/recognize.js`) läuft über Cloudflare Workers AI mit dem Modell Gemma 4. Cloudflare speichert die
  Bilder dabei nicht und trainiert damit keine KI. Ein Bild kostet rund 10 Neurons, kostenlos sind 10.000 am Tag für das
  ganze Konto. Deshalb ist bei 800 Bildern am Tag Schluss, je Person bei 40. Danach trägt man von Hand ein.
- Grenzen gegen Missbrauch: 20 neue Gruppen und 40 Beitritte je Anschluss und Tag, 200 Teilnehmer je Gruppe,
  30 Einträge je Person und Tag, derselbe Screenshot nur einmal je Gruppe.
- `public/scoring.js` enthält die Rechenregeln, gemeinsam für Server, Browser und Tests.

## Befehle

```
npm install        einmalig
npm run dev        lokal starten, dann http://localhost:8787 öffnen (das Auslesen nutzt dabei die echte KI)
npm test           automatische Tests (eigener lokaler Server, nachgestellte KI, ohne Kosten)
npm run deploy     neue Version bei Cloudflare veröffentlichen
node scripts/make-icons.js   App-Symbole neu erzeugen
```

Für `npm run deploy` muss `npx wrangler login` einmal ausgeführt sein.
Konto und Datenbank stehen in `wrangler.jsonc`.

## Schriften

Barlow und Barlow Condensed, SIL Open Font License, siehe `public/fonts/LICENSE.txt`.
Die Schriften liegen in der App selbst, es wird nichts von fremden Servern geladen.
