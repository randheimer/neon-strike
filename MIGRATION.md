# Migration und Funktionsstand

## Ausgangscode und Plan

Die gelieferte Datei `neon-strike-arena-10.8(1).html` enthält 160.376 Byte: ein Dokument mit 27.040 Byte eingebettetem CSS und 128.114 Byte Spielskript. Das Skript enthielt bereits Spielmenü/HUD, WebGPU mit weiteren Renderpfaden, prozedurale Karten, eigene 3D-Modelle, lokale Bots und sechs Modi. Ein Online-Protokoll war in dieser Datei nicht vorhanden.

1. Unveränderte Quelle sichern und den Browser-Client auf HTML, CSS und TypeScript aufteilen.
2. Karten, Terrain und Waffenwerte für Client und Server gemeinsam nutzbar machen.
3. Das Offline-Spiel weiterführen. Den Online-Modus separat simulieren und über Native Bun WebSockets anbinden.
4. Lobby, persistente Profile und öffentliches bzw. privates Hosting ergänzen.
5. Die Originaldaten, Netzwerkregeln, Rendering und Mehrspielerbetrieb über ihre tatsächlichen Einstiegspunkte prüfen.

Die Originaldatei unter `backup/` ist bytegenau erhalten. SHA-256:
`5b9eb57987f82defb36bff3d94897597e586235b24903fc626f1ffb45667925e`.

## Vorhandene Spielinhalte

- **20 Arenen und Frontier Island.** Weiterhin im Katalog: Sector 09, Dust Market, Port 42, Metro Plaza, Alpine Base und Matrix jeweils in Standard und XL; außerdem Refinery, Red Canyon, Terminal, Blackwood, Old Quarter, Foundry, Docklands und Crossroads.
- **15 Originalwaffen.** Originale Werte und Präzisionsprofile inklusive verstellbarer Optiken für Scout, Phantom und Lynx. Die ursprünglichen Waffenmodelle, Waffenrad-Kategorien, Treffer-/Schussanzeigen und Animationen bleiben im Offline-Spielpfad.
- **Sechs Originalmodi.** Survival, Elimination, Blitz, Gun Game, Boss Rush und Battle Royale. Der Offline-Code für Gameplay, Bot-Navigation, Gegnerwellen, Bosse, Schaden, Pickups, Steuerung, Bauvorschau, Abbau und Grafik-/Sound-Einstellungen wurde übernommen. Die Browser-QA prüft ausgewählte Pfade; sie beweist keine vollständige Verhaltensparität jedes Modus.
- **Frontier Island.** Originalterrain (6144 × 6144), neun Orte, Berge, Wälder, Küste, Bus, Absprung/Gleiter, Kisten, Zone, Baustücke, Spitzhacke auf F und Kartenanzeige.
- **Technische Migration.** Der neue Netzwerk- und Servercode wird strikt typgeprüft. Der migrierte Client läuft ebenfalls in Strict Mode. Dynamische Stellen des ursprünglichen Codes verwenden ausdrückliche Kompatibilitätstypen, keine fileweite Deaktivierung von TypeScript-Diagnosen.

## Online-Umfang

| Bereich | Gelieferter Stand |
| --- | --- |
| Serverautorität | Clients schicken begrenzte Eingabeframes (Tasten, Blickrichtung, Slot/Build-Aktion), keine Position, Treffer, Munition oder Schadenswerte. Der Server simuliert Bewegung, Kollision, Kampf, Projektile, Rüstung, Loot, Bauzustand, Zone und Matchausgang. |
| Echtzeit | Binäre Eingabeframes und Keyframe-/Delta-Snapshots, interessenbasierte Sichtweite, Vorhersage und Abgleich, Interpolation, begrenzter Treffer-Rückblick, Ping/Heartbeats, Reconnect und validierte/Raten-begrenzte Eingaben. Bei WebSockets misst die Anzeige verspätete oder fehlende Heartbeats, nicht den Paketverlust des TCP-Transports. |
| Lobby | Öffentliche/private Räume, Code, Ready, Karten/Modi, Teamgröße und Teams, Zuschauer, Chat, Killfeed, Spielergebnisse und Scoreboard. Der Browser zeigt die Räume des verbundenen Hosts, kein globales Serververzeichnis. |
| Speicherung | Profile, Sitzungen und abgeschlossene Matchstatistiken in SQLite. Laufende Matchwelten werden bei einem Neustart nicht wiederhergestellt. |
| Battle Royale | Online nur echte Spieler bis `MAX_PLAYERS`, synchronisierter Bus, individuelle Ausstiege, Gleiter, Loot und Seltenheiten, Zone, Solo/Duo/Squad, Zuschauer und letzte Überlebende. Die separate Bot-Simulation ist kein Nachweis für 500 gleichzeitige Browser. |
| Bauen | Servervalidierte Bauteile (inkl. Pyramide im Online-Modus), Vorschau, Rotation, Fenster/Türen, Baukollision, Zerstörung und Unterstützung platzierter Teile. Aktuell zusätzliche Online-Tasten: **F5** Pyramide, **G** drehen, **H** bearbeiten, **J** Loot ablegen. |
| Grafik und Oberfläche | Getrennte Start-, Spiel-, Karten-, Waffen-, Grafik- und Tastaturansichten; Online-Ansichten für Verbindung, Räume, Lobby und Statistiken. WebGPU als bevorzugter Renderer; hardwareabhängiger WebGL2- und Software-Fallback. WebGL2 nutzt Instancing; Originalatmosphäre, Materialien und HUD bleiben erhalten. |
| Betrieb | Konfigurierbarer Bun-Dienst, native WebSockets, kein externer Dienst nötig; Linux-Start und Browser getestet. Windows/Windows Server und Docker sind für den Start beschrieben, aber hier nicht separat ausgeführt. |

## Was noch nicht vollständig umgesetzt oder verifiziert ist

- Kein neuer Raketenwerfer oder separate Nahkampfklasse zusätzlich zu den 15 Originalwaffen und der Spitzhacke. Die Online-Regeln verwenden dieselben Grunddaten, sind aber nicht identisch mit allen Feinheiten des Offline-Balancings.
- Bot-Simulationen können zu Test- und Benchmarkzwecken separat laufen; öffentliche und private Online-Matches schalten sie nicht zu.
- Kein vollständiges neues PBR-/AO-/Bloom-/Wasserreflexionssystem, kein dynamisches Wetter oder Tag-Nacht-Zyklus und kein Worker-basiertes Terrain-Streaming. Die Migration behält die Originaleffekte und ergänzt den robusteren Render-Fallback. Hardware-WebGPU konnte in der Testumgebung nicht positiv verifiziert werden.
- Es gibt keine öffentliche Betriebs- oder Missbrauchs-Zertifizierung. Für öffentliche Server Lasttest, Zugriffsschutz, TLS, Backups und Moderation separat planen.

## Karten-Update

- **Sector 09 und XL:** neue Maschinenmodule und Querdeckung im Kern.
- **Docklands:** zwei befahrbare Kranportale mit Warenstraßen und gestapelten Containern.
- **Crossroads:** neues asymmetrisches Straßenraster, unterschiedliche Gebäude, Deckung an der Kreuzung und Rampe zum Parkdeck.
- **Frontier Island:** neun erkennbare Funkstationen auf dem bestehenden Terrain.
- **Kartenbibliothek:** 3D-Aufnahmen, Pläne, Größen, Filter und Übergabe der Auswahl an das Spielmenü. Die Pläne werden erst gebraucht, wenn sie angezeigt werden, und pro Karte wiederverwendet.
- **Spawns:** gemeinsame Suche im Client und Server sucht bei blockierter Umgebung auch im Karteninneren, statt pauschal in der Mitte zu starten. Arena-Botwellen bekommen nach Möglichkeit räumlich getrennte Einstiege.
