# Prüfprotokoll

Getestet mit **Bun 1.4.5**, TypeScript 5.9.3 und Chromium auf Linux.

| Prüfung | Beobachtung |
| --- | --- |
| `bun install --frozen-lockfile` | Abhängigkeiten installiert; Lockfile reproduzierbar. |
| `bun run typecheck` | 0 Fehler im Strict Mode. |
| `bun run dev` | Browserbundle gebaut; HTTP `/health` antwortet mit `{"ok":true}`; HTML lädt `/game.js`. |
| `bun run test` | **25 bestanden, 0 fehlgeschlagen** (6.048 Assertions, vier Testdateien). |
| Herkunft und Parität | SHA-256 der Originaldatei identisch, HTML ohne eingebettete Script-/Style-Blöcke, 21 Karten und 15 Originalwaffen; Geometrie, Terrain und Katalogwerte geprüft. |
| Spielsimulation | Bewegungsgrenzen, ungültige Sequenzen, Treffer/Schild/Reload, BR-Bus, Bau und Abbau, erreichbarer Loot, Sicherheitszone und Sieger. |
| Netzwerk | Echte lokale WebSocket-Clients: Lobby, Ready, Start, Chat, Bewegung, gültige und ungültige Pakete, binäre Snaps, Delta-Recovery, Zuschauer, Reconnect sowie persistente Statistik/Session. Verzögerte und ausgelassene Eingabeframes wurden simuliert; kein Test für echten IP-Paketverlust. |
| Chromium | WebGL2; Offline-Menüs, Waffenrad, Battle-Royale-Bus, Karte und Absprung. Zwei separate Browserkontexte: gemeinsamer Raum, beide bereit, Matchstart, Chat, Bewegung und sichtbarer Mehrspieler-HUD. Die Online-Integration prüft echtes Battle-Royale-Matchmaking ohne Bot-Auffüllung, Absprung und Zuschauer. |
| Renderer-Recovery | WebGL2- und Softwarepfade separat sichtbar getestet. Headless WebGPU kann in der Testumgebung auf WebGL2 zurückfallen; keine Aussage über Leistung einer physischen GPU. |

## Stichprobe der Lastmessung

Aus dem letzten lokalen Bun-Lauf. Zeiten sind nicht als Durchsatzgarantie zu verstehen.

- **100 simulierte Teilnehmer**: 150 gemessene Ticks, Mittel 1,71 ms, p95 7,06 ms.
- **500 simulierte Teilnehmer**: 150 gemessene Ticks, Mittel 6,30 ms, p95 14,94 ms.
- Budget pro Tick bei 30 Hz: 33,33 ms. Die beiden Werte betreffen die Simulation, nicht 500 gleichzeitige Browser oder alle Produktionslasten.
- **16 reale lokale WebSocket-Clients**: 288 Eingabeframes bestätigt; rund 642 ms und 144.480 Byte aggregierte Anwendungsdaten in dieser Stichprobe.

## Browserprüfung wiederholen

Zuerst den Projektserver starten. Zusätzlich zu Bun braucht nur dieses manuelle QA-Skript Python mit Playwright und Chromium:

```sh
python -m pip install playwright
python -m playwright install chromium
python tests/browser_smoke.py --base http://127.0.0.1:3000 --backend webgl2 --online --screenshots screenshots-local
```

Der automatisierte Bun-Testlauf benötigt keinen Python-Browser.

## Startseiten-Update

`tests/home_smoke.py` lief mit Chromium auf 1440 × 900 und 390 × 844. Geprüft: lokales Matrix-Bild, eigene Startseite ohne eingebettete Auswahlformulare, kein horizontaler Seitenüberlauf, Solo- und Online-Einstieg, 21 Karten, 15 Waffen, direkter Battle-Royale-Einstieg sowie Tastaturbelegung und Zurücksetzen. Die Bun-Suite blieb bei 25/25 bestandenen Tests.

```sh
python tests/home_smoke.py --base http://127.0.0.1:3000 --screenshots screenshots-local
```

## Karten-Update

Durchgelaufen: 31 Bun-Tests, darunter zusätzliche Tests für freie Startpunkte in 20 Arenen, blockierte Spawnzone, offene Kranpassagen, Rampenanschluss am Parkdeck und Fundamente aller neun Funkstationen.

Die zusätzliche Chromium-Prüfung deckt Galerie, lokale Bilddateien, 21 Karten, Filter und die Weitergabe der Auswahl an das Spielmenü auf Desktop und Mobil ab.

```sh
python tests/maps_smoke.py --base http://127.0.0.1:3000 --screenshots screenshots-local
```
