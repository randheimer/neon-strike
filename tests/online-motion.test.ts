import { expect, test } from "bun:test";
import { PoseBuffer, SnapshotClock } from "../src/client/online-motion";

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