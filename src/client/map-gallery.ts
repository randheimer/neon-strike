import { maps, type Arena } from "../shared/catalog";
import { isRevised } from "../shared/arena-revision";

const filters = [
  ["all", "Alle Karten"],
  ["standard", "Standard"],
  ["xl", "Groß / XL"],
  ["br", "Battle Royale"],
] as const;
const blueprints: Record<string, string> = {
  "Sector 09": "sector-09",
  "Sector 09 XL": "sector-09",
  Docklands: "docklands",
  Crossroads: "crossroads",
  "Frontier Island": "frontier-island",
  Matrix: "matrix",
};
export function mapArt(map: Arena) {
  const art = blueprints[map.name];
  return art === "matrix" ? "/assets/matrix-overlook.jpg" : art ? `/assets/maps/${art}.jpg` : undefined;
}
const description: Record<string, string> = {
  "Sector 09":
    "Kurze Querwege zwischen Maschinenblöcken. Neue Deckung bricht die Sicht in der Mitte, ohne die Hauptgänge zu schließen.",
  "Sector 09 XL":
    "Die Industrie-Arena mit zusätzlichen Außensektoren und einer überarbeiteten Mitte.",
  Docklands:
    "Zwei gelbe Portalkräne markieren die Hauptachse. In den gestapelten Containerreihen kannst du seitlich ausweichen.",
  Crossroads:
    "Unregelmäßige Häuserblöcke statt Raster. Die Hauptkreuzung bleibt offen; eine Rampe führt auf das Parkdeck.",
  "Frontier Island":
    "Neun Funkstationen helfen bei der Orientierung. Absprung, Loot und die schrumpfende Zone bleiben Teil der Runde.",
};
const wants = (map: Arena, filter: string) =>
  filter === "all" ||
  (filter === "br"
    ? !!map.royale
    : filter === "standard"
      ? map.size <= 56
      : map.size > 56 && !map.royale);
const type = (m: Arena) =>
  m.royale ? "Battle Royale" : m.size <= 56 ? "Standard" : "XL";
const dimensions = (m: Arena) =>
  new Intl.NumberFormat("de-DE").format(m.size) +
  " × " +
  new Intl.NumberFormat("de-DE").format(m.size) +
  " m";
const tone = (m: Arena) =>
  "rgb(" + m.accent.map((x) => Math.round(x * 255)).join(" ") + ")";

export function mapGallery(
  active: number,
  filter: string,
  preview: (map: Arena) => string,
) {
  const m = maps[active];
  const art = mapArt(m);
  const visible = maps
    .map((map, id) => ({ map, id }))
    .filter(({ map }) => wants(map, filter))
    .sort(
      (a, b) =>
        Number(a.map.royale) - Number(b.map.royale) ||
        Number(a.map.size > 56) - Number(b.map.size > 56) ||
        a.id - b.id,
    );
  return `<main class="map-room" aria-labelledby="maps-title">
    <div class="map-room-top"><div><p class="map-room-kicker">NEON STRIKE / 02</p><h1 id="maps-title">Kartenbibliothek</h1></div><p>${maps.length} Schauplätze · Arena und Battle Royale</p></div>
    <section class="map-inspection" style="--map-tone:${tone(m)}" aria-label="Ausgewählte Karte">
      <div class="map-inspection-image ${art ? "has-photo" : "has-plan"}">${art ? `<img src="${art}" alt="3D-Ansicht von ${m.name}" width="1550" height="860">` : preview(m)}
        <span class="map-inspection-caption">${art ? "SPIELANSICHT" : "KARTENPLAN"}</span>
      </div>
      <div class="map-inspection-copy">
        <p class="map-room-kicker">AUSGEWÄHLT / ${String(active + 1).padStart(2, "0")}</p>
        <h2>${m.name}</h2><p>${description[m.name] ?? m.subtitle}</p>
        <dl><div><dt>Format</dt><dd>${type(m)}</dd></div><div><dt>Größe</dt><dd>${dimensions(m)}</dd></div></dl>
        <button type="button" class="primary" data-home="play">Zur Match-Auswahl <span aria-hidden="true">→</span></button>
      </div>
    </section>
    <div class="map-room-filters" aria-label="Karten filtern">
      ${filters.map(([id, label]) => `<button type="button" data-filter="${id}" aria-pressed="${filter === id}">${label}<small>${maps.filter((m) => wants(m, id)).length}</small></button>`).join("")}
    </div>
    <div class="map-room-grid">
      ${visible
        .map(
          ({
            map,
            id,
          }) => `<button type="button" class="mapcard field-card" data-map="${id}" aria-pressed="${active === id}" style="--map-tone:${tone(map)}">
        <span class="field-card-caption"><span>${String(id + 1).padStart(2, "0")} / ${type(map)}</span>${isRevised(map.name) ? '<span class="field-updated">Überarbeitet</span>' : ""}</span>
        <span class="field-preview">${preview(map)}</span><b>${map.name}</b><small>${map.subtitle}</small>
      </button>`,
        )
        .join("")}
    </div>
  </main>`;
}
