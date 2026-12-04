# Neon Strike Arena

Eigenständig hostbarer 3D-Shooter. Die Browserfassung enthält das bisherige Einzelspieler-Spiel; Onlinepartien laufen über einen separaten Bun-Server. Es werden keine Spiel-Assets von einem CDN geladen.

## Starten

Bun installieren, das ZIP entpacken und ein Terminal im Projektordner öffnen:

```sh
bun install
bun run dev
```

Danach [http://127.0.0.1:3000](http://127.0.0.1:3000) im Browser öffnen. **Spielen** führt zum Offline-Modus; **Multiplayer** führt zum Online-Menü. Online spielen nur echte Spieler: Blitz, Elimination (letzter Spieler bzw. letztes Team), Gun Game und Battle Royale. Das Limit ist `MAX_PLAYERS`; Battle Royale füllt keine Plätze mit Bots auf. Survival und Boss Rush bleiben im Solo-Modus. Offline bezeichnet hier die Spielsimulation ohne Multiplayer-Verbindung: Nach dem Installieren braucht ein lokal laufender Server keinen Internetzugriff.

```sh
bun run typecheck
bun run test
bun run build
bun run start
```

`dev` baut vor dem Start. Nach Änderungen am Client erneut bauen. `start` verwendet den bereits erzeugten Build im Verzeichnis `dist`.

## Multiplayer ausprobieren

1. Zwei Browserprofile oder Fenster mit getrenntem Sitzungsspeicher öffnen.
2. Unter **Multiplayer** zuerst Namen eingeben, eine Lobby erstellen und im zweiten Fenster mit dem Lobby-Code beitreten.
3. Karte und Modus in der Lobby wählen, beide Spieler auf bereit stellen und das Match starten. Die Seite muss sich den Mauszeiger zum Spielen erfassen dürfen; andernfalls zuerst ins Spiel klicken.
4. Zum Test im LAN `HOST=0.0.0.0` in `.env` setzen, neu starten und auf den anderen Geräten die **LAN-Adresse des Hosts** mit Port öffnen. Keine Portweiterleitung für LAN nötig.

### Steuerung

| Aktion | Taste |
| --- | --- |
| Bewegen / Umschauen | WASD / Maus |
| Feuern / Zielen | Linke / rechte Maustaste |
| Nachladen / Springen | R / Leertaste |
| Sprint / Waffenrad | Shift / Tab |
| Arena-Dash / Royale-Dash (Einzelspieler) | Q / T |
| Royale-Minikarte / Loot / Spitzhacke | M / E / F |
| Royale Wand, Boden, Rampe, Dach | Z (Y auf DE-Tastatur), X, C, V oder F1–F4 |
| Zoom umschalten | Mausrad im Zielfernrohr |

## Hosten und Konfigurieren

`.env.example` nach `.env` kopieren. Der Standard bindet ausschließlich an `127.0.0.1:3000`. Für LAN oder einen Container `HOST=0.0.0.0` setzen und Zugriffe über die Firewall auf das gewünschte Netz begrenzen. Nicht unnötig Ports weiterleiten. Name, Port, maximale Spielerzahl, Tickrate, Snapshotrate, erlaubte Online-Modi, Rotation und Datenbankpfad sind konfigurierbar; die verfügbaren Variablen stehen in `.env.example`. Die SQLite-Datei unter `data/` sichern, wenn Spielerdaten erhalten bleiben sollen. Geordnet mit Ctrl+C bzw. SIGTERM stoppen.

Für die öffentliche Nutzung **HTTPS und WSS** über einen Reverse Proxy verwenden und Bun möglichst weiterhin nur an Loopback binden. Beispiel für Caddy (Domain und DNS anpassen):

```caddyfile
arena.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

Der Browser muss Client und WebSocket unter derselben Origin aufrufen. Bei getrennten oder abweichenden Proxy-Origins nur exakt vertrauenswürdige HTTPS-Origins in `ALLOWED_ORIGINS` eintragen. Im Internet nur die notwendigen Proxy-Ports freigeben, nicht zusätzlich den internen Bun-Port. WebGPU erfordert einen sicheren Browserkontext (HTTPS oder unterstütztes localhost); die automatische Auswahl fällt auf WebGL2 zurück. Eine private Lobby ersetzt keine Firewall oder Authentisierung für einen öffentlichen Dienst. Für öffentlichen Dauerbetrieb zunächst Last, Backups, Moderation und Zugriffsregeln am eigenen Server testen.

### Container

```sh
docker build -t neon-strike .
docker run --rm -p 127.0.0.1:3000:3000 -v neon-data:/app/data neon-strike
```

## Quellcode

- `public/`: HTML und Styles.
- `src/client/`: ursprünglicher Match- und Renderingpfad, separater Online-Client und Lobby.
- `src/server/`: WebSocket-/HTTP-Server, Matchsimulation und SQLite.
- `src/shared/`: gemeinsamer Karten- und Waffenkatalog und Netzwerkprotokoll.
- `tests/`: automatisierte Tests; siehe auch Prüfprotokoll.
- `backup/`: bytegenau unveränderte HTML-Datei und SHA-256-Prüfsumme.

Die Offline-Balance und der Kartenkatalog stammen aus der Originaldatei. Das Karten-Update überarbeitet Sector 09 und Sector 09 XL, Docklands, Crossroads und Frontier Island. Die Online-Simulation ist getrennt. Das bedeutet insbesondere, dass eine vorhandene Offline-Regel nicht ohne Weiteres dieselbe Regel im Multiplayer ist. Siehe `MIGRATION.md` für geprüften Umfang und bekannte Unterschiede.

## Referenzen

[Bun WebSockets](https://bun.com/docs/runtime/http/websockets) · [Bun SQLite](https://bun.com/docs/runtime/sqlite) · [WebGPU](https://developer.mozilla.org/en-US/docs/Web/API/WebGPU_API) · [WebGL2](https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext)
