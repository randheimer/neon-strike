import { describe, expect, test } from "bun:test";
import { findArenaSpawn, isRevised } from "../src/shared/arena-revision";
import { mapGeometry, maps, terrain, towns } from "../src/shared/catalog";

const geometry = (name: string) => {
  const idx = maps.findIndex((m) => m.name === name);
  if (idx < 0) throw new Error(name);
  return mapGeometry(maps[idx], idx);
};
describe("Überarbeitete Arenen", () => {
  test("alle 20 Standard-/XL-Arenen haben einen erreichbaren Startpunkt neben der Geometrie", () => {
    for (const [i, m] of maps.entries()) {
      if (m.royale) continue;
      const { blocks, ramps, extra } = mapGeometry(m, i);
      const solids = [...blocks, ...ramps, ...extra];
      const clear = (x: number, z: number) =>
        Math.abs(x) < m.size / 2 - 0.8 &&
        Math.abs(z) < m.size / 2 - 0.8 &&
        !solids.some(
          (b) =>
            b.base < 1.46 &&
            b.base + b.h > 0.04 &&
            Math.abs(b.x - x) < b.w / 2 + 0.24 &&
            Math.abs(b.z - z) < b.d / 2 + 0.24,
        );
      const anchor = findArenaSpawn(m.spawn, m.size / 2, clear);
      expect(anchor).toBeDefined();
      if (anchor) expect(clear(...anchor)).toBe(true);
      for (const seed of [1, 5, 8, 11]) {
        const candidate = findArenaSpawn(m.spawn, m.size / 2, clear, seed);
        expect(candidate).toBeDefined();
        if (candidate) expect(clear(...candidate)).toBe(true);
      }
    }
  });
  test("bei blockierter Spawnzone wird außerhalb der Nahsuche weitergesucht", () => {
    const point = findArenaSpawn([0, 0], 64, (x, z) => x > 30 && z > 32, 3);
    expect(point).toBeDefined();
    expect(point![0]).toBeGreaterThan(30);
    expect(point![1]).toBeGreaterThan(32);
    expect(findArenaSpawn([0, 0], 18, () => false, 4)).toBeUndefined();
  });
  test("Docklands hat zwei Durchfahrten statt Blockaden unter den Kränen", () => {
    const { blocks } = geometry("Docklands");
    const beams = blocks.filter((b) => b.mat === "gantry" && b.w > 25);
    expect(beams).toHaveLength(2);
    for (const b of beams) {
      expect(b.base).toBeGreaterThan(8);
      expect(
        blocks.some(
          (g) =>
            g.base < 1.5 &&
            Math.abs(g.x) < g.w / 2 + 0.25 &&
            Math.abs(g.z - b.z) < g.d / 2 + 0.25,
        ),
      ).toBe(false);
    }
  });
  test("Crossroads-Rampe endet bündig am begehbaren Parkdeck", () => {
    const { blocks, ramps } = geometry("Crossroads");
    const b = blocks.find((b) => b.mat === "parking")!;
    expect(ramps).toHaveLength(1);
    const r = ramps[0];
    expect(b.x).toBe(r.x);
    expect(b.z + b.d / 2).toBeCloseTo(r.z - r.d / 2, 4);
    expect(b.base + b.h).toBeCloseTo(r.base + r.h, 4);
    expect(r.slope).toBe(-1);
  });
  test("Frontier hat an allen neun Siedlungen Türme mit festen Fundamenten", () => {
    const { blocks } = geometry("Frontier Island");
    for (const [x, z] of towns) {
      const base = blocks.find(
        (b) => b.mat === "relay-base" && b.x === x && b.z === z,
      )!;
      const mast = blocks.find(
        (b) => b.mat === "relay-mast" && b.x === x && b.z === z,
      )!;
      const beacon = blocks.find(
        (b) => b.mat === "relay-beacon" && b.x === x && b.z === z,
      )!;
      expect(base.base).toBeLessThanOrEqual(terrain(x, z));
      expect(base.base + base.h).toBeCloseTo(mast.base, 4);
      expect(mast.base + mast.h).toBeCloseTo(beacon.base, 4);
    }
    expect(maps.filter((m) => isRevised(m.name))).toHaveLength(5);
  });
});

test("Arena-Wellen starten mit Abstand zum menschlichen Spawn", async () => {
  const {createMatch}=await import("../src/server/simulation");
  const map=maps.findIndex(m=>m.name==="Sector 09");
  const sim=createMatch({map,mode:"survival",bots:8,maxPlayers:8,tickRate:30,seed:271});
  const player=sim.addPlayer(1,"Spawn QA")!;
  for(let i=0;i<20;i++)sim.step(1/30);
  const bots=[...sim.entities.values()].filter(e=>e.bot);
  expect(bots.length).toBeGreaterThan(0);
  expect(Math.min(...bots.map(e=>Math.hypot(e.x-player.x,e.z-player.z)))).toBeGreaterThan(6.6);
});
