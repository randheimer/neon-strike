import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/server/index";
import { maps } from "../src/shared/catalog";
import { decodeSnapshot, encodeInput, Buttons } from "../src/shared/protocol";

type Envelope = Record<string, any>;
type Frame = Parameters<typeof encodeInput>[0];
type NetSnapshot = ReturnType<typeof decodeSnapshot>;

class Peer {
  public readonly socket: WebSocket;
  readonly inbox: Envelope[] = [];
  latest: NetSnapshot | null = null;
  private own = new AbortController();
  opened: Promise<void>;
  decodeError: unknown = null;
  receivedBytes = 0;
  snapshots = 0;
  constructor(url: string) {
    this.socket = new WebSocket(url);
    this.socket.binaryType = "arraybuffer";
    this.opened = new Promise((resolve, reject) => {
      this.socket.addEventListener("open", () => resolve(), { once: true });
      this.socket.addEventListener("error", event => reject(event), { once: true });
    });
    this.socket.addEventListener("message", event => {
      this.receivedBytes += typeof event.data === "string" ? new TextEncoder().encode(event.data).byteLength : event.data.byteLength;
      if (typeof event.data === "string") this.inbox.push(JSON.parse(event.data));
      else {
        try {
          this.latest = decodeSnapshot(event.data, this.latest ?? undefined);
          this.snapshots++;
        } catch (error) {
          this.decodeError = error;
        }
      }
    });
  }
  send(data: Envelope) {
    this.socket.send(JSON.stringify(data));
  }
  input(frame: Frame) {
    this.socket.send(encodeInput(frame));
  }
  async next(type: string, filter: (event: Envelope) => boolean = () => true, timeout = 2500): Promise<Envelope> {
    return await this.until(() => {
      const index = this.inbox.findIndex(event => event.type === type && filter(event));
      return index < 0 ? undefined : this.inbox.splice(index, 1)[0];
    }, `message ${type}`, timeout);
  }
  async until<T>(check: () => T | undefined | false, what: string, timeout = 2500): Promise<T> {
    const start = performance.now();
    while (performance.now() - start < timeout && !this.own.signal.aborted) {
      if (this.decodeError) throw this.decodeError;
      const value = check();
      if (value !== undefined && value !== false) return value;
      await Bun.sleep(8);
    }
    throw new Error(`Timeout waiting for ${what}; queued frames: ${JSON.stringify(this.inbox.slice(-6))}`);
  }
  close() {
    this.own.abort();
    this.socket.close();
  }
}

const cleanup: Array<() => unknown> = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

function fixture(dbPath = ":memory:") {
  const instance = startServer({ hostname: "127.0.0.1", port: 0, dbPath, logLevel: "silent" });
  cleanup.push(instance.stop);
  const base = `http://127.0.0.1:${instance.server.port}`;
  return { base, ws: base.replace(/^http/, "ws") + "/ws", stop: instance.stop };
}
async function hello(url: string, name: string, resume?: string) {
  const peer = new Peer(url);
  cleanup.push(() => peer.close());
  await peer.opened;
  peer.send({ type: "hello", name, resume });
  const welcome = await peer.next("welcome");
  expect(typeof welcome.id).toBe("number");
  expect(typeof welcome.token).toBe("string");
  return { peer, welcome };
}

async function pair(url: string, mode = "timed") {
  const host = await hello(url, "Test Alpha");
  const guest = await hello(url, "Test Bravo");
  host.peer.send({ type: "create", map: mode === "royale" ? maps.findIndex(m => m.royale) : 0, mode, bots: mode === "royale" ? 100 : 0, private: true, name: "Testlobby" });
  const room = (await host.peer.next("lobby")).room;
  expect(typeof room.code).toBe("string");
  guest.peer.send({ type: "join", code: room.code });
  await guest.peer.next("lobby", x => x.room.code === room.code);
  await host.peer.next("lobby", x => x.room.members.length === 2);
  return { host, guest, room };
}

describe("Bun HTTP / echte WebSockets", () => {
  test("Servermetadaten, Profile, Serverbrowser und Rangliste antworten", async () => {
    const { base } = fixture();
    for (const route of ["/health", "/api/server", "/api/rooms", "/api/profiles", "/api/leaderboard"]) {
      const reply = await fetch(base + route);
      expect(reply.status, route).toBe(200);
      expect(typeof await reply.json()).toBe("object");
    }
  });

  test("Private Lobby: zwei Clients, identischer Matchstart und binäre Snapshots", async () => {
    const { base, ws } = fixture();
    const { host, guest, room } = await pair(ws);

    const list = await (await fetch(base + "/api/rooms")).json();
    expect(JSON.stringify(list)).not.toContain(room.code);

    host.peer.send({ type: "ready", ready: true });
    guest.peer.send({ type: "ready", ready: true });
    await host.peer.next("lobby", x => x.room.members.length === 2 && x.room.members.every((p: Envelope) => p.ready));
    host.peer.send({ type: "start" });
    await Promise.all([host.peer.next("match"), guest.peer.next("match")]);
    const [a, b] = await Promise.all([
      host.peer.until(() => host.peer.latest || undefined, "host snapshot"),
      guest.peer.until(() => guest.peer.latest || undefined, "guest snapshot"),
    ]);
    expect(a!.entities.map(e => e.id).sort()).toEqual([host.welcome.id, guest.welcome.id].sort());
    expect(b!.entities.map(e => e.id).sort()).toEqual([host.welcome.id, guest.welcome.id].sort());
    const before = a!.entities.find(e => e.id === host.welcome.id)!;
    for (let seq = 1; seq <= 8; seq++) {
      if (seq === 3 || seq === 6) continue; // client-side dropped frames, not TCP packet loss
      await Bun.sleep(seq % 2 ? 40 : 80); // jitter before handing inputs to WebSocket
      host.peer.input({ seq, buttons: Buttons.Back, yaw: 0, pitch: 0, weapon: -1, build: -1, tick: b!.tick });
    }
    const changed = await host.peer.until(() => {
      const current = host.peer.latest;
      if (!current || current.ack < 8) return undefined;
      const moved = current.entities.find(e => e.id === host.welcome.id);
      if (!moved || Math.hypot(moved.x - before.x, moved.z - before.z) < .3) return undefined;
      return moved;
    }, "authoritative movement after jitter");
    const seen = await guest.peer.until(() => {
      const e = guest.peer.latest?.entities.find(e => e.id === host.welcome.id);
      return e && e.z >= changed.z - .05 ? e : undefined;
    }, "remote player movement");
    expect(seen.z).toBeGreaterThan(before.z);
    const sent = performance.now();
    host.peer.send({ type: "ping", sent });
    expect((await host.peer.next("pong")).sent).toBe(sent);
    guest.peer.send({ type: "chat", text: "Hallo Alpha" });
    expect((await host.peer.next("chat")).text).toBe("Hallo Alpha");
    host.peer.socket.send(new Uint8Array([0x11, 0x01, 0xff]));
    expect((await host.peer.next("error")).message).toContain("Ungültiges");
  }, 10000);

  test("Matchmaking erzwingt Host und Ready; Match-Statistiken stehen in HTTP-Profil und Rangliste", async () => {
    const { base, ws } = fixture();
    const { host, guest, room } = await pair(ws, "elimination");
    guest.peer.send({ type: "start" });
    expect((await guest.peer.next("error")).message).toContain("Host");
    host.peer.send({ type: "start" });
    expect((await host.peer.next("error")).message).toContain("bereit");
    host.peer.send({ type: "ready", ready: true });
    guest.peer.send({ type: "ready", ready: true });
    await host.peer.next("lobby", x => x.room.members.length === 2 && x.room.members.every((p: Envelope) => p.ready));
    host.peer.send({ type: "start" });
    await Promise.all([host.peer.next("match"), guest.peer.next("match")]);
    guest.peer.send({ type: "leave" });
    const result = await host.peer.next("result");
    expect(result.winner).toBe(host.welcome.id);
    const profileId = host.welcome.profile.id;
    const profile = await (await fetch(base + "/api/profiles/" + profileId)).json();
    expect(profile.profile.matches).toBe(1);
    const board = await (await fetch(base + "/api/leaderboard")).json();
    expect(board.profiles.map((profile: Envelope) => profile.id)).toContain(profileId);
    expect((await (await fetch(base + "/api/rooms")).json()).rooms.find((e: Envelope) => e.code === room.code)).toBeUndefined();
  });

  test("Online-Battle-Royale synchronisiert ausschließlich echte Teilnehmer, unabhängigen Absprung und einen Zuschauer", async () => {
    const { ws } = fixture();
    const { host, guest, room } = await pair(ws, "royale");
    host.peer.send({type:"ready",ready:true}); guest.peer.send({type:"ready",ready:true});
    await host.peer.next("lobby", x => x.room.members.length === 2 && x.room.members.every((p: Envelope) => p.ready));
    host.peer.send({type:"start"});
    await Promise.all([host.peer.next("match"), guest.peer.next("match")]);
    const initial = await guest.peer.until(() => guest.peer.latest ?? undefined, "Battle Bus");
    expect(initial!.total).toBe(2);
    expect(initial!.entities.every(e => !e.bot)).toBe(true);
    expect(initial!.bus).toBeTruthy();
    expect(initial!.entities.find(e => e.id === host.welcome.id)?.phase).toBe("bus");
    host.peer.input({seq:1, buttons:Buttons.Jump, yaw:0, pitch:0, weapon:-1, build:-1});
    const after = await guest.peer.until(() => {
      const current = guest.peer.latest;
      return current?.entities.find(e => e.id === host.welcome.id)?.phase === "fall" ? current : undefined;
    }, "remote client's bus drop");
    expect(after!.entities.find(e => e.id === guest.welcome.id)?.phase).toBe("bus");
    const spectator = await hello(ws, "Test Zuschauer");
    spectator.peer.send({type:"join",code:room.code});
    expect((await spectator.peer.next("match")).spectating).toBe(true);
    const spectating = await spectator.peer.until(() => spectator.peer.latest ?? undefined, "spectator snapshot");
    expect(spectating!.entities.some(e => e.id === spectator.welcome.id)).toBe(false);
  });

  test("SQLite-Profil und Session überstehen einen Server-Neustart", async () => {
    const temp = mkdtempSync(join(tmpdir(), "neon-db-"));
    cleanup.push(() => rmSync(temp, {recursive:true,force:true}));
    const path = join(temp, "neon.sqlite");
    const first = fixture(path);
    const initial = await hello(first.ws, "Persistenz");
    const profileId = initial.welcome.profile.id;
    await first.stop();
    const second = fixture(path);
    const resumed = await hello(second.ws, "Nicht der Name", initial.welcome.token);
    expect(resumed.welcome.profile.id).toBe(profileId);
    expect(resumed.welcome.profile.name).toBe("Persistenz");
  });

  test("16 echte WebSocket-Clients in einer Lobby empfangen Spielzustand und Acks", async () => {
    const { ws } = fixture();
    const clients = await Promise.all(Array.from({ length: 16 }, (_, index) => hello(ws, "Load " + index)));
    const captain = clients[0]!.peer;
    captain.send({ type: "create", map: 0, mode: "timed", bots: 500, name: "Lasttest" });
    const room = (await captain.next("lobby")).room;
    for (const { peer } of clients.slice(1)) peer.send({ type: "join", code: room.code });
    await captain.next("lobby", x => x.room.members.length === clients.length);
    for (const { peer } of clients) peer.send({ type: "ready", ready: true });
    await captain.next("lobby", x => x.room.members.every((p: Envelope) => p.ready));
    captain.send({ type: "start" });
    await Promise.all(clients.map(({ peer }) => peer.next("match")));
    const start = performance.now();
    const bytesBefore = clients.reduce((sum, {peer}) => sum + peer.receivedBytes, 0);
    for (let seq = 1; seq <= 18; seq++) {
      for (const { peer } of clients) peer.input({seq, buttons: Buttons.Right, yaw: 0, pitch: 0, weapon: -1, build: -1});
      await Bun.sleep(33);
    }
    const snapshots = await Promise.all(clients.map(({ peer, welcome }) =>
      peer.until(() => peer.latest && peer.latest.ack >= 18 && peer.latest.entities.some(e => e.id === welcome.id) ? peer.latest : undefined, "load-client ack")));
    expect(snapshots.every(snap => snap!.entities.length === 16 && snap!.entities.every(e => !e.bot))).toBe(true);
    const totalBytes = clients.reduce((sum, {peer}) => sum + peer.receivedBytes, 0) - bytesBefore;
    console.log(`BENCH 16 WebSocket clients, 288 inputs: elapsed=${(performance.now()-start).toFixed(0)} ms, aggregate payload=${totalBytes} bytes`);
  }, 10000);

  test("Wiederverbindung vergibt dieselbe Sitzungs-ID", async () => {
    const { ws } = fixture();
    const first = await hello(ws, "Reconnect");
    const id = first.welcome.id;
    first.peer.close();
    await Bun.sleep(40);
    const reconnected = await hello(ws, "Reconnect", first.welcome.token);
    expect(reconnected.welcome.id).toBe(id);
  });
});
