// Audio is bundled so the same mix plays online and offline.
// Salamander Grand Piano V2, Alexander Holm (CC BY 3.0). Kenney Impact Sounds (CC0).
import { DEFAULT_MIX } from "./preferences";
import rawBanks from "./sound.json";
type Bank = {
  index: Record<string, number[]>;
  room: string;
  score: string;
  fx: string;
};
const banks: Bank[] = rawBanks;
type Voice = { s: AudioBufferSourceNode; g: GainNode; attack: boolean };
type Bed = { source: AudioBufferSourceNode; gain: GainNode };
type Channel = "score" | "room" | "fx";
const channels: Channel[] = ["fx", "score", "room"];
const labels = { score: "Music", room: "Room", fx: "Effects" };

export function createAudio(status: (reason: string) => void = () => {}) {
  let ctx: AudioContext | null = null,
    master: GainNode,
    fx: GainNode,
    score: GainNode,
    room: GainNode,
    limiter: DynamicsCompressorNode,
    resonance: ConvolverNode,
    duck: GainNode,
    version = 0,
    session = 0,
    ended = false;
  let running = false,
    muted = false,
    scene = 0,
    pressure = 0,
    speed = 1,
    vol: readonly number[] = DEFAULT_MIX,
    field = 0,
    solo = -1,
    resumeTicket = 0,
    resumeTimer = 0,
    blocked = false;
  let material: Partial<Record<Channel, AudioBuffer>> = {},
    pending: Partial<Record<Channel, Promise<void>>> = {},
    quietUntil = 0,
    last: Record<string, number> = {},
    issued: number[] = [];
  const players: Partial<Record<"score" | "room", Bed>> = {};
  const failed = new Set<Channel>();
  const seq: Record<string, number> = {};
  const voices = new Set<Voice>();
  let stage = "prep",
    clock = 0;
  const depth = () =>
    stage === "menu"
      ? 0.64
      : stage === "core"
        ? 0.8
        : stage === "danger"
          ? 0.85
          : stage === "replay"
            ? 0.83
            : stage === "prep"
              ? 0.94
              : 1;
  function report() {
    if (ended) return;
    const faults = channels.filter((k) => failed.has(k)).map((k) => labels[k]);
    status(
      blocked ? "Sound paused by browser" : faults.length ? faults.join(", ") + " unavailable" : "",
    );
  }
  const now = () => ctx?.currentTime || 0,
    target = (node: GainNode, v: number, t = 0.027) => {
      if (node) {
        const a = node.gain;
        a.cancelScheduledValues(now());
        a.setTargetAtTime(v, now(), t);
      }
    };
  function init() {
    if (ended || ctx) return;
    const C =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) {
      blocked = true;
      report();
      return;
    }
    try {
      ctx = new C({ latencyHint: "interactive" });
      master = ctx.createGain();
      fx = ctx.createGain();
      score = ctx.createGain();
      room = ctx.createGain();
      limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -7;
      limiter.ratio.value = 8;
      limiter.knee.value = 6;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.17;
      duck = ctx.createGain();
      score.connect(duck);
      room.connect(duck);
      duck.connect(master);
      fx.connect(master);
      score.gain.value = room.gain.value = 0;
      master.connect(limiter);
      limiter.connect(ctx.destination);
      resonance = ctx.createConvolver();
      resonance.normalize = false;
      resonance.connect(fx);
      resonate();
      mix();
      ctx.onstatechange = () => {
        if (!ctx || ended) return;
        if (ctx.state === "running") {
          clearTimeout(resumeTimer);
          blocked = false;
          startBeds();
        } else if (!muted && !document.hidden && running) blocked = true;
        report();
      };
    } catch {
      ctx?.close().catch(() => {});
      ctx = null;
      blocked = true;
      report();
    }
  }
  function resonate() {
    if (!ctx) return;
    // A short decaying modal response. The route selects the resonances of the board.
    const ir = ctx.createBuffer(2, Math.ceil(0.31 * ctx.sampleRate), ctx.sampleRate),
      base = [146.83, 164.81, 110, 196, 123.47, 97.998][field] || 146.83;
    for (let ch = 0; ch < 2; ch++) {
      const a = ir.getChannelData(ch);
      for (let j = 0; j < a.length; j++) {
        const t = j / ctx.sampleRate;
        a[j] =
          0.00038 *
          (1 - Math.exp(-t * 370)) *
          (Math.exp(-t * 23) * Math.sin(2 * Math.PI * base * (1 + ch * 0.001) * t) +
            0.52 * Math.exp(-t * 29) * Math.sin(2 * Math.PI * base * (2.013 + ch * 0.004) * t) +
            0.27 * Math.exp(-t * 44) * Math.sin(2 * Math.PI * base * 3.6 * t));
      }
    }
    resonance.buffer = ir;
  }
  function mix() {
    if (!ctx) return;
    target(master, muted ? 0 : 0.95, 0.009);
    target(fx, solo < 1 ? vol[0] : 0, 0.012);
    const alive = running && !muted;
    // Keep the score audible under dense waves. The limiter still covers the full mix.
    const music = 1.6 * vol[1] * depth() * (1 - 0.22 * pressure) * (speed > 1 ? 0.95 : 1);
    const ambience = vol[2] * (stage === "menu" ? 0.73 : 1) * (1 - 0.2 * pressure);
    const hearMusic = alive && (solo === -1 || solo === 1);
    const hearRoom = alive && (solo === -1 || solo === 2);
    target(score, hearMusic ? music : 0, hearMusic ? 0.17 : 0.043);
    target(room, hearRoom ? ambience : 0, hearRoom ? 0.2 : 0.043);
  }
  function release() {
    session++;
    if (ctx) target(duck, 1, 0.025);
    for (const v of voices) {
      try {
        target(v.g, 0, 0.005);
        v.s.stop(now() + 0.028);
      } catch {
        /* The source may have already stopped. */
      }
    }
    voices.clear();
    last = {};
    issued = [];
    quietUntil = 0;
  }
  function retire(key: "room" | "score", fade = 0.36) {
    const bed = players[key];
    if (!bed) return;
    delete players[key];
    const { source, gain } = bed,
      t = now(),
      p = gain.gain;
    const current = p.value;
    p.cancelScheduledValues(t);
    p.setValueAtTime(current, t);
    p.linearRampToValueAtTime(0, t + fade);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    source.stop(t + fade + 0.012);
  }

  function startBeds() {
    if (!ctx || ctx.state !== "running" || ended || !running || muted || document.hidden) return;
    for (const key of ["score", "room"] as const) {
      const buffer = material[key];
      if (!buffer || players[key]?.source.buffer === buffer) continue;
      const t = now() + 0.01;
      if (!clock) clock = t;
      const source = ctx.createBufferSource(),
        gain = ctx.createGain();
      source.buffer = buffer;
      source.loop = true;
      source.loopEnd = Math.min(key === "score" ? 60 : 31, buffer.duration);
      gain.gain.value = 0;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(1, t + (players[key] ? 0.36 : 0.22));
      source.connect(gain);
      gain.connect(key === "score" ? score : room);
      source.start(t, (t - clock) % source.loopEnd);
      retire(key);
      players[key] = { source, gain };
    }
  }

  function load() {
    if (!ctx || ended || muted) return;
    const ac = ctx,
      my = version,
      bank = banks[scene];
    for (const key of channels) {
      if (material[key] || pending[key] || failed.has(key)) continue;
      pending[key] = (async () => {
        const raw = atob(bank[key]),
          bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
        return ac.decodeAudioData(bytes.buffer);
      })()
        .then((buffer) => {
          if (my !== version || ended) return;
          material[key] = buffer;
          startBeds();
        })
        .catch(() => {
          if (my !== version || ended) return;
          failed.add(key);
          if (key !== "fx") retire(key);
          report();
        })
        .finally(() => {
          if (my === version) delete pending[key];
        });
    }
  }

  function unlock(retry = false) {
    if (ended || muted || document.hidden) return;
    if (ctx?.state === "closed") {
      version++;
      ctx.onstatechange = null;
      ctx = null;
      delete players.score;
      delete players.room;
      pending = {};
      clock = 0;
      release();
    }
    init();
    if (!ctx) return;
    if (retry) failed.clear();
    const ac = ctx;
    // Request resume synchronously in this gesture, including the Safari interrupted state.
    if (ac.state !== "running") {
      const ticket = ++resumeTicket;
      const check = () => {
        if (ended || ticket !== resumeTicket || ac !== ctx) return;
        clearTimeout(resumeTimer);
        blocked = ac.state !== "running";
        if (!blocked) startBeds();
        report();
      };
      clearTimeout(resumeTimer);
      resumeTimer = window.setTimeout(check, 1400);
      ac.resume().then(check, check);
    } else if (blocked) {
      blocked = false;
      report();
    }
    load();
    startBeds();
    if (retry) report();
  }

  function play(k: string, x = 8, dest = x, intensity = 1, wait = 0) {
    if (!ctx || ended || muted || solo > 0 || vol[0] === 0 || document.hidden) return;
    if (!material.fx) {
      const era = session,
        start = performance.now();
      if (pending.fx && ["place", "win", "send"].includes(k))
        pending.fx.then(() => {
          if (
            era === session &&
            material.fx &&
            performance.now() - start < (solo === 0 ? 1800 : 250)
          )
            play(k, x, dest, intensity, wait);
        });
      return;
    }
    const t = now(),
      pace = speed > 1 ? 1.36 : 1,
      attack = ["needle", "lance", "bloom", "drift"].includes(k);
    const limits: Record<string, number> = {
      needle: 0.235,
      lance: 0.36,
      bloom: 0.45,
      drift: 1.55,
      leak: 0.38,
      place: 0.066,
      upgrade: 0.135,
      sell: 0.12,
      send: 0.28,
      stop: 0.7,
      core: 0.9,
      win: 0.7,
      fail: 0.64,
      rewind: 0.45,
    };
    const gap = limits[k] || 0.1;
    if (t - (last[k] ?? -10) < gap * (attack ? pace : 1)) return;
    if (attack) {
      issued = issued.filter((z) => z > t - 1);
      if (
        t < quietUntil ||
        issued.length >= (speed === 2 ? 5 : 7) ||
        (issued.at(-1) ?? -10) > t - 0.074 ||
        voices.size >= 6
      )
        return;
      issued.push(t);
    } else if (["core", "leak", "stop", "fail", "win"].includes(k)) {
      quietUntil = t + (k === "leak" ? 0.49 : 0.66);
      for (const v of voices) if (v.attack) target(v.g, 0.09, 0.018);
      if (running && ["leak", "stop", "fail", "win"].includes(k)) {
        // A new cue can't capture a partially ducked volume as the new baseline.
        const p = duck.gain;
        p.cancelScheduledValues(t);
        p.setTargetAtTime(0.58, t, 0.035);
        p.setTargetAtTime(1, t + 0.33, 0.22);
      }
    }
    if (voices.size >= 10) {
      const v = [...voices].find((v) => v.attack) || voices.values().next().value!;
      v.s.stop();
      voices.delete(v);
    }
    last[k] = t;
    let name = k;
    if (attack || k === "place") {
      seq[k] = seq[k] == null ? 0 : (seq[k] + 1 + Math.floor(Math.random() * 2)) % 3;
      name += seq[k];
    }
    const range = banks[scene].index[name];
    if (!range) return;
    const s = ctx.createBufferSource(),
      p = ctx.createStereoPanner(),
      g = ctx.createGain(),
      tone = ctx.createBiquadFilter();
    const onset = t + 0.003 + wait;
    s.buffer = material.fx;
    g.gain.value = intensity * (attack ? 1 - 0.28 * pressure : 1);
    s.playbackRate.value = attack || k === "place" ? 1 + (Math.random() - 0.5) * 0.039 : 1;
    p.pan.setValueAtTime((x - 8) * 0.044, onset);
    p.pan.linearRampToValueAtTime(
      (dest - 8) * 0.044,
      onset + Math.min(0.22, 0.055 + Math.abs(dest - x) * 0.025),
    );
    tone.type = "lowpass";
    tone.frequency.value = attack ? 6700 - pressure * 2300 : 11200;
    tone.Q.value = 0.32;
    s.connect(tone);
    tone.connect(g);
    g.connect(p);
    p.connect(fx);
    if (attack || k === "place") p.connect(resonance);
    const v = { s, g, attack };
    voices.add(v);
    s.onended = () => {
      voices.delete(v);
      for (const ob of [g, p, tone, s]) ob.disconnect();
    };
    s.start(onset, range[0], range[1]);
  }
  return {
    unlock,

    stage(v: string) {
      if (v !== stage) {
        stage = v;
        mix();
      }
    },
    bed(on: boolean) {
      running = on;
      if (on) startBeds();
      mix();
    },
    setMuted(m: boolean) {
      if (m && !muted) release();
      muted = m;
      mix();
    },
    solo(index: number) {
      solo = index;
      mix();
    },
    volumes(v: number[]) {
      vol = v;
      mix();
    },
    palette(n: number) {
      if (scene === n) return;
      scene = n;
      version++;
      release();
      pending = {};
      material = {};
      failed.clear();
      report();
      load();
    },
    focus(id: number) {
      if (id !== field) {
        field = id;
        resonate();
      }
    },
    density(n: number, fast: number) {
      const p = Math.min(1, Math.floor(n / 3) / 5);
      if (p !== pressure || speed !== fast) {
        pressure = p;
        speed = fast;
        mix();
      }
    },
    start() {
      stage = "prep";
      release();
      pressure = 0;
      speed = 1;
      mix();
    },
    place(x = 8) {
      play("place", x);
    },
    lift() {
      play("upgrade");
    },
    sell() {
      play("sell");
    },
    core() {
      stage = "core";
      mix();
      play("core");
    },
    shot(k: string, x = 8, to = x, n = 1) {
      if (k !== "bloom") play(k, x, to, k === "drift" ? Math.min(1.1, 0.68 + n * 0.08) : 1);
    },
    explode(x = 8) {
      play("bloom", x);
    },
    kill(big: boolean, x = 8) {
      if (big) play("stop", x);
    },
    wave() {
      stage = "wave";
      mix();
      play("send");
    },
    leak(x = 8) {
      play("leak", x);
    },
    win() {
      if (now() - (last.stop ?? -9) > 0.5) play("win");
    },
    lose() {
      if (now() - (last.leak ?? -9) > 0.33) play("fail");
    },
    rewind() {
      release();
      play("rewind");
    },
    quiet: release,
    close: release,
    stop() {
      ended = true;
      version++;
      release();
      clearTimeout(resumeTimer);
      if (ctx) ctx.onstatechange = null;
      retire("score", 0);
      retire("room", 0);
      material = {};
      ctx?.close().catch(() => {});
    },
  };
}
export type AudioBus = ReturnType<typeof createAudio>;
