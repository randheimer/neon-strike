
import { expect, test } from "bun:test";
import { maps } from "../src/shared/catalog";
import { createMatch } from "../src/server/simulation";

const DT = 1 / 30;
const arena = (map: number, seed = 12_345, humansOnly = true) => createMatch({
  map, mode: "timed", bots: 0, humansOnly, maxPlayers: 24, tickRate: 30, seed,
});
const position = (player: { x: number; z: number }) => [player.x, player.z] as const;
const distance = (a: readonly [number, number], b: readonly [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

test("all online arenas give 24 players distinct, clear spawn points across the map", () => {
  for (const [map, definition] of maps.entries()) {
    if (definition.royale) continue;
    const sim = arena(map);
    const points: ReturnType<typeof position>[] = [];
    for (let id = 1; id <= 24; id++) {
      const player = sim.addPlayer(id, "Player " + id)!;
      const point = position(player);
      expect(player.phase, definition.name).toBe("ground");
      expect(Math.abs(player.x), definition.name).toBeLessThan(sim.half - .77);
      expect(Math.abs(player.z), definition.name).toBeLessThan(sim.half - .77);
      expect(sim["blocked"](player.x, player.z, player.y - 1.42), definition.name).toBe(false);
      for (const other of points) expect(distance(point, other), definition.name).toBeGreaterThan(.45);
      points.push(point);
    }
    for (const axis of [0, 1] as const) {
      const values = points.map(p => p[axis]);
      expect(Math.max(...values) - Math.min(...values), definition.name).toBeGreaterThan(sim.half);
    }
  }
});

test("Arena starts are reproducible for a seed but vary across matches; fallback simulation and Royale are unchanged", () => {
  const matchPositions = (seed: number) => {
    const sim = arena(0, seed);
    return [1, 2].map(id => position(sim.addPlayer(id, "Player " + id)!));
  };
  expect(matchPositions(12_345)).toEqual(matchPositions(12_345));
  const distinct = new Set([12_345, 43_215, 72_199, 98_764].map(seed => JSON.stringify(matchPositions(seed))));
  expect(distinct.size).toBeGreaterThan(2);

  const offlineStart = (seed: number) => position(arena(0, seed, false).addPlayer(1, "Offline")!);
  expect(offlineStart(123)).toEqual(offlineStart(876));

  const royale = arena(maps.findIndex(map => map.royale));
  const a = royale.addPlayer(1, "A")!;
  const b = royale.addPlayer(2, "B")!;
  expect(a.phase).toBe("bus");
  expect(b.phase).toBe("bus");
  expect(position(a)).toEqual(position(b));
});

test("Arena respawns change position and prefer distance from enemies, not their teammates", () => {
  const sim = arena(0);
  const a = sim.addPlayer(1, "A", 1)!;
  const ally = sim.addPlayer(2, "Ally", 1)!;
  const enemy = sim.addPlayer(3, "Enemy", 2)!;
  for (let i = 0; i < 6; i++) {
    const last = position(a);
    enemy.x = i % 2 ? -sim.half * .65 : sim.half * .65;
    enemy.z = 0;
    ally.x = -enemy.x;
    ally.z = 0;
    a.phase = "dead";
    a.hp = 0;
    a.respawn = 0;
    sim.step(DT);
    expect(sim.snapshot().entities.find(player => player.id === a.id)?.phase).toBe("ground");
    expect(a.hp).toBe(100);
    expect(distance(position(a), last)).toBeGreaterThanOrEqual(4);
    expect(distance(position(a), position(enemy))).toBeGreaterThan(distance(position(a), position(ally)));
  }
});


test("an unavailable spawn grid falls back to safe positions without overlapping players", () => {
  const sim = arena(0);
  sim["arenaSpawnCandidates"].length = 0;
  const a = sim.addPlayer(1, "A")!;
  const b = sim.addPlayer(2, "B")!;
  expect(a.phase).toBe("ground");
  expect(b.phase).toBe("ground");
  expect(sim["blocked"](a.x, a.z, a.y - 1.42)).toBe(false);
  expect(sim["blocked"](b.x, b.z, b.y - 1.42)).toBe(false);
  expect(distance(position(a), position(b))).toBeGreaterThan(.45);
});
