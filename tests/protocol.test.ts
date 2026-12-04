import { describe, expect, test } from "bun:test";
import {
  Buttons, decodeInput, decodeSnapshot, encodeInput, encodeSnapshot,
  type InputFrame, type NetEntity, type Snapshot,
} from "../src/shared/protocol";

const input: InputFrame = {
  seq: 33, buttons: Buttons.Forward | Buttons.Fire, yaw: Math.PI / 2,
  pitch: -.375, weapon: 7, build: -1, tick: 135,
};
const player = (id: number, x = 10): NetEntity => ({
  id, x, y: 1.5, z: -16, yaw: 0, pitch: 0, hp: 100, armor: 40, team: 0,
  weapon: 0, mag: 30, reserve: 90, score: 0, kills: 0, phase: "ground",
  name: `SPIELER ${id} · Ω`, bot: false, unlockedMask: 1, vy: 0,
});
const initial: Snapshot = {
  tick: 100, ack: 55, status: "playing", entities: [player(1), player(2), player(3)],
  builds: [{ id: 21, x: 15, y: 0, z: 15, kind: 1, rotation: 0, hp: 100 }],
  loot: [{ id: 310, x: 2, y: 0, z: 2, weapon: 2, rarity: 1, used: false }],
  events: [], zone: { x: 0, z: 0, radius: 1300 }, bus: { x: 0, y: 450, z: 0 },
  total: 3, alive: 3,
};

describe("Binäres Netzwerkprotokoll", () => {
  test("Eingabepakete übertragen nur Steuerdaten ohne Position oder Schaden", () => {
    const bytes = encodeInput(input);
    expect(bytes.byteLength).toBe(22);
    const decoded = decodeInput(bytes);
    expect(decoded).toEqual({ ...input, yaw: Math.fround(input.yaw) });
    expect(decoded).not.toHaveProperty("x");
    expect(decoded).not.toHaveProperty("damage");
    expect(decoded).not.toHaveProperty("inventory");
  });

  test("Kodierung und Dekodierung weisen NaN, falsche Flags, Version, Länge und Sequenz zurück", () => {
    expect(() => encodeInput({ ...input, pitch: NaN })).toThrow();
    expect(() => encodeInput({ ...input, buttons: 0xffff })).toThrow();
    expect(() => encodeInput({ ...input, seq: 0 })).toThrow();
    const bytes = encodeInput(input);
    expect(decodeInput(bytes.slice(0, 15))).toBeNull();
    const wrongVersion = bytes.slice();
    wrongVersion[1] = 15;
    expect(decodeInput(wrongVersion)).toBeNull();
    const nonFinite = bytes.slice();
    new DataView(nonFinite.buffer).setFloat32(8, Infinity, true);
    expect(decodeInput(nonFinite)).toBeNull();
    const tickless = decodeInput(encodeInput({ ...input, tick: undefined }));
    expect(tickless?.tick).toBeUndefined();
  });

  test("Delta überträgt Änderungen und Löschungen und benötigt die korrekte Basis", () => {
    const wireFull = encodeSnapshot(initial);
    const before = decodeSnapshot(wireFull);
    const next: Snapshot = {
      ...initial, tick: 101, ack: 56, entities: [player(1, 21), player(2)],
      builds: [], destroyed: [42], events: [{ type: "shot", actor: 1, x: 21 }],
    };
    const delta = encodeSnapshot(next, initial);
    expect(delta.byteLength).toBeLessThan(encodeSnapshot(next).byteLength);
    expect(() => decodeSnapshot(delta)).toThrow();
    expect(() => decodeSnapshot(delta, { ...before, tick: 99 })).toThrow();
    const decoded = decodeSnapshot(delta, before);
    expect(decoded.entities.map(entity => [entity.id, entity.x])).toEqual([[1, 21], [2, 10]]);
    expect(decoded.entities[1]?.name).toBe("SPIELER 2 · Ω");
    expect(decoded.entities[1]?.unlocked).toEqual([0]);
    expect(decoded.builds).toEqual([]);
    expect(decoded.loot).toEqual(before.loot);
    expect(decoded.destroyed).toEqual([42]);
    expect(decoded.events).toEqual(next.events);
    expect(() => decodeSnapshot(delta.slice(0, -1), before)).toThrow();
  });

  test("Ein voller Snapshot stellt den Datenstand nach verworfenem Delta wieder her", () => {
    const before = decodeSnapshot(encodeSnapshot(initial));
    const lost = { ...initial, tick: 101, entities: [player(1, 11)] };
    const later = { ...lost, tick: 102, entities: [player(1, 12)] };
    expect(() => decodeSnapshot(encodeSnapshot(later, lost), before)).toThrow();
    expect(decodeSnapshot(encodeSnapshot(later), before).entities[0]?.x).toBe(12);
  });
});
