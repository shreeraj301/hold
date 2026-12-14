import type { Tower, Enemy, Shot } from "./types";
import { TOWER_ORDER, ENEMIES, START_LIVES, WAVES } from "./balance.ts";
import { layouts } from "./fields.ts";

export type Checkpoint = {
  simTime: number;
  nextId: number;
  shots: Shot[];
  field: number;
  waveIndex: number;
  gold: number;
  lives: number;
  kills: number;
  leaks: number;
  goldEarned: number;
  spent: number;
  bonus: number;
  refund: number;
  speed: 1 | 2;
  towers: Tower[];
  losses: { kind: Enemy["kind"]; wave: number; n: number }[];
  stats: Record<string, { damage: number; kills: number }>;
  stops: number[];
  historyRows: { loss: number; stops: number }[];
  seconds: number;
  guided: boolean;
};
export type RecordData = {
  bestWave: number;
  bestScore: number;
  perfect: boolean;
  checkpoint?: Checkpoint;
  first?: number;
  attempts: number;
  image?: string;
};
const integer = (n: number, max = 1e7) => Number.isInteger(n) && n >= 0 && n <= max;
export function usable(c: Checkpoint, id: number) {
  if (
    !c ||
    c.field !== id ||
    !integer(c.waveIndex, WAVES.length - 1) ||
    !integer(c.lives, START_LIVES) ||
    !c.lives ||
    ![c.gold, c.kills, c.leaks, c.goldEarned, c.spent, c.bonus, c.refund].every((v) =>
      integer(v),
    ) ||
    ![1, 2].includes(c.speed) ||
    !Number.isFinite(c.seconds) ||
    c.seconds < 0 ||
    c.seconds > 18 ||
    typeof c.guided !== "boolean" ||
    !Array.isArray(c.towers) ||
    !Array.isArray(c.stops) ||
    !Array.isArray(c.losses) ||
    !Array.isArray(c.historyRows) ||
    !c.stats ||
    typeof c.stats !== "object"
  )
    return false;
  if (
    !Number.isFinite(c.simTime) ||
    c.simTime < 0 ||
    !integer(c.nextId) ||
    !Array.isArray(c.shots) ||
    !c.shots.every(
      (s) =>
        s &&
        TOWER_ORDER.includes(s.kind) &&
        [s.x, s.y, s.vx, s.vy, s.damage, s.splash, s.ttl, s.destX, s.destY].every(
          Number.isFinite,
        ) &&
        integer(s.targetId),
    )
  )
    return false;
  const used = new Set(layouts[id].set);
  const ids = new Set<number>();
  for (const t of c.towers) {
    if (
      !t ||
      !TOWER_ORDER.includes(t.kind) ||
      !integer(t.c, 15) ||
      !integer(t.r, 9) ||
      t.x !== t.c + 0.5 ||
      t.y !== t.r + 0.5 ||
      !integer(t.id) ||
      t.id >= c.nextId ||
      !t.id ||
      ids.has(t.id) ||
      !integer(t.invested) ||
      !integer(t.dmgRank, 3) ||
      !integer(t.rateRank, 3) ||
      ![t.aim, t.cooldown, t.recoil, t.pulse].every(Number.isFinite) ||
      !["first", "last", "strong", "near"].includes(t.targeting)
    )
      return false;
    const k = t.c + "," + t.r;
    if (used.has(k)) return false;
    used.add(k);
    ids.add(t.id);
  }
  return (
    c.stops.every(Number.isFinite) &&
    c.losses.every(
      (l) => l && Object.hasOwn(ENEMIES, l.kind) && integer(l.wave, 12) && integer(l.n, 6),
    ) &&
    c.historyRows.every((h) => h && integer(h.stops, 100)) &&
    Object.values(c.stats).every((v) => v && Number.isFinite(v.damage) && integer(v.kills))
  );
}

const cache = new Map<string, RecordData>();
export function readRecord(key: string, id: number): RecordData {
  if (cache.has(key)) return cache.get(key)!;
  const r: RecordData = { bestScore: 0, bestWave: 0, perfect: false, attempts: 0 };
  try {
    const data = JSON.parse(localStorage.getItem(key) || "{}");
    if (integer(data.bestScore)) r.bestScore = data.bestScore;
    if (integer(data.bestWave, 12)) r.bestWave = data.bestWave;
    if (integer(data.first)) r.first = data.first;
    if (integer(data.attempts)) r.attempts = data.attempts;
    if (data.perfect === true) r.perfect = true;
    if (
      typeof data.image === "string" &&
      /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+\/]+={0,2}$/.test(data.image) &&
      data.image.slice(22).length % 4 === 0
    )
      r.image = data.image;
    if (usable(data.checkpoint, id)) r.checkpoint = data.checkpoint;
  } catch {
    /* Invalid or inaccessible saves start empty. */
  }
  if (key === "hold-field-v3-0") {
    try {
      const old = JSON.parse(localStorage.getItem("hold-save-v2") || "{}");
      if (integer(old.bestScore)) r.bestScore = Math.max(old.bestScore, r.bestScore);
      if (integer(old.bestWave, 12)) r.bestWave = Math.max(old.bestWave, r.bestWave);
    } catch {
      /* Leave the original record untouched. */
    }
  }
  cache.set(key, r);
  return r;
}
export function writeRecord(key: string, r: RecordData) {
  cache.set(key, r);
  try {
    if (key.startsWith("hold-daily-v1-")) {
      const expiry = new Date(Date.parse(key.slice(-10)) - 14 * 86400000)
        .toISOString()
        .slice(0, 10);
      for (const k of Object.keys(localStorage))
        if (/^hold-daily-v1-\d{4}-\d\d-\d\d$/.test(k) && k.slice(-10) < expiry)
          localStorage.removeItem(k);
    }
    localStorage.setItem(key, JSON.stringify(r));
    return true;
  } catch {
    return false;
  }
}
