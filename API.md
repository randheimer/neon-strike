# Neon Strike: Portal-Anbindung

## Lokal starten
- Bun 1.4+: bun install, bun run build, bun run start.
- Eigenbetrieb ohne Portal: PORTAL_ORIGIN und PORTAL_INTERNAL_TOKEN weglassen.
- Integrationsbetrieb: beide setzen, z. B. PORTAL_ORIGIN=http://127.0.0.1:3730 und PORTAL_INTERNAL_TOKEN aus der Serverkonfiguration (nie im Browser). PORTAL_ORIGIN muss eine Loopback-Adresse sein. Spiele- und Portalpfade sollen im Browser dieselbe Origin teilen.
- PORT ist standardmäßig 3000; HOST standardmäßig 127.0.0.1. Die bestehende Server-Passwort-Abfrage bleibt erhalten.

## Schnittstellen
- HTML-GET leitet das eingehende Cookie an GET /api/auth/session weiter und reicht dessen Set-Cookie an den Browser durch. HTML bleibt im Integrationsbetrieb uncached.
- Neon validiert den Browser-Cookie serverseitig beim WebSocket-Upgrade über GET /api/internal/identity mit Bearer PORTAL_INTERNAL_TOKEN. Antwort: id, name, kind (guest/account). Ohne gültige Identität wird der Upgrade nicht zugelassen.
- Die Neon-SQLite-Datenbank weist der verifizierten Portal-ID dauerhaft ein eigenes Profil zu. Das Browserfeld ist kein Identitätsnachweis. Browser erhält für diese Profile kein separates Neon-Resume-Token.
- window.gridGame.game = neon-strike; currentRoom() liefert den öffentlichen, wartenden Lobbycode oder null; joinRoom(code) bestätigt den Beitritt erst nach Serverantwort.
- Das gemeinsame Portal-Overlay verarbeitet portalRoom. Neon akzeptiert nur öffentliche wartende Lobbys mit verbundenem Host und normaler Spieler-Kapazität. Keine privaten Einladungen und kein stiller Wechsel in Zuschauerplätze. Normale Neon-Codes (außerhalb des Overlay-Protokolls) behalten ihr bisheriges Verhalten.
- F1 ist für das gemeinsame Overlay reserviert; Z bzw. Y bleibt die BR-Wandtaste.
## Spiel-Einstellungen und lokale Prüfung

Mausempfindlichkeit und Spielton werden auf diesem Browser je servergeprüftem Portal-Profil gespeichert. Ohne ein solches Profil verwendet das Spiel getrennte lokale Einstellungen. Grafik und Anzeige bleiben gerätebezogen; keine Cloud-Synchronisierung der Spiel-Einstellungen.

Nach bun run build kann der optionale WebGPU-Browsertest mit bun tools/viewmodel-browser.ts <Chromium- oder Brave-Pfad> gestartet werden. Er nutzt nur einen privaten Loopback-Server und prüft das Waffenmodell im Leerlauf, die Schusseffekte sowie die Pause-Einstellungen.

## Multiplayer-Start im Portal

Der Browser prüft den Modus beim Öffnen von Multiplayer über das zum Spiel relative GET ./api/portal/identity. Eine gültige Portal-Sitzung wird automatisch verbunden, sofern kein separates Spiele-Serverpasswort eingestellt ist. Ein separates Serverpasswort wird weiterhin abgefragt, der Portalname nicht. Bei ungültiger Portal-Sitzung ist eine erneute Prüfung verfügbar. Die manuelle Namenseingabe gilt nur für den autonomen Betrieb; die Route antwortet dann mit enabled:false. Die Antwort legt weder interne ID noch Token offen, die maßgebliche Identitätsprüfung erfolgt erneut beim WebSocket-Upgrade.

Optionaler Mount-Test nach bun run build: bun tools/portal-multiplayer-browser.ts <Brave-Pfad> <overlay-gateway.ts-Pfad>; richtet ausschließlich lokale Testdienste ein.
