import type { Arena, Layout, Point } from "./catalog";

const tuned = new Set([
  "Sector 09",
  "Sector 09 XL",
  "Docklands",
  "Crossroads",
  "Frontier Island",
]);
export const isRevised = (name: string) => tuned.has(name);

/** Layout data is installed once, before either client or server builds collision. */
export function reviseArenas(
  maps: Arena[],
  height: (x: number, z: number) => number,
  towns: [number, number, string][],
) {
  for (const map of maps) {
    if (map.name.startsWith("Sector 09")) {
      map.subtitle = "Industriekomplex · Querwege und Maschinendeckung";
      map.floor = [0.23, 0.27, 0.29];
      map.wall = [0.4, 0.47, 0.47];
      map.accent = [0.79, 0.64, 0.26];
      map.layout = map.layout.concat([
        [-5.0, 9.1, 2.4, 1.3, 1.08, 0, "barrier"],
        [5.0, 9.1, 2.4, 1.3, 1.08, 0, "barrier"],
        [-4.6, -5.7, 2.7, 1.4, 1.28, 0, "generator"],
        [4.6, -5.7, 2.7, 1.4, 1.28, 0, "generator"],
        [-12.6, 12.2, 3.8, 1.45, 1.35, 0, "generator"],
        [12.6, 12.2, 3.8, 1.45, 1.35, 0, "generator"],
      ]);
    }
    if (map.name === "Docklands") {
      map.subtitle = "Containerhafen · Kräne und offene Frachtachsen";
      map.floor = [0.24, 0.28, 0.31];
      map.wall = [0.37, 0.44, 0.47];
      map.accent = [0.98, 0.66, 0.23];
      map.spawn = [0, 20];
      const layout: Layout[] = [];
      for (const x of [-61, -40, 40, 61])
        for (const z of [-54, -31, 30, 54]) {
          const mat =
            (x + z) % 3 === 0
              ? "cargo-red"
              : (x - z) % 2 === 0
                ? "cargo-blue"
                : "cargo-rust";
          const length = Math.abs(z) === 54 ? 13 : 9.5;
          layout.push(
            [x, z, 4.7, length, 3.0, 0, mat],
            [x + 7, z - 2.7, 4.6, 8.0, 3.0, 0, mat],
          );
          if (Math.abs(x) === 61 || (x + z) % 5 === 0)
            layout.push([x, z, 4.7, length, 2.7, 3.0, mat]);
        }
      for (const z of [-34, 34]) {
        for (const x of [-14, 14])
          layout.push([x, z, 2.1, 3.2, 12, 0, "gantry"]);
        layout.push(
          [0, z, 30.1, 3.2, 1.45, 12, "gantry"],
          [10, z, 2.2, 3.2, 3.5, 8.5, "gantry"],
        );
      }
      for (const z of [-62, -14, 8, 56])
        for (const x of [-9, 9])
          layout.push([x, z, 4.1, 2.4, 1.18, 0, "barrier"]);
      for (const x of [-27, 27])
        for (const z of [-22, 22])
          layout.push([
            x,
            z,
            4.1,
            10.5,
            3.1,
            0,
            x < 0 ? "cargo-red" : "cargo-blue",
          ]);
      layout.push(
        [-48, 0, 18, 8, 5, 0, "warehouse"],
        [48, 0, 18, 8, 5, 0, "warehouse"],
        [0, -70, 15, 6, 5, 0, "warehouse"],
      );
      map.layout = layout;
      map.ramps = [];
    }
    if (map.name === "Crossroads") {
      map.subtitle = "Stadt · Kreuzung, Hinterhöfe und begehbares Parkdeck";
      map.floor = [0.29, 0.31, 0.34];
      map.wall = [0.51, 0.55, 0.57];
      map.accent = [0.85, 0.68, 0.46];
      map.spawn = [0, 17];
      const layout: Layout[] = [];
      for (const side of [-1, 1])
        for (const north of [-1, 1]) {
          layout.push(
            [
              side * 25,
              north * 35,
              12,
              16,
              side === north ? 17 : 11,
              0,
              "glass",
            ],
            [
              side * 46,
              north * 23,
              16,
              12,
              side === north ? 8 : 13,
              0,
              "brick",
            ],
            [side * 49, north * 49, 15, 16, 15, 0, "glass"],
            [side * 70, north * 29, 12, 17, 7, 0, "brick"],
            [side * 72, north * 63, 19, 15, 12, 0, "concrete"],
            [side * 29, north * 68, 14, 12, 9, 0, "brick"],
            [side * 59, north * 74, 9, 9, 5.5, 0, "concrete"],
          );
        }
      for (const z of [-59, -26, 34, 63])
        for (const x of [-7, 7])
          layout.push([x, z, 2.7, 4.4, 1.05, 0, "planter"]);
      for (const x of [-62, -27, 27, 62])
        for (const z of [-6.6, 6.6])
          layout.push([x, z, 5.2, 1.55, 1.0, 0, "barrier"]);
      for (const x of [-27, -17])
        for (const z of [16.5, 23.5])
          layout.push([x, z, 0.44, 0.44, 2.4, 0, "concrete"]);
      layout.push([-22, 20, 12, 9, 0.32, 2.4, "parking"]);
      map.layout = layout;
      map.ramps = [[-22, 29, 5.5, 9, 2.72, 0, -1]];
    }
    if (map.royale) {
      map.subtitle = "Battle Royale · Funkstationen in 9 Siedlungen";
      for (const [x, z] of towns) {
        const terrainY = height(x, z);
        const foundation = Math.min(
          terrainY,
          ...[-4, 4].flatMap((dx) =>
            [-4, 4].map((dz) => height(x + dx, z + dz)),
          ),
        );
        const plinth = terrainY - foundation + 1;
        map.layout.push(
          [x, z, 8, 8, plinth, foundation, "relay-base"],
          [x, z, 1.5, 1.5, 14, terrainY + 1, "relay-mast"],
          [x, z, 3.3, 3.3, 1.5, terrainY + 15, "relay-beacon"],
        );
      }
    }
  }
}

/** Search the spawn neighborhood first, then a deterministic arena-wide grid. */
export function findArenaSpawn(
  anchor: Point,
  half: number,
  available: (x: number, z: number) => boolean,
  seed = 0,
): Point | undefined {
  const edge = half - 1.6;
  const bound = (x: number) => Math.max(-edge, Math.min(edge, x));
  if (!seed && available(anchor[0], anchor[1])) return anchor;
  const phase = seed * 2.399963229728653;
  for (let ring = 1; ring <= 13; ring++) {
    const r = ring * 0.92,
      count = 10 + ring;
    for (let i = 0; i < count; i++) {
      const angle = phase + (i * Math.PI * 2) / count + ring * 0.3;
      const x = bound(anchor[0] + Math.cos(angle) * r),
        z = bound(anchor[1] + Math.sin(angle) * r);
      if (available(x, z)) return [x, z];
    }
  }
  const stride = Math.max(2.2, half / 25);
  for (let z = -edge + stride / 2; z < edge; z += stride)
    for (let x = -edge + stride / 2; x < edge; x += stride)
      if (available(x, z)) return [x, z];
  return undefined;
}
