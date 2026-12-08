import { reviseArenas } from "./arena-revision";
// Shared, deterministic game data migrated from the bundled original.
export type Color = [number, number, number];
export type Point = [number, number];
export type Layout = [number, number, number, number, number, number?, string?];
export type RampLayout = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];
export interface ArenaDraft {
  name: string;
  subtitle: string;
  style: string;
  floor: Color;
  wall: Color;
  accent: Color;
  layout: Layout[];
  ramps?: RampLayout[];
  spawn?: Point;
  size?: number;
  standalone?: boolean;
  royale?: boolean;
  new?: boolean;
}
export interface Arena extends ArenaDraft {
  size: number;
  spawn: Point;
}
export interface Block {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  base: number;
  mat?: string;
}
export interface Ramp extends Block {
  slope: number;
  axis?: "x" | "z";
  roof?: boolean;
}
export interface WeaponDraft {
  name: string;
  max: number;
  delay: number;
  reload: number;
  dmg: number;
  pellets: number;
  spread: number;
  model?: string;
}
export interface Weapon extends WeaponDraft {
  range: number;
  head: number;
  auto: boolean;
  flight?: number;
  arc?: number;
  reach?: number;
  zooms?: number[];
}
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const maps: Arena[] = (
  [
    {
      name: "Sector 09",
      subtitle: "Industriekomplex",
      floor: [0.34, 0.35, 0.33],
      wall: [0.46, 0.46, 0.42],
      accent: [0.76, 0.61, 0.32],
      style: "industry",
      layout: [
        [-9, -8, 5, 3, 2.4],
        [9, -8, 5, 3, 2.4],
        [-9, 7, 5, 3, 2.4],
        [9, 7, 5, 3, 2.4],
        [0, -12, 4, 2.5, 2.8],
        [-15, 0, 2.5, 5, 3],
        [15, 0, 2.5, 5, 3],
        [0, 2, 3, 3, 1.2],
      ],
    },
    {
      name: "Dust Market",
      subtitle: "Wüstenstadt",
      floor: [0.66, 0.58, 0.44],
      wall: [0.75, 0.65, 0.49],
      accent: [0.34, 0.47, 0.47],
      style: "town",
      layout: [
        [-12, -11, 8, 7, 4.8],
        [5, -12, 6, 6, 4],
        [13, -3, 6, 7, 4.6],
        [-11, 3, 7, 5, 3.8],
        [9, 10, 6, 5, 4],
        [-12, 12, 6, 5, 3.5],
        [0, -3, 2.5, 3, 1.3],
        [0, 7, 3, 2, 1.2],
      ],
    },
    {
      name: "Port 42",
      subtitle: "Containerhafen",
      floor: [0.35, 0.38, 0.38],
      wall: [0.39, 0.46, 0.46],
      accent: [0.77, 0.61, 0.35],
      style: "port",
      layout: [
        [-12, -10, 3, 8, 2.8],
        [-5, -12, 8, 3, 2.8],
        [10, -10, 3, 9, 2.8],
        [12, 4, 8, 3, 2.8],
        [-10, 7, 8, 3, 2.8],
        [0, 3, 3, 8, 2.8],
        [11, 13, 3, 5, 2.8],
        [-4, 13, 4, 3, 1.5],
      ],
    },
    {
      name: "Metro Plaza",
      subtitle: "Stadt & Straßen",
      floor: [0.37, 0.38, 0.37],
      wall: [0.55, 0.55, 0.52],
      accent: [0.76, 0.66, 0.42],
      style: "city",
      layout: [
        [-12, -12, 8, 8, 6],
        [12, -12, 8, 8, 7],
        [-12, 12, 8, 8, 5.5],
        [12, 12, 8, 8, 6.5],
        [0, -8, 2, 5, 1.2],
        [-7, 0, 3, 2, 1.3],
        [7, 0, 3, 2, 1.3],
        [0, 4, 4, 4, 0.85],
      ],
    },
    {
      name: "Alpine Base",
      subtitle: "Schnee & Gebirge",
      floor: [0.79, 0.82, 0.83],
      wall: [0.51, 0.56, 0.58],
      accent: [0.68, 0.37, 0.27],
      style: "snow",
      layout: [
        [-12, -10, 7, 5, 3.6],
        [7, -12, 9, 4, 3.7],
        [-11, 6, 5, 8, 3],
        [11, 7, 5, 7, 3.3],
        [0, -1, 4, 4, 1.4],
        [0, 10, 3, 2, 1.3],
        [14, -3, 3, 3, 2],
        [-3, -11, 2, 2, 1.2],
      ],
    },
    {
      name: "Matrix",
      subtitle: "Classic · Orange / Grey",
      floor: [0.34, 0.31, 0.31],
      wall: [0.9, 0.57, 0.13],
      accent: [0.95, 0.66, 0.23],
      style: "matrix",
      layout: [
        [-8, -9, 14, 9, 0.35, 3.05, "gray"],
        [-8, -9, 14, 9, 0.35, 6.45, "gray"],
        [-14.65, -9, 0.7, 9, 6.45, 0, "orange"],
        [-1.35, -9, 0.7, 9, 6.45, 0, "orange"],
        [-8, -13.15, 14, 0.7, 6.45, 0, "orange"],
        [-14.45, -4.35, 0.72, 0.95, 7.15, 0, "gray"],
        [-10.65, -4.35, 0.72, 0.95, 7.15, 0, "gray"],
        [-4.25, -4.35, 0.72, 0.95, 7.15, 0, "gray"],
        [-1.55, -4.35, 0.72, 0.95, 7.15, 0, "gray"],
        [-8, -4.35, 12.5, 0.75, 0.9, 2.25, "orange"],
        [-8, -4.35, 12.5, 0.75, 1.35, 3.15, "gray"],
        [-8, -4.35, 12.5, 0.75, 1.03, 5.55, "orange"],
        [-12.55, -4.35, 3.05, 0.75, 2.25, 0, "orange"],
        [-3, -4.35, 1.65, 0.75, 2.25, 0, "orange"],
        [-8, -12.7, 12.6, 0.4, 0.7, 3.4, "gray"],
        [-8, -9, 14.4, 9.3, 0.22, 6.8, "gray"],
        [1.2, -4.6, 4.2, 3.2, 0.35, 3.05, "gray"],
        [6, -6.5, 5.5, 3.4, 0.35, 3.05, "gray"],
        [10.5, -8, 3.8, 7.4, 0.35, 3.05, "gray"],
        [10.5, -11.6, 3.8, 0.35, 0.8, 3.4, "gray"],
        [12.2, -8, 0.35, 7, 0.65, 3.4, "gray"],
        [4, -8.1, 5.5, 0.24, 0.55, 3.4, "gray"],
        [10, -2.4, 3.1, 3.6, 0.35, 3.05, "gray"],
        [13.7, 9, 5.2, 9, 5.5, 0, "orange"],
        [11.25, 9, 0.65, 9, 5.8, 0, "gray"],
        [13.7, 4.6, 5.2, 0.65, 0.3, 5.5, "gray"],
        [5.5, 12, 5, 4, 3.4, 0, "orange"],
        [5.5, 12, 5.1, 4.1, 0.2, 3.4, "gray"],
        [5.5, 15, 5, 1.6, 1.35, 0, "orange"],
        [-14, 10, 7, 5, 3.3, 0, "orange"],
        [-14, 10, 7.1, 5.1, 0.24, 3.3, "gray"],
        [-10.65, 10, 0.5, 5, 3.55, 0, "gray"],
        [0, -16, 36, 0.75, 0.64, 5.25, "gray"],
        [16, -2, 0.75, 27, 0.64, 5.25, "gray"],
        [-16, -2, 0.75, 27, 0.64, 5.25, "gray"],
        [-16, -16, 0.65, 0.65, 5.25, 0, "gray"],
        [16, -16, 0.65, 0.65, 5.25, 0, "gray"],
        [16, 11, 0.65, 0.65, 5.25, 0, "gray"],
        [-16, 11, 0.65, 0.65, 5.25, 0, "gray"],
        [8, -12, 0.65, 0.65, 5.25, 0, "gray"],
        [-6, 1.5, 1.5, 1.5, 1.5, 0, "orange"],
        [-4.65, 1.85, 1.2, 1.2, 1.2, 0, "orange"],
        [-5.77, 1.38, 1.15, 1.15, 1.12, 1.5, "orange"],
        [-2.1, 6, 1.5, 1.5, 1.5, 0, "orange"],
        [-0.75, 6.35, 1.2, 1.2, 1.2, 0, "orange"],
        [-1.87, 5.88, 1.15, 1.15, 1.12, 1.5, "orange"],
        [4.1, 1.7, 1.5, 1.5, 1.5, 0, "orange"],
        [5.449999999999999, 2.05, 1.2, 1.2, 1.2, 0, "orange"],
        [4.33, 1.58, 1.15, 1.15, 1.12, 1.5, "orange"],
        [4.33, 1.58, 0.9, 0.9, 0.9, 2.62, "orange"],
        [7.7, 4.2, 1.5, 1.5, 1.5, 0, "orange"],
        [9.05, 4.55, 1.2, 1.2, 1.2, 0, "orange"],
        [7.930000000000001, 4.08, 1.15, 1.15, 1.12, 1.5, "orange"],
        [-11, 3.7, 1.5, 1.5, 1.5, 0, "orange"],
        [-9.65, 4.05, 1.2, 1.2, 1.2, 0, "orange"],
        [3, -12, 1.5, 1.5, 1.5, 0, "orange"],
        [4.35, -11.65, 1.2, 1.2, 1.2, 0, "orange"],
        [-3, 12, 1.5, 1.5, 1.5, 0, "orange"],
        [-1.65, 12.35, 1.2, 1.2, 1.2, 0, "orange"],
        [15, -13, 1.5, 1.5, 1.5, 0, "orange"],
        [16.35, -12.65, 1.2, 1.2, 1.2, 0, "orange"],
        [15.23, -13.12, 1.15, 1.15, 1.12, 1.5, "orange"],
        [15, 15, 1.5, 1.5, 1.5, 0, "orange"],
        [16.35, 15.35, 1.2, 1.2, 1.2, 0, "orange"],
        [-16, 16, 1.5, 1.5, 1.5, 0, "orange"],
        [-14.65, 16.35, 1.2, 1.2, 1.2, 0, "orange"],
        [-15.77, 15.88, 1.15, 1.15, 1.12, 1.5, "orange"],
        [-5, 9, 1, 6, 2.5, 0, "gray"],
        [-3.35, 10.4, 2.3, 0.85, 1.45, 0, "orange"],
        [16.6, 0, 1.1, 7, 2.2, 0, "orange"],
        [-16.7, -1, 1.1, 6, 2.1, 0, "orange"],
      ],
      ramps: [
        [1.5, 0.3, 3.5, 6.6, 3.4, 0, -1],
        [10, 2.65, 3.2, 6.5, 3.4, 0, -1],
        [-13, 3.65, 3.2, 7.7, 3.54, 0, 1],
      ],
    },
  ] satisfies ArenaDraft[]
).map((m) => ({ size: 128, spawn: [0, 0], ...m }));
// Standalone layouts, not extensions of existing arenas.
function newMap(
  name: string,
  subtitle: string,
  style: string,
  floor: Color,
  wall: Color,
  accent: Color,
  layout: Layout[],
  ramps: RampLayout[] = [],
  spawn: Point = [0, 24],
) {
  maps.push({
    name,
    subtitle,
    style,
    floor,
    wall,
    accent,
    layout,
    ramps,
    spawn,
    size: 128,
    standalone: true,
  });
}
const cover = (x: number, z: number, w = 2.8, d = 2.8, h = 1.35): Layout => [
  x,
  z,
  w,
  d,
  h,
];
const refinery: Layout[] = [];
for (let x of [-44, -25, 25, 44])
  for (let z of [-38, -10, 20, 43]) {
    refinery.push([x, z, 9, 13, 5.5], [x + 5, z + 8, 3, 3, 2]);
  }
refinery.push(
  [-12, -20, 8, 28, 5],
  [12, -20, 8, 28, 5],
  [-25, 3, 15, 4, 3],
  [25, 3, 15, 4, 3],
  [-13, 21, 5, 12, 3],
  [13, 21, 5, 12, 3],
  [0, -43, 18, 8, 6],
  [-8, 4, 6, 6, 0.35, 2.65],
  [8, 4, 6, 6, 0.35, 2.65],
  [-8, 9, 2, 2, 1.2],
  [8, 9, 2, 2, 1.2],
);
newMap(
  "Refinery",
  "NEU · Raffinerie & Rohrbrücken",
  "industry",
  [0.3, 0.32, 0.32],
  [0.36, 0.4, 0.41],
  [0.84, 0.52, 0.18],
  refinery,
  [
    [-8, 9, 5, 4, 3, 0, -1],
    [8, 9, 5, 4, 3, 0, -1],
  ],
);
const canyon: Layout[] = [];
for (let z of [-48, -28, -8, 12, 32, 49]) {
  canyon.push([-48, z, 12, 15, 7], [48, z, 12, 15, 7]);
  if (z % 3 === 0) canyon.push([-20, z, 11, 8, 4], [22, z + 5, 9, 9, 3.8]);
}
canyon.push(
  [0, -34, 18, 8, 5],
  [-14, -12, 8, 13, 4],
  [14, 2, 8, 13, 5],
  [0, 2, 4, 4, 1.4],
  [-14, 25, 10, 8, 4],
  [14, 34, 11, 9, 4],
  [0, 48, 14, 7, 5],
  [-32, 3, 9, 14, 4],
  [32, -20, 11, 9, 3],
);
for (let z of [-40, -20, 10, 38]) canyon.push(cover(-6, z), cover(6, z + 3));
newMap(
  "Red Canyon",
  "NEU · Schluchten & Außenposten",
  "town",
  [0.62, 0.39, 0.25],
  [0.66, 0.35, 0.19],
  [0.77, 0.68, 0.49],
  canyon,
  [],
  [0, 20],
);
const terminal: Layout[] = [];
for (let x of [-46, -23, 23, 46])
  for (let z of [-44, -21, 23, 45])
    terminal.push([x, z, 12, 12, 5 + (Math.abs(x) % 4)]);
terminal.push(
  [-15, -2, 20, 8, 5],
  [15, -2, 20, 8, 5],
  [-40, 0, 9, 14, 4],
  [40, 0, 9, 14, 4],
  [-14, 12, 10, 3, 1.3],
  [14, 12, 10, 3, 1.3],
  [-9, -13, 4, 3, 1.4],
  [9, -13, 4, 3, 1.4],
  [0, -38, 8, 5, 3],
  [0, 38, 10, 5, 3],
);
for (let z of [-53, -30, 29, 53])
  terminal.push([-6, z, 3, 6, 1.2], [6, z, 3, 6, 1.2]);
newMap(
  "Terminal",
  "NEU · Flughafen & Vorfeld",
  "city",
  [0.39, 0.4, 0.4],
  [0.66, 0.69, 0.7],
  [0.25, 0.55, 0.72],
  terminal,
  [],
  [0, 20],
);
const forest: Layout[] = [];
for (let x of [-49, -30, 30, 49])
  for (let z of [-49, -32, -15, 2, 19, 36, 51]) {
    forest.push([x + (z % 5), z, 2.2, 2.2, 7, 0, "tree"]);
    forest.push(cover(x + 5, z + 4, 3, 4, 1.5));
  }
forest.push(
  [-14, -24, 14, 9, 4],
  [14, -24, 12, 9, 4],
  [-15, 5, 7, 13, 3.5],
  [15, 5, 7, 13, 3.5],
  [-18, 34, 12, 10, 4],
  [18, 34, 12, 10, 4],
  [0, -47, 12, 8, 4],
  [-6, -5, 2, 4, 1.3],
  [6, 10, 3, 3, 1.4],
  [0, 39, 4, 4, 1.2],
);
newMap(
  "Blackwood",
  "NEU · Wald & Jagdstation",
  "forest",
  [0.32, 0.37, 0.25],
  [0.39, 0.32, 0.24],
  [0.68, 0.74, 0.4],
  forest,
  [],
  [0, 24],
);
// Map dimensions are independent of layout and applied consistently to navigation, rendering and collision.
const classicSpawns: Point[] = [
  [0, 13],
  [0, 14],
  [0, 16],
  [0, 15],
  [0, 15],
  [0, 16],
];
const compact = maps
  .slice(0, 6)
  .map((m, i) => ({
    ...m,
    name: m.name,
    subtitle: m.subtitle.replace("NEU · ", ""),
    size: 40,
    standalone: true,
    spawn: classicSpawns[i],
  }));
maps.forEach((m, i) => {
  m.size = 128;
  if (i < 6) {
    m.name += " XL";
    m.spawn = classicSpawns[i];
  }
  m.subtitle = m.subtitle.replace("NEU · ", "");
});
maps.push(...compact);
function addArena(
  name: string,
  subtitle: string,
  style: string,
  size: number,
  floor: Color,
  wall: Color,
  accent: Color,
  layout: Layout[],
  spawn: Point,
  ramps: RampLayout[] = [],
) {
  maps.push({
    name,
    subtitle,
    style,
    size,
    floor,
    wall,
    accent,
    layout,
    spawn,
    ramps,
    standalone: true,
    new: true,
  });
}
addArena(
  "Old Quarter",
  "Enge Gassen · Innenhof",
  "town",
  48,
  [0.6, 0.53, 0.42],
  [0.69, 0.55, 0.39],
  [0.29, 0.43, 0.45],
  [
    [-16, -15, 9, 10, 5],
    [0, -17, 13, 6, 4],
    [16, -15, 8, 10, 5],
    [-17, 0, 7, 10, 4],
    [17, 0, 7, 11, 5],
    [-13, 15, 12, 8, 4],
    [14, 15, 10, 9, 4],
    [-6, -4, 4, 9, 2.4],
    [7, 4, 4, 10, 2.4],
    [0, 0, 3, 3, 1.1],
    [-4, 12, 3, 2, 1.3],
    [5, -12, 3, 2, 1.3],
  ],
  [0, 16],
);
addArena(
  "Foundry",
  "Fertigungshalle · Laufstege",
  "industry",
  56,
  [0.28, 0.3, 0.31],
  [0.43, 0.44, 0.43],
  [0.77, 0.52, 0.24],
  [
    [-19, -18, 8, 12, 5],
    [19, -18, 8, 12, 5],
    [-19, 16, 8, 12, 5],
    [19, 16, 8, 12, 5],
    [-10, -4, 4, 13, 3],
    [10, 4, 4, 13, 3],
    [0, -18, 11, 5, 4],
    [0, 18, 8, 3, 1.4],
    [-5, 7, 4, 4, 0.3, 2.4],
    [5, -7, 4, 4, 0.3, 2.4],
    [-4, -3, 2, 2, 1.2],
    [4, 3, 2, 2, 1.2],
  ],
  [0, 23],
  [
    [-5, 12, 3, 6, 2.7, 0, -1],
    [5, -12, 3, 6, 2.7, 0, 1],
  ],
);
const harbor: Layout[] = [];
for (let x of [-66, -43, -20, 20, 43, 66])
  for (let z of [-62, -40, -18, 18, 40, 62]) {
    harbor.push([x, z, 5, 12, 3], [x + 7, z + 5, 4, 8, 3]);
    if ((x + z) % 3 === 0) harbor.push([x, z, 5, 12, 2.8, 3]);
  }
for (let z of [-55, -25, 25, 55])
  harbor.push([-8, z, 4, 9, 1.3], [8, z + 5, 4, 9, 1.3]);
harbor.push([-38, 0, 16, 6, 5], [38, 0, 16, 6, 5], [0, -68, 12, 6, 5]);
addArena(
  "Docklands",
  "Containerfelder · breite Frachtrouten",
  "port",
  160,
  [0.29, 0.34, 0.36],
  [0.36, 0.44, 0.46],
  [0.82, 0.57, 0.23],
  harbor,
  [0, 14],
);
const district: Layout[] = [];
for (let x of [-76, -50, -24, 24, 50, 76])
  for (let z of [-76, -50, -24, 24, 50, 76]) {
    let h = 5 + (Math.abs(x + z) % 10);
    district.push([x, z, 13, 14, h], [x + 9, z - 9, 3, 4, 1.5]);
  }
for (let z of [-62, -36, -12, 12, 36, 62])
  district.push([-7, z, 3, 5, 1.25], [7, z + 3, 3, 5, 1.25]);
district.push(
  [-45, 0, 14, 7, 3],
  [45, 0, 14, 7, 3],
  [0, -80, 15, 9, 6],
  [0, 80, 15, 9, 6],
);
addArena(
  "Crossroads",
  "Großstadt · lange Sichtachsen",
  "city",
  192,
  [0.32, 0.34, 0.35],
  [0.53, 0.56, 0.58],
  [0.72, 0.66, 0.45],
  district,
  [0, 18],
);
export const ISLAND_SIZE = 6144,
  TILE = 128;
export const towns: [number, number, string][] = [
  [-1750, -1400, "PINE RIDGE"],
  [0, -1850, "SNOW PEAK"],
  [1700, -1150, "RED MESA"],
  [-1900, 350, "HARBOR"],
  [-650, 150, "WESTFIELD"],
  [700, 450, "CENTRAL CITY"],
  [1900, 700, "SUNSHORE"],
  [-1100, 1700, "LAKEWOOD"],
  [1000, 1900, "FORT SOUTH"],
];
const islandLayout: Layout[] = [];
function noise(x: number, z: number) {
  return (
    (Math.sin(x * 0.017 + z * 0.009) * Math.cos(z * 0.011 - x * 0.007) + 1) / 2
  );
}
function naturalHeight(x: number, z: number) {
  let edge = Math.hypot(x * 0.98, z) / 2850;
  let inland = clamp((1.06 - edge) * 5, 0, 1);
  let hills =
    22 +
    25 * Math.sin(x / 430) * Math.cos(z / 560) +
    18 * Math.cos((x + z) / 330);
  let peak =
    150 * Math.exp(-((x + 200) ** 2 + (z + 1720) ** 2) / 640000) +
    95 * Math.exp(-((x - 1700) ** 2 + (z + 900) ** 2) / 390000);
  let lake = 45 * Math.exp(-((x + 1000) ** 2 + (z - 1600) ** 2) / 250000);
  return Math.max(-12, (hills + peak - lake + 18) * inland - 12);
}
function rawHeight(x: number, z: number) {
  let h = naturalHeight(x, z);
  for (let [tx, tz] of towns) {
    let d = Math.hypot(x - tx, z - tz);
    if (d < 400) {
      let t = clamp((d - 220) / 180, 0, 1);
      t = t * t * (3 - 2 * t);
      return Math.max(8, naturalHeight(tx, tz)) * (1 - t) + h * t;
    }
  }
  return h;
}
const terrainGrid = new Float32Array(49 * 49);
for (let z = 0; z < 49; z++)
  for (let x = 0; x < 49; x++)
    terrainGrid[x + z * 49] = Math.max(
      0,
      rawHeight(x * TILE - 3072, z * TILE - 3072),
    );
export function tileHeights(ix: number, iz: number) {
  let i = ix + iz * 49;
  return [
    terrainGrid[i],
    terrainGrid[i + 1],
    terrainGrid[i + 49],
    terrainGrid[i + 50],
  ];
}
export function terrain(x: number, z: number) {
  let X = clamp((x + 3072) / TILE, 0, 48),
    Z = clamp((z + 3072) / TILE, 0, 48),
    ix = Math.min(47, Math.floor(X)),
    iz = Math.min(47, Math.floor(Z)),
    u = X - ix,
    v = Z - iz,
    i = ix + iz * 49,
    a = terrainGrid[i],
    b = terrainGrid[i + 1],
    c = terrainGrid[i + 49],
    d = terrainGrid[i + 50];
  return u + v <= 1
    ? a + (b - a) * u + (c - a) * v
    : d + (c - d) * (1 - u) + (b - d) * (1 - v);
}
export function biome(x: number, z: number, h: number) {
  if (h < 1) return [0.2, 0.45, 0.6];
  if (h < 6) return [0.7, 0.64, 0.43];
  if (h > 112) return [0.81, 0.86, 0.89];
  if (x > 1150 && z < 500) return [0.66, 0.45, 0.29];
  if (z < -1100) return [0.36, 0.48, 0.36];
  return [
    0.31 + noise(x, z) * 0.055,
    0.46 + noise(x, z) * 0.09,
    0.24 + noise(x, z) * 0.045,
  ];
}
for (let [x, z, name] of towns) {
  for (let i = -2; i <= 2; i++)
    for (let j = -2; j <= 2; j++) {
      if (!i || !j) continue;
      let X = x + i * 28,
        Z = z + j * 28,
        w = 10 + noise(X, Z) * 7,
        d = 12,
        h = 5 + noise(Z, X) * 10;
      let base = terrain(X, Z),
        door = 2.4,
        t = 0.42,
        front = Z + d / 2 - t / 2,
        sideW = (w - door) / 2;
      islandLayout.push(
        [X - w / 2 + t / 2, Z, t, d, h, base, "wall"],
        [X + w / 2 - t / 2, Z, t, d, h, base, "wall"],
        [X, Z - d / 2 + t / 2, w, t, h, base, "wall"],
        [X - (door + sideW) / 2, front, sideW, t, h, base, "front"],
        [X + (door + sideW) / 2, front, sideW, t, h, base, "front"],
        [X, front, door, t, h - 2.8, base + 2.8, "wall"],
        [X, Z, w + 0.35, d + 0.35, 0.35, base + h, "roof"],
      );
      islandLayout.push([
        X + 10,
        Z + 9,
        3,
        3,
        1.3,
        terrain(X + 10, Z + 9),
        "crate",
      ]);
    }
}
for (let x = -2600; x < 2600; x += 130)
  for (let z = -2600; z < 2600; z += 130) {
    let X = x + noise(x, z) * 55,
      Z = z + noise(z, x) * 50,
      h = terrain(X, Z);
    if (
      h > 8 &&
      h < 115 &&
      towns.every((t) => Math.hypot(t[0] - X, t[1] - Z) > 135) &&
      noise(x, z) > 0.46
    )
      islandLayout.push([X, Z, 1.5, 1.5, 7, h, "tree"]);
  }
maps.push({
  name: "Frontier Island",
  subtitle: "Battle Royale · Küsten, Berge, 9 Siedlungen",
  style: "island",
  size: ISLAND_SIZE,
  royale: true,
  standalone: true,
  new: true,
  floor: [0.35, 0.49, 0.25],
  wall: [0.65, 0.63, 0.54],
  accent: [0.8, 0.66, 0.3],
  layout: islandLayout,
  spawn: [0, 0],
});

reviseArenas(maps, terrain, towns);

export function mapGeometry(
  m: Arena,
  index: number,
): { blocks: Block[]; ramps: Ramp[]; extra: Block[] } {
  const blocks: Block[] = m.layout.map(([x, z, w, d, h, base = 0, mat]) => ({
    x,
    z,
    w,
    d,
    h,
    base,
    mat,
  }));
  const ramps: Ramp[] = (m.ramps || []).map(([x, z, w, d, h, base, slope]) => ({
    x,
    z,
    w,
    d,
    h,
    base,
    slope,
  }));
  const extra: Block[] = [];
  if (m.style === "matrix") {
    blocks.push({
      x: 10,
      z: -4.25,
      w: 3.1,
      d: 0.24,
      h: 0.35,
      base: 3.05,
      mat: "gray",
    });
    for (let [x, z] of [
      [11.2, 4.2],
      [15.9, 4.2],
      [-1.2, -4.25],
    ])
      extra.push({ x, z, w: 0.68, d: 0.68, h: 5.6, base: 0 });
    ramps.push(
      {
        x: -8,
        z: -11.35,
        w: 14.8,
        d: 4.7,
        h: 1.45,
        base: 6.975,
        slope: 1,
        roof: true,
      },
      {
        x: -8,
        z: -6.65,
        w: 14.8,
        d: 4.7,
        h: 1.45,
        base: 6.975,
        slope: -1,
        roof: true,
      },
    );
  }
  if (m.style === "snow")
    for (let x of [-17, 17])
      for (let z of [-12, 0, 12])
        extra.push({ x, z, w: 0.5, d: 0.5, h: 2.6, base: 0 }); // Keep the original arena as the central district; add eight connected districts.
  if (!m.standalone)
    for (let iz = -1; iz <= 1; iz++)
      for (let ix = -1; ix <= 1; ix++) {
        if (!ix && !iz) continue;
        let ox = ix * 41,
          oz = iz * 41;
        const put = (
          x: number,
          z: number,
          w: number,
          d: number,
          h: number,
          mat: string,
        ) => blocks.push({ x: ox + x, z: oz + z, w, d, h, base: 0, mat });
        let variant = ((ix + 1) * 3 + iz + 1 + index) % 3;
        if (variant === 0) {
          put(-9, -9, 10, 7, 5, "gray");
          put(9, 8, 7, 10, 4, "orange");
          put(8, -10, 5, 4, 2, "orange");
          put(-10, 9, 4, 5, 2, "gray");
        } else if (variant === 1) {
          put(-10, -8, 5, 13, 3, "orange");
          put(10, 8, 5, 13, 3, "gray");
          put(8, -9, 8, 4, 4, "gray");
          put(-8, 10, 8, 4, 3, "orange");
        } else {
          put(-9, -9, 9, 9, 6, "orange");
          put(9, -9, 9, 9, 4, "gray");
          put(-9, 9, 9, 9, 4, "gray");
          put(9, 9, 9, 9, 5, "orange");
        }
        for (let [x, z] of [
          [-5, 1],
          [6, -2],
          [2, 12],
          [-2, -13],
        ])
          put(x, z, 2.1, 2.1, 1.3, "orange");
        if (m.style === "matrix" || m.style === "industry") {
          let x = ox + 12,
            z = oz;
          blocks.push({
            x,
            z: z - 5,
            w: 5,
            d: 5,
            h: 0.3,
            base: 2.7,
            mat: "gray",
          });
          ramps.push({ x, z: z + 1, w: 4, d: 7, h: 3, base: 0, slope: -1 });
        }
      }
  return { blocks, ramps, extra };
}
export const weapons: Weapon[] = (
  [
    {
      name: "01 / RAVEN AR",
      max: 30,
      delay: 0.13,
      reload: 1.1,
      dmg: 35,
      pellets: 1,
      spread: 0.012,
    },
    {
      name: "02 / VIPER SMG",
      max: 25,
      delay: 0.085,
      reload: 0.95,
      dmg: 24,
      pellets: 1,
      spread: 0.025,
    },
    {
      name: "03 / BREACH SG",
      max: 7,
      delay: 0.62,
      reload: 1.4,
      dmg: 23,
      pellets: 7,
      spread: 0.095,
    },
    {
      name: "04 / SCOUT DMR",
      max: 10,
      delay: 0.46,
      reload: 1.25,
      dmg: 100,
      pellets: 1,
      spread: 0.005,
    },
    {
      name: "05 / SIDEARM",
      max: 12,
      delay: 0.23,
      reload: 0.85,
      dmg: 64,
      pellets: 1,
      spread: 0.018,
      model: "pistol",
    },
    {
      name: "06 / FALCON .50",
      max: 6,
      delay: 0.42,
      reload: 1.55,
      dmg: 145,
      pellets: 1,
      spread: 0.009,
      model: "revolver",
    },
    {
      name: "07 / COBRA LMG",
      max: 80,
      delay: 0.105,
      reload: 2.4,
      dmg: 38,
      pellets: 1,
      spread: 0.022,
      model: "lmg",
    },
    {
      name: "08 / PHANTOM SR",
      max: 5,
      delay: 0.82,
      reload: 1.65,
      dmg: 220,
      pellets: 1,
      spread: 0.002,
      model: "sniper",
    },
    {
      name: "09 / CYCLONE AUTO",
      max: 12,
      delay: 0.28,
      reload: 1.7,
      dmg: 21,
      pellets: 6,
      spread: 0.085,
      model: "auto",
    },
    {
      name: "10 / VECTOR PDW",
      max: 40,
      delay: 0.065,
      reload: 1.2,
      dmg: 20,
      pellets: 1,
      spread: 0.027,
      model: "pdw",
    },
    {
      name: "11 / MANTIS CARBINE",
      max: 32,
      delay: 0.11,
      reload: 1.2,
      dmg: 39,
      pellets: 1,
      spread: 0.011,
      model: "carbine",
    },
    {
      name: "12 / SILENT P9",
      max: 18,
      delay: 0.19,
      reload: 1,
      dmg: 48,
      pellets: 1,
      spread: 0.014,
      model: "pistol",
    },
    {
      name: "13 / KESTREL SMG",
      max: 36,
      delay: 0.072,
      reload: 1.1,
      dmg: 26,
      pellets: 1,
      spread: 0.024,
      model: "pdw",
    },
    {
      name: "14 / ATLAS MG",
      max: 100,
      delay: 0.115,
      reload: 2.8,
      dmg: 42,
      pellets: 1,
      spread: 0.028,
      model: "lmg",
    },
    {
      name: "15 / LYNX DMR",
      max: 15,
      delay: 0.31,
      reload: 1.45,
      dmg: 88,
      pellets: 1,
      spread: 0.006,
      model: "sniper",
    },
  ] satisfies WeaponDraft[]
).map((w) => ({ range: 0, head: 1, auto: false, ...w }));
export const types = [
  {
    hp: 60,
    speed: 3.3,
    scale: 1,
    color: [1, 0.23, 0.25],
    points: 100,
    name: "Scout",
  },
  {
    hp: 145,
    speed: 2,
    scale: 1.35,
    color: [1, 0.58, 0.18],
    points: 250,
    name: "Heavy",
  },
  {
    hp: 80,
    speed: 2.6,
    scale: 1,
    color: [0.67, 0.43, 1],
    points: 175,
    name: "Ranger",
  },
  {
    hp: 42,
    speed: 4.7,
    scale: 0.82,
    color: [0.99, 0.85, 0.25],
    points: 125,
    name: "Runner",
  },
  {
    hp: 110,
    speed: 2.9,
    scale: 1.12,
    color: [0.36, 0.74, 1],
    points: 200,
    name: "Sentinel",
  },
];
export const bossType = {
    hp: 7200,
    speed: 1.55,
    scale: 1.65,
    color: [0.88, 0.18, 0.12],
    points: 2500,
    name: "OMEGA",
  },
  guardType = {
    hp: 165,
    speed: 3.5,
    scale: 1.08,
    color: [0.9, 0.45, 0.17],
    points: 200,
    name: "Omega Guard",
  };
// Combat balance: damage, range and movement-specific accuracy for all 15 weapons.
const balance: [number, number, number][] = [
  [38, 34, 0.1],
  [25, 17, 0.078],
  [17, 10, 0.58],
  [82, 60, 0.32],
  [42, 22, 0.2],
  [95, 45, 0.45],
  [31, 42, 0.095],
  [155, 100, 0.88],
  [14, 9, 0.24],
  [23, 19, 0.065],
  [44, 46, 0.13],
  [34, 20, 0.17],
  [28, 24, 0.082],
  [40, 55, 0.12],
  [71, 70, 0.26],
];
weapons.forEach((w, i) => {
  [w.dmg, w.range, w.delay] = balance[i];
  w.head = 10;
  w.auto = ![2, 3, 4, 5, 7, 11, 14].includes(i);
});
export function weaponDamage(
  w: Weapon,
  range: number,
  head: boolean,
  boss: boolean,
  insta: boolean,
) {
  if (insta && !boss) return Infinity;
  let falloff = 1 - 0.55 * clamp((range - w.range) / w.range, 0, 1);
  return Math.round(
    w.dmg * falloff * (head ? w.head : 1) * (insta && boss ? 2 : 1),
  );
}
const precisionProfiles = {
  3: {
    dmg: 185,
    range: 230,
    delay: 0.39,
    spread: 0.0026,
    flight: 190,
    arc: 1.9,
    reach: 430,
    zooms: [2, 4],
  },
  7: {
    dmg: 480,
    range: 470,
    delay: 1.05,
    spread: 0.0008,
    flight: 260,
    arc: 1.45,
    reach: 700,
    zooms: [4, 8],
  },
  14: {
    dmg: 155,
    range: 190,
    delay: 0.3,
    spread: 0.0032,
    flight: 210,
    arc: 2.1,
    reach: 380,
    zooms: [2, 3],
  },
};
for (const [id, profile] of Object.entries(precisionProfiles))
  Object.assign(weapons[Number(id)], profile);

// Additional equipment uses the same server-authoritative game simulation.
weapons.push(...[
  {
    "name": "16 / TITAN MINIGUN",
    "max": 100,
    "delay": 0.075,
    "reload": 2.7,
    "dmg": 23,
    "pellets": 1,
    "spread": 0.04,
    "model": "lmg",
    "range": 34,
    "head": 2,
    "auto": true
  },
  {
    "name": "17 / NOVA LAUNCHER",
    "max": 4,
    "delay": 0.95,
    "reload": 2.1,
    "dmg": 130,
    "pellets": 1,
    "spread": 0.018,
    "model": "lmg",
    "range": 38,
    "head": 2,
    "auto": false
  },
  {
    "name": "18 / ARC PLASMA",
    "max": 18,
    "delay": 0.18,
    "reload": 1.4,
    "dmg": 52,
    "pellets": 1,
    "spread": 0.015,
    "model": "carbine",
    "range": 32,
    "head": 2,
    "auto": true
  },
  {
    "name": "19 / PULSE RAIL",
    "max": 5,
    "delay": 0.95,
    "reload": 1.8,
    "dmg": 180,
    "pellets": 1,
    "spread": 0.006,
    "model": "sniper",
    "range": 65,
    "head": 2,
    "auto": false
  },
  {
    "name": "20 / TEMPEST SHOCK",
    "max": 10,
    "delay": 0.45,
    "reload": 1.5,
    "dmg": 20,
    "pellets": 5,
    "spread": 0.075,
    "model": "auto",
    "range": 13,
    "head": 2,
    "auto": false
  },
  {
    "name": "21 / INFERNO",
    "max": 30,
    "delay": 0.12,
    "reload": 1.8,
    "dmg": 15,
    "pellets": 3,
    "spread": 0.08,
    "model": "lmg",
    "range": 14,
    "head": 2,
    "auto": true
  }
]);
