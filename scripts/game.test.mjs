import { test } from "node:test";
import assert from "node:assert/strict";
import { fields, layouts, challenge } from "../src/game/fields.ts";
import { samplePath } from "../src/game/path.ts";
import { usable, readRecord, writeRecord } from "../src/game/progress.ts";

test("Six routes agree with placement, previews and movement", () => {
  assert.equal(fields.length, 6);
  assert.equal(layouts[0].total, 39);
  assert.deepEqual(fields[0].turns, [
    [0, 1],
    [12, 1],
    [12, 4],
    [3, 4],
    [3, 7],
    [15, 7],
  ]);
  for (const [i, f] of fields.entries()) {
    const path = layouts[i];
    for (const [, c, r] of f.display) assert.equal(path.set.has(c + "," + r), false);
    for (const [d, { c, r }] of path.cells.entries()) {
      assert.ok(c >= 0 && c < 16 && r >= 0 && r < 10);
      assert.ok(path.set.has(c + "," + r));
      const { x, y } = samplePath(path, d);
      assert.ok(Math.hypot(c + 0.5 - x, r + 0.5 - y) < 0.001);
    }
  }
  assert.equal(layouts[4].set.size, layouts[4].cells.length - 1);
});

test("Daily uses universal midnight and visits all fields in each rotation", () => {
  const a = challenge(new Date("2026-12-15T05:29:59+05:30"));
  assert.deepEqual(a, challenge(new Date("2026-12-14T00:00:00Z")));
  assert.notEqual(a.day, challenge(new Date("2026-12-15T05:30:00+05:30")).day);
  for (let seq = 3400; seq < 3450; seq++) {
    const days = Array.from({ length: 6 }, (_, d) => challenge(new Date((seq * 6 + d) * 86400000)));
    assert.equal(new Set(days.map((x) => x.id)).size, 6);
  }
});

test("A checkpoint is valid only for its own field and legal placements", () => {
  const c = {
    simTime: 0,
    nextId: 2,
    shots: [],
    field: 0,
    waveIndex: 0,
    gold: 75,
    lives: 18,
    kills: 0,
    leaks: 0,
    goldEarned: 0,
    spent: 50,
    bonus: 0,
    refund: 0,
    speed: 1,
    towers: [],
    losses: [],
    stats: {},
    stops: [],
    historyRows: [],
    seconds: 16,
    guided: false,
  };
  const t = {
    id: 1,
    c: 1,
    r: 2,
    x: 1.5,
    y: 2.5,
    kind: "needle",
    invested: 50,
    dmgRank: 0,
    rateRank: 0,
    aim: 0,
    cooldown: 0,
    recoil: 0,
    pulse: 0,
    targeting: "first",
  };
  assert.ok(usable({ ...c, towers: [t] }, 0));
  assert.equal(usable(c, 1), false);
  for (const edit of [
    { towers: [t, t] },
    { towers: [{ ...t, r: 1, y: 1.5 }] },
    { waveIndex: 12 },
    { gold: -1 },
    { lives: 0 },
    { towers: [null] },
    { seconds: Infinity },
  ]) {
    assert.equal(usable({ ...c, ...edit }, 0), false);
  }
});

test("Ribbon reads the old best, other fields stay independent and corrupt data is ignored", () => {
  const data = new Map([
    ["hold-save-v2", '{"bestWave":8,"bestScore":8900}'],
    ["hold-field-v3-1", "{"],
  ]);
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: (k) => data.get(k), setItem: (k, v) => data.set(k, v) },
  });
  const ribbon = readRecord("hold-field-v3-0", 0),
    fold = readRecord("hold-field-v3-1", 1);
  assert.equal(ribbon.bestScore, 8900);
  assert.equal(ribbon.bestWave, 8);
  assert.equal(fold.bestScore, 0);
  writeRecord("hold-field-v3-1", { ...fold, bestScore: 1000 });
  assert.equal(JSON.parse(data.get("hold-field-v3-1")).bestScore, 1000);
  assert.equal(JSON.parse(data.get("hold-save-v2")).bestScore, 8900);
});
