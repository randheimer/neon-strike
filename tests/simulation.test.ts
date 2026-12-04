import { describe, expect, test } from "bun:test";
import { maps, terrain, weapons } from "../src/shared/catalog";
import { Buttons, type InputFrame } from "../src/shared/protocol";
import { createMatch, type MatchSettings } from "../src/server/simulation";

const DT = 1 / 30;
const arena = (options: Partial<MatchSettings> = {}) => createMatch({
  map: 0, mode: "deathmatch", bots: 0, maxPlayers: 8, tickRate: 30, seed: 777, ...options,
});
const royale = (bots: number) => arena({ map: maps.findIndex(m => m.royale), mode: "royale", bots });
const frame = (seq: number, buttons = 0, settings: Partial<InputFrame> = {}): InputFrame => ({
  seq, buttons, yaw: 0, pitch: 0, weapon: -1, build: -1, ...settings,
});
const place = (p: NonNullable<ReturnType<ReturnType<typeof arena>["addPlayer"]>>, x: number, z: number, y = 1.42) => {
  p.x = x; p.z = z; p.y = y; p.phase = "ground"; p.vy = 0;
};

describe("Serverautoritative Spielwelt", () => {
  test("Eingaben bewegen mit begrenzter Geschwindigkeit; doppelte und ungültige Sequenzen sind wirkungslos", () => {
    const sim = arena();
    const p = sim.addPlayer(1, "Alice")!;
    place(p, 0, 8);
    const input = { ...frame(1, Buttons.Forward), x: 90000, y: 90000, z: 90000, hp: 10000 };
    expect(sim.input(1, input)).toBe(true);
    expect(sim.input(1, frame(1, Buttons.Back))).toBe(false);
    expect(sim.input(1, frame(2, Buttons.Fire, { yaw: NaN }))).toBe(false);
    sim.step(DT);
    expect(p.z).toBeCloseTo(7.8, 3);
    expect(p.hp).toBe(100);
    expect(sim.snapshot(1).ack).toBe(1);
    for (let seq = 2; seq <= 90; seq++) {
      expect(sim.input(1, frame(seq, Buttons.Forward))).toBe(true);
      sim.step(DT);
    }
    // Sector 09's center block z=2, depth=3 rejects walking through its north face.
    expect(p.z).toBeGreaterThan(3.6);
    expect(p.z).toBeLessThan(3.85);
  });

  test("Server zieht Munition ab, registriert Körpertreffer, verbraucht Schild und lädt nach", () => {
    const sim = arena();
    const p = sim.addPlayer(1, "Schütze")!;
    const target = sim.addPlayer(2, "Ziel")!;
    place(p, 0, 10); place(target, 0, 5);
    const w = weapons[0];
    const hp = target.hp, armor = target.armor;
    expect(sim.input(1, frame(1, Buttons.Fire | Buttons.Aim, { pitch: -.11 }))).toBe(true);
    sim.step(DT);
    expect(p.mag).toBe(w.max - 1);
    expect(target.hp).toBeLessThan(hp);
    expect(target.armor).toBeLessThan(armor);
    expect(sim.snapshot().events).toEqual(expect.arrayContaining([expect.objectContaining({ type: "hit", actor: 1, target: 2 })]));
    sim.input(1, frame(2, Buttons.Reload));
    sim.step(DT);
    expect(p.reload).toBeGreaterThan(0);
    sim.input(1, frame(3));
    for (let i = 0; i < Math.ceil(w.reload / DT) + 2; i++) sim.step(DT);
    expect(p.mag).toBe(w.max);
    expect(p.reserve).toBe(w.max * 3 - 1);
  });

  test("Battle Bus synchronisiert Ausstieg pro Spieler und startet mit exakt 100 Teilnehmern", () => {
    const sim = royale(99);
    const a = sim.addPlayer(1, "Alice")!;
    const b = sim.addPlayer(2, "Bob")!;
    sim.step(DT);
    expect(sim.snapshot().total).toBe(100);
    expect(sim.snapshot().entities).toHaveLength(100);
    expect(sim.snapshot().entities.filter(e => e.bot)).toHaveLength(98);
    const busXBefore = sim.snapshot().bus!.x;
    expect(sim.input(1, frame(1, Buttons.Jump))).toBe(true);
    sim.step(DT);
    expect(sim.snapshot().bus!.x).toBeGreaterThan(busXBefore);
    expect(a.phase).toBe("fall");
    expect(b.phase).toBe("bus");
    sim.input(1, frame(2)); sim.step(DT);
    sim.input(1, frame(3, Buttons.Jump)); sim.step(DT);
    expect(a.phase).toBe("chute");
    expect(b.phase).toBe("bus");
  });

  test("Server baut im Raster, verweigert Überlappung und lässt eine Wand per Spitzhacke abbauen", () => {
    const sim = royale(1);
    const p = sim.addPlayer(1, "Bauer")!;
    const other = sim.addPlayer(2, "Zuschauer")!;
    place(p, 0, 0, terrain(0,0) + 1.42);
    place(other, 25, 30, terrain(25,30) + 1.42);
    sim.input(1, frame(1, Buttons.Fire, { build: 1 }));
    sim.step(DT);
    expect(sim.snapshot().builds).toHaveLength(1);
    const wall = sim.snapshot().builds[0]!;
    expect(wall.kind).toBe(1);
    expect(wall.x % 3).toBe(0);
    expect((wall.z - 1.5) % 3).toBe(-0);
    for (let i = 0; i < 10; i++) sim.step(DT);
    sim.input(1, frame(2, Buttons.Fire, { build: 1 }));
    sim.step(DT);
    expect(sim.snapshot().builds).toHaveLength(1);
    sim.input(1, frame(3, Buttons.Pickaxe));
    sim.step(DT);
    for (let i = 0; i < 30; i++) {
      sim.input(1, frame(4 + i, Buttons.Fire));
      sim.step(.05);
      if (sim.snapshot().builds.length === 0) break;
    }
    expect(sim.snapshot().builds).toHaveLength(0);
  });

  test("Nur serverseitig erreichbarer Loot schaltet eine BR-Waffe frei", () => {
    const sim = royale(1);
    const p = sim.addPlayer(1, "Loot")!;
    sim.addPlayer(2, "Andere");
    place(p, 0, 0, terrain(0,0) + 1.42);
    sim.caches.clear();
    sim.caches.set(31337, { id: 31337, x: 75, y: terrain(75,0), z: 0, weapon: 7, rarity: 2, used: false });
    sim.input(1, frame(1, Buttons.Interact, { weapon: 7 }));
    sim.step(DT);
    expect(p.weapon).toBe(4);
    expect(p.unlocked).not.toContain(7);
    place(p, 73, 0, terrain(73,0) + 1.42);
    sim.input(1, frame(2)); sim.step(DT);
    sim.input(1, frame(3, Buttons.Interact));
    sim.step(DT);
    expect(p.weapon).toBe(7);
    expect(p.unlocked).toContain(7);
    expect(sim.caches.get(31337)?.used).toBe(true);
  });

  test("Sicherheitszone schrumpft; Last Man Standing endet mit serverseitigem Gewinner", () => {
    const sim = royale(1);
    const p = sim.addPlayer(1, "Letzter")!;
    const other = sim.addPlayer(2, "Verloren")!;
    place(p, 0, 0, terrain(0,0) + 1.42);
    place(other, 0, 0, terrain(0,0) + 1.42);
    sim.step(DT);
    const startRadius = sim.snapshot().zone!.radius;
    sim.age = 100;
    sim.step(DT);
    expect(sim.snapshot().zone!.radius).toBeLessThan(startRadius);
    other.phase = "dead"; other.hp = 0;
    sim.step(DT);
    expect(sim.snapshot().status).toBe("ended");
    expect(sim.snapshot().winner).toBe(p.id);
  });
});

describe("Reproduzierbare Simulationslast", () => {
  for (const participants of [100, 500]) {
    test(`${participants} Teilnehmer simulieren und Ticks messen`, () => {
      const sim = royale(participants - 1);
      const p = sim.addPlayer(1, "Lasttest")!;
      const ground = terrain(0, 0);
      place(p, 0, 0, ground + 1.42);
      sim.step(DT);
      expect(sim.snapshot().total).toBe(participants);
      expect(sim.snapshot().entities.length).toBe(participants);
      // Exercise interacting AI on the ground, not only the cheap bus phase.
      for (let i = 0; i < 900; i++) sim.step(DT);
      const times: number[] = [];
      for (let i = 0; i < 150; i++) {
        const t = performance.now(); sim.step(DT); times.push(performance.now()-t);
      }
      const state = sim.snapshot();
      expect(state.tick).toBeGreaterThanOrEqual(1000);
      expect(state.entities.filter(e => e.phase === "ground").length).toBeGreaterThan(participants / 3);
      expect(state.entities.every(e => Number.isFinite(e.x) && Number.isFinite(e.y) && Number.isFinite(e.z))).toBe(true);
      const p95 = times.slice().sort((a,b)=>a-b)[Math.floor(times.length*.95)];
      const mean = times.reduce((a,b)=>a+b,0)/times.length;
      console.log(`BENCH ${participants} participants, 150 ticks: mean=${mean.toFixed(2)} ms, p95=${p95.toFixed(2)} ms, tick budget=33.33 ms`);
    }, 30000);
  }
});
