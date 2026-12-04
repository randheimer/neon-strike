import { createHash } from "node:crypto";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const output = resolve(root, "dist");
await mkdir(output, { recursive: true });
const built = await Bun.build({
  entrypoints: [resolve(root, "src/client/game.ts")],
  outdir: output,
  target: "browser",
  format: "esm",
  sourcemap: "linked",
});
if (!built.success) {
  for (const log of built.logs) console.error(log);
  process.exit(1);
}
await cp(resolve(root, "public"), output, { recursive: true, force: true });
await cp(
  resolve(root, "src/client/online.css"),
  resolve(output, "online.css"),
  { force: true },
);
const jsVersion = createHash("sha256").update(await readFile(resolve(output, "game.js"))).digest("hex").slice(0, 16);
const htmlPath = resolve(output, "index.html");
const html = await readFile(htmlPath, "utf8");
const entry = 'src="/game.js"';
if (!html.includes(entry)) throw new Error("Missing browser entry in index.html.");
const cssVersion = createHash("sha256").update(await readFile(resolve(output, "online.css"))).digest("hex").slice(0, 16);
await writeFile(htmlPath, html.replace(entry, 'src="/game.js?v=' + jsVersion + '"')
  .replace('href="/online.css"', 'href="/online.css?v=' + cssVersion + '"'));
console.log("Browser-Client gebaut.");
