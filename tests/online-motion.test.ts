import { expect, test } from "bun:test";
import { LocalMotionHistory, PoseBuffer, SnapshotClock, stepLocalMotion } from "../src/client/online-motion";

const pose = (x: number, yaw = 0) => ({ x, y: 0, z: 0, yaw });

test("interpolates between server poses, clamps outside the history and takes the short yaw path", () => {
  const b = new PoseBuffer();
  const out = pose(0);
  b.push(2, pose(4, Math.PI - 0.1));
  b.push(4, pose(8, -Math.PI + 0.1));
  b.push(3, pose(100));
  b.sample(3, out);
  expect(out.x).toBe(6);
  expect(out.yaw).toBeCloseTo(Math.PI);
  b.sample(-5, out);
  expect(out.x).toBe(4);
  b.sample(9, out);
  expect(out.x).toBe(8);
  b.push(5, pose(100), true);
  b.sample(4, out);
  expect(out.x).toBe(100);
});

test("jitter buffering keeps constant remote movement smooth across delayed and bunched packets", () => {
  const clock = new SnapshotClock(), buffer = new PoseBuffer(), out = pose(0);
  const jitter = [0, 40, 4, 49, 0, 25];
  const packets = Array.from({ length: 60 }, (_, i) => ({
    tick: i * 2, arrival: i * 200 / 3 + jitter[i % jitter.length]!,
  }));
  let index = 0, last = 0;
  let min = Infinity, max = 0;
  for (let frame = 0; frame < 235; frame++) {
    const now = frame * 50 / 3;
    while (index < packets.length && packets[index]!.arrival <= now) {
      const {tick, arrival} = packets[index++]!;
      clock.push(tick, arrival, 30);
      buffer.push(tick, pose(tick));
    }
    const tick = clock.renderTick(now, 30, 15);
    buffer.sample(tick, out);
    if (frame > 10) {
      min = Math.min(min, out.x - last);
      max = Math.max(max, out.x - last);
      expect(out.x).toBeCloseTo(tick);
    }
    last = out.x;
  }
  expect(min).toBeGreaterThan(0.39);
  expect(max).toBeLessThan(0.69);
  clock.reset();
  clock.push(0, 5000, 30);
  expect(clock.renderTick(5000, 30, 15)).toBeCloseTo(-3);
});
test("local movement advances each rendered frame before the first network ACK", () => {
  for (const fps of [20, 60, 120, 144]) {
    const history = new LocalMotionHistory();
    let x = 0, seq = 1;
    const step = (input: { buttons: number }, dt: number) => { if (input.buttons & 1) x += 6 * dt; };
    for (let frame = 1; frame <= fps / 2; frame++) {
      const dt = 1 / fps, input = { buttons: 1, yaw: 0 };
      history.append(seq, input, dt, false, 0);
      stepLocalMotion(input, dt, false, step);
      if (frame === 1) expect(x).toBeCloseTo(6 * dt);
      seq = 1 + Math.floor(frame * 30 / fps);
    }
    expect(x).toBeCloseTo(3);
    x = 0;
    history.replay((input, dt, dash) => stepLocalMotion(input, dt, dash, step));
    expect(x).toBeCloseTo(3);
    history.acknowledge(seq);
    x = 0;
    history.replay(step);
    expect(x).toBe(0);
  }
});

test("ACK groups and a slow render frame do not repeat jump or dash edges", () => {
  const history = new LocalMotionHistory();
  history.append(4, { buttons: 1, yaw: 0 }, 0.016, false, 0);
  history.append(4, { buttons: 1, yaw: 0 }, 0.016, false, 0);
  history.append(5, { buttons: 17, yaw: 0 }, 0.09, true, 0.05);
  history.acknowledge(4);
  expect(history.replayStartDash(0)).toBe(0.05);
  const parts: Array<{ bits: number; dt: number; dash: boolean }> = [];
  history.replay((input, dt, dash) => stepLocalMotion(input, dt, dash, (f, t, d) => parts.push({ bits: f.buttons, dt: t, dash: d })));
  expect(parts.map(p => p.bits)).toEqual([17, 1, 1]);
  expect(parts.map(p => p.dash)).toEqual([true, false, false]);
  expect(parts.reduce((sum, p) => sum + p.dt, 0)).toBeCloseTo(0.09);
});
