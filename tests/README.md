# Testen

`bun run test` startet Unit- und Integrationstests. Die WebSocket-Tests starten
einen echten Bun-Server auf einem zufälligen lokalen Port und verwenden lokale
SQLite-Datenbanken. Sie brauchen weder Internet noch einen laufenden Spielserver.

| Suite | Was geprüft wird |
|---|---|
| `parity.test.ts` | Original per SHA-256, getrennte Dateien, Katalog mit 21 Karten und 15 ursprünglichen Waffen, Terrain und Kollisionskörper |
| `protocol.test.ts` | Binäre Eingaben und Snapshots, ungültige Pakete, Delta-Basis, Löschungen und Wiederherstellung per vollständigem Snapshot |
| `simulation.test.ts` | Bewegung und Kollision, Schaden und Rüstung, Magazin/Nachladen, Battle Bus und Absprung, Bauen und Spitzhacke, Loot, Zone und Gewinner; Lastmessung bei 100 und 500 Teilnehmern |
| `network.test.ts` | Echte parallele Clients, Sichtbarkeit privater Lobbys, Host/Ready, serverseitig beobachtete Bewegung, Chat, Heartbeat, Wiederverbindung, Battle Royale ohne Bot-Auffüllung, Zuschauer, SQLite über Neustarts und Lasttest mit 16 Clients |

Der Bewegungs-Netzwerktest verzögert Eingaben wechselnd um 40 und 80 ms und lässt
einzelne Eingaben vor dem Versand aus. Das simuliert verspätete/ausbleibende
Spielereingaben, nicht Paketverlust auf der TCP-Leitung. Das darunterliegende
WebSocket-Protokoll transportiert Daten zuverlässig und in Reihenfolge.

## Chromium

Einmalig installieren:

```sh
python -m pip install playwright
python -m playwright install chromium
```

Danach in Terminal 1 `bun run dev` und in Terminal 2:

```sh
python tests/browser_smoke.py --base http://127.0.0.1:3000 --backend webgl2 --online
python tests/browser_smoke.py --base http://127.0.0.1:3000 --backend webgpu --allow-fallback
```

Der Browser-Test prüft den Renderer, sichtbares HUD, alle Karten, die sechs
Offline-Modi, das anklickbare zweistufige Waffenrad, Battle-Royale-Teilnehmerzahl,
Inselkarte und Absprung. Mit `--online` steuert er zwei unabhängige Browser-Sitzungen
durch Verbindung, Serverbrowser, Lobby, Chat, Ready, Match, Bewegungsframes und
Scoreboard. `--screenshots ./artifacts` speichert die dabei aufgenommenen
Vorschau-Bilder lokal. `NEON_TEST_CHROMIUM` kann auf eine bestehende lokale
Chromium-Binärdatei zeigen.

Ein erfolgreicher Test mit `--allow-fallback` weist nicht automatisch eine
funktionierende WebGPU-Hardware nach. Entscheidend ist, welcher Renderer als
`actual` ausgegeben wurde.

## Messwerte einordnen

Der Simulations-Benchmark wärmt das Match 900 Ticks auf und misst danach 150 Ticks
bei einer Einstellung von 30 Hz. Er misst die CPU-Zeit der Simulation, **nicht**
Rendering, die Netzwerklast von 500 echten Clients oder ein Langzeitmatch. Der
WebSocket-Benchmark sendet mit 16 Clients 288 Eingaben und wartet auf die
serverseitige Bestätigung in jedem Client. Die ausgegebene aggregierte App-Payload
enthält keine TCP/TLS-Header und ist keine Bandbreitenprognose für das Internet.
