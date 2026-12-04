import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { maps, weapons, terrain, mapGeometry } from "../src/shared/catalog";

const root = new URL("../", import.meta.url);

describe("Originalspiel und gemeinsam genutzte Inhalte", () => {
  test("Original-HTML ist bytegenau erhalten", () => {
    const data = readFileSync(new URL("backup/neon-strike-arena-10.8(1).html", root));
    expect(data.byteLength).toBe(160376);
    expect(createHash("sha256").update(data).digest("hex")).toBe("5b9eb57987f82defb36bff3d94897597e586235b24903fc626f1ffb45667925e");
  });

  test("Die neue HTML-Datei enthält keine eingebetteten Script-/Style-Blöcke", () => {
    const html = readFileSync(new URL("public/index.html", root), "utf8");
    expect(html).toMatch(/<script[^>]+src=/i);
    expect(html).toMatch(/<link[^>]+(?:stylesheet|styles\.css)/i);
    expect(html).not.toMatch(/<script\b(?![^>]*\bsrc=)[^>]*>/i);
    expect(html).not.toMatch(/<style\b/i);
    const css = readFileSync(new URL("public/styles.css", root), "utf8");
    expect(css).toContain("#world");
    expect(css).toContain(".weaponhud");
  });

  test("Alle ursprünglichen Arenen und Frontier Island sind vorhanden", () => {
    expect(maps.length).toBeGreaterThanOrEqual(21);
    for (const name of ["Sector 09", "Matrix", "Refinery", "Red Canyon", "Terminal", "Blackwood", "Old Quarter", "Foundry", "Docklands", "Crossroads", "Frontier Island"]) {
      expect(maps.some((map) => map.name === name)).toBe(true);
    }
    const island = maps.find((map) => map.name === "Frontier Island");
    expect(island?.size).toBe(6144);
    expect(island?.royale).toBe(true);
  });

  test("Alle Karten haben endliche, positive Kollisionskörper", () => {
    for (const [index, map] of maps.entries()) {
      const geometry = mapGeometry(map, index);
      expect(geometry.blocks.length).toBeGreaterThan(0);
      for (const shape of [...geometry.blocks, ...geometry.ramps, ...geometry.extra]) {
        expect([shape.x, shape.z, shape.base, shape.w, shape.d, shape.h].every(Number.isFinite)).toBe(true);
        expect(Math.min(shape.w, shape.d, shape.h)).toBeGreaterThan(0);
      }
    }
  });

  test("Frontier-Terrain hat Inland und Küste mit endlicher Höhe", () => {
    const sample = [-3072,-2000,-1000,0,1000,2000,3072].flatMap((x) =>
      [-3072,-1500,0,1500,3072].map((z) => terrain(x, z)));
    expect(sample.every(Number.isFinite)).toBe(true);
    expect(Math.max(...sample)).toBeGreaterThan(40);
    expect(Math.min(...sample)).toBeLessThan(3);
  });

  test("Mindestens alle 15 Originalwaffen haben valide Werte", () => {
    expect(weapons.length).toBeGreaterThanOrEqual(15);
    for (const name of ["RAVEN AR", "VIPER SMG", "BREACH SG", "MANTIS CARBINE", "ATLAS MG", "LYNX DMR"]) {
      expect(weapons.some((weapon) => weapon.name.includes(name))).toBe(true);
    }
    for (const [id, weapon] of weapons.entries()) {
      expect(Number.isFinite(weapon.dmg), `Waffe ${id} hat keinen Schaden`).toBe(true);
      expect(Math.min(weapon.delay, weapon.reload, weapon.dmg, weapon.max, weapon.pellets)).toBeGreaterThan(0);
    }
  });
});
