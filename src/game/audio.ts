// Audio is bundled so the same mix plays online and offline.
// Salamander Grand Piano V2, Alexander Holm (CC BY 3.0). Kenney Impact Sounds (CC0).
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

export function createAudio() {
  let ctx: AudioContext | null = null,
    master: GainNode,
    fx: GainNode,
    score: GainNode,
    room: GainNode,
    limiter: DynamicsCompressorNode,
    resonance: ConvolverNode,
    bank = -1,
    version = 0,
    session = 0,
    ended = false;
  let running = false,
    muted = false,
    effectsOn = true,
    scene = 0,
    pressure = 0,
    speed = 1,
    vol = [0.85, 0.55, 0.65],
    field = 0;
  let material: Partial<Record<"score" | "room" | "fx", AudioBuffer>> = {},
    players: Bed[] = [],
    ready: Promise<void> | null = null,
    quietUntil = 0,
    last: Record<string, number> = {},
    issued: number[] = [];
  const seq: Record<string, number> = {};
  const voices = new Set<Voice>();
  let activeBank = -1,
    loaded = -1,
    stage = "prep",
    clock = 0;
  const depth = () =>
    stage === "core"
      ? 0.54
      : stage === "danger"
        ? 0.63
        : stage === "replay"
          ? 0.56
          : stage === "prep"
            ? 0.8
            : 1;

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
    if (!C) return;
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
      for (const n of [fx, score, room]) n.connect(master);
      score.gain.value = room.gain.value = 0;
      master.connect(limiter);
      limiter.connect(ctx.destination);
      resonance = ctx.createConvolver();
      resonance.normalize = false;
      resonance.connect(fx);
      resonate();
      mix();
    } catch {
      ctx = null;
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
    target(fx, effectsOn ? vol[0] : 0, 0.012);
    const alive = running && !muted;
    target(
      score,
      alive ? vol[1] * depth() * (1 - 0.52 * pressure) * (speed > 1 ? 0.84 : 1) : 0,
      alive ? 0.44 : 0.1,
    );
    target(room, alive ? vol[2] * (1 - 0.28 * pressure) : 0, alive ? 0.54 : 0.085);
  }
  function release() {
    session++;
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
  function stopBeds(fade = 0.6) {
    for (const { source, gain } of players) {
      const p = gain.gain,
        t = now();
      p.cancelScheduledValues(t);
      p.setValueAtTime(p.value, t);
      p.linearRampToValueAtTime(0, t + fade);
      source.onended = () => {
        source.disconnect();
        gain.disconnect();
      };
      source.stop(t + fade + 0.01);
    }
    players = [];
    activeBank = -1;
  }
  function startBeds() {
    if (!ctx || !running || activeBank === loaded || !material.score || !material.room || muted)
      return;
    const t = now() + 0.012;
    if (!clock) clock = t;
    stopBeds();
    activeBank = loaded;
    for (const [k, bus] of [
      ["score", score],
      ["room", room],
    ] as const) {
      const s = ctx.createBufferSource(),
        gain = ctx.createGain();
      s.buffer = material[k]!;
      s.loop = true;
      s.loopEnd = k === "score" ? 60 : 31;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(1, t + 0.62);
      s.connect(gain);
      gain.connect(bus);
      s.start(t, (t - clock) % s.loopEnd);
      players.push({ source: s, gain });
    }
    mix();
  }
  function load() {
    if (!ctx || ended) return;
    if (bank === scene) return ready;
    bank = scene;
    const my = ++version,
      ac = ctx,
      id = bank;
    const decode = async (k: "fx" | "score" | "room") => {
      const s = atob(banks[id][k]),
        data = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) data[i] = s.charCodeAt(i);
      return ac.decodeAudioData(data.buffer);
    };
    const impulse = decode("fx");
    ready = impulse
      .then((fx) => {
        if (my === version && !ended) material.fx = fx;
      })
      .catch(() => {});
    Promise.all([decode("score"), decode("room")])
      .then(([score, room]) => {
        if (my !== version || ended) return;
        material.score = score;
        material.room = room;
        loaded = id;
        startBeds();
      })
      .catch(() => {
        if (my === version) bank = -1;
      });
  }
  function unlock() {
    if (ended || muted) return;
    init();
    if (!ctx) return;
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    load();
    startBeds();
  }
  function play(k: string, x = 8, dest = x, intensity = 1, wait = 0) {
    if (!ctx || ended || muted || !effectsOn || vol[0] === 0 || document.hidden) return;
    if (!material.fx) {
      const era = session,
        start = performance.now();
      if (ready && ["place", "win", "send"].includes(k))
        ready.then(() => {
          if (era === session && material.fx && performance.now() - start < 155)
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
        for (const g of [room, score]) {
          const p = g.gain,
            v = p.value;
          p.cancelScheduledValues(t);
          p.setTargetAtTime(v * 0.28, t, 0.033);
          p.setTargetAtTime(v, t + 0.45, 0.48);
        }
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
    resume: unlock,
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
    effects(on: boolean) {
      effectsOn = on;
      mix();
    },
    volumes(v: number[]) {
      vol = v;
      mix();
    },
    palette(n: number) {
      scene = n;
      if (ctx) load();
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
      stopBeds();
      material = {};
      ctx?.close().catch(() => {});
    },
  };
}
export type AudioBus = ReturnType<typeof createAudio>;
