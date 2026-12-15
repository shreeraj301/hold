import { audioPreferences, DEFAULT_MIX, SETTINGS_KEY, AUDIO_VERSION } from "./preferences";
import sequences from "./tracks.json";
type Clip = {
  tick: number;
  lives: number;
  leaks: number;
  kills: number;
  frames: [number, [number, number, number, number][], number][];
  events: [number, string, number, number, number, number, number[]?][];
};
type Puzzle = {
  candidates: string[];
  fixed: { piece: TowerKind; cell: string }[];
  finalPiece: TowerKind;
  clips: Record<string, Clip>;
  field: string;
  wave: number;
  answer: { cell: string };
};
const tracks = sequences as unknown as Puzzle[];
import { createAudio, type AudioBus } from "./audio";
import {
  EARLY_BONUS,
  ENEMIES,
  MAX_RANK,
  PREP_FIRST,
  PREP_LATER,
  SELL_RATIO,
  START_GOLD,
  START_LIVES,
  TOWER_ORDER,
  TOWERS,
  WAVES,
  padWave,
  rankDamage,
  rankRate,
  scaledGold,
  scaledHp,
  scaledSpeed,
  upgradeCost,
  type TargetMode,
} from "./balance";
import { type EnemyKind, type TowerKind } from "./palette";
import { aimAtPath, cellKey, samplePath, type Cell } from "./path";
import type { Enemy, Floater, Particle, Phase, Shot, Tower } from "./types";

import { fields, layouts, gradeNames, challenge, diagram, type Mode } from "./fields";
import { readRecord, writeRecord, type RecordData, type Checkpoint } from "./progress";
const STEP = 1 / 60;
const LANE_WIDTH = 0.838,
  GATE_RADIUS = LANE_WIDTH / 2;
type SpawnItem = { kind: EnemyKind; at: number };
type G = CanvasRenderingContext2D;
type Paint = string | CanvasGradient;

export function createGame(body: HTMLDivElement) {
  const root = body.getRootNode() as ShadowRoot;
  type Parts = {
    table: HTMLCanvasElement;
    seek: HTMLInputElement;
    board: HTMLCanvasElement;
    example: HTMLCanvasElement;
    finalMap: HTMLCanvasElement;
    dialog: HTMLDialogElement;
  };
  const $ = <K extends string>(id: K) =>
    root.getElementById(id)! as K extends keyof Parts ? Parts[K] : HTMLElement;
  const all = <T extends HTMLElement = HTMLElement>(q: string) =>
    Array.from(body.querySelectorAll<T>(q));
  const lifeCycle = new AbortController();
  const listenerOptions = { signal: lifeCycle.signal };
  const oldTheme = document.querySelector<HTMLMetaElement>("meta[name=theme-color]")?.content;
  const os = matchMedia("(prefers-color-scheme: light)"),
    less = matchMedia("(prefers-reduced-motion: reduce)");
  const pref = {
    theme: "paper",
    ...audioPreferences({}),
    motion: less.matches,
    contrast: false,
    shake: false,
    keys: true,
    taught: false,
  };
  let localSettings = true;
  function persist() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(pref));
      localSettings = true;
    } catch {
      localSettings = false;
    }
  }
  try {
    const previousTheme = localStorage.getItem("hold-theme");
    if (previousTheme === "light" || previousTheme === "dark")
      pref.theme = previousTheme === "light" ? "paper" : "dark";
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
    if (saved && typeof saved === "object" && !Array.isArray(saved)) {
      Object.assign(pref, saved, audioPreferences(saved));
      if (saved.audioVersion !== AUDIO_VERSION) persist();
    }
  } catch {
    // An unreadable preference must never prevent play.
    localSettings = false;
  }
  const glyphs: Record<string, string> = {
    fields: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
    practice: "M12 4a8 8 0 1 1-.01 0M12 9a3 3 0 1 1-.01 0M12 2v4m0 12v4M2 12h4m12 0h4",
    daily: "M3 5h18v16H3zM7 3v4m10-4v4M3 10h18m-13 5h2m4 0h2",
    share: "M12 15V3M7 8l5-5 5 5M4 12v9h16v-9",
    trophy: "M6 3h12v5a6 6 0 0 1-12 0ZM6 6H2q0 6 5 6m11-6h4q0 6-5 6M12 14v6m-5 1h10",
    back: "M20 12H4m7-7-7 7 7 7",
    book: "M12 6C9 4 5 4 2 5v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-3-1-7-1-10 1v14",
    pause: "M7 5h2v14H7zm8 0h2v14h-2z",
    play: "M7 4l12 8-12 8z",
    close: "M6 6l12 12M18 6 6 18",
    volume: "M3 9h4l5-4v14l-5-4H3z M16 9q3 3 0 6m3-9q6 6 0 12",
    mute: "M3 9h4l5-4v14l-5-4H3zM16 10l5 5m0-5-5 5",
    sun: "M17 12a5 5 0 1 0-10 0 5 5 0 0 0 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5",
    moon: "M21 14a9.5 9.5 0 0 1-11-11 9.3 9.3 0 1 0 11 11z",
    settings:
      "M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0m6 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
    heart: "M12 21 3.5 12.5C-2 6 6 0 12 6.7 18 0 26 6 20.5 12.5z",
    coin: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
    check: "M4 13l5 5L20 6",
    clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2",
    reset: "M3 5v6h6M3.5 11a8.5 8.5 0 1 1 2 7",
  };
  function icon(k: string) {
    return (
      '<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.75" fill="' +
      (["heart", "play", "pause"].includes(k) ? "currentColor" : "none") +
      '" stroke-linecap="round" stroke-linejoin="round"><path d="' +
      glyphs[k] +
      '"/></svg>'
    );
  }
  for (const el of all("[data-icon]")) el.innerHTML = icon(el.dataset.icon!);
  const txt = (id: string, v: unknown) => {
      if ($(id).textContent !== String(v)) $(id).textContent = String(v);
    },
    cap = (s: string) => s[0].toUpperCase() + s.slice(1),
    fmt = (n: number) => Number(n.toFixed(2)),
    num = (n: number) => n.toLocaleString("en-US");
  const desc: Record<string, string> = {
    needle: "Fast single shots",
    lance: "Pierces armour",
    bloom: "Area damage",
    drift: "Slows groups",
  };
  const about: Record<string, string> = {
    runner: "Steady pace, moderate health.",
    swift: "Fast and lightly protected.",
    plate: "Armour absorbs 68% of normal damage.",
    wisp: "Low health, travels in large groups.",
    core: "Heavy armour. Costs six lives if it escapes.",
  };
  const modes: Record<string, string> = {
    first: "Furthest along the route",
    last: "Closest to the entrance",
    near: "Closest to this instrument",
    strong: "Most health remaining",
  };
  const enemyColor: Record<string, string> = {
      runner: "#ec906c",
      swift: "#e4b957",
      plate: "#dd795c",
      wisp: "#c984ae",
      core: "#e57059",
    },
    palette: Record<string, string> = {};
  function symbol(k: string, size = 36) {
    return (
      '<canvas aria-hidden="true" class="symbol" data-kind="' +
      k +
      '" width="144" height="144" style="width:' +
      size +
      "px;height:" +
      size +
      'px"></canvas>'
    );
  }
  function btn(action: string, html: string, cls = "", extra = "") {
    return (
      '<button data-act="' + action + '" class="' + cls + '" ' + extra + ">" + html + "</button>"
    );
  }
  function coin(n: number | string) {
    return '<span class="cost">' + icon("coin") + n + "</span>";
  }
  function round(n: number, a: number, b: number) {
    return Math.max(a, Math.min(n, b));
  }
  const tau = 2 * Math.PI;
  const canvas = $("board") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d")!;
  if (!ctx) throw new Error("Canvas is unavailable");

  let shareFile: File | undefined,
    shareURL = "";
  let mode: Mode = "fields",
    fieldId = 0,
    pickedId = 0,
    daily = challenge();
  let practiceWave = 0,
    budget = 125,
    health = 18,
    lastTrial: { kills: number; lost: number; gold: number } | null = null;
  let runKey = "",
    save: RecordData,
    checkpoint: Checkpoint | undefined,
    trial: Checkpoint | undefined;
  let path = layouts[fieldId],
    points: number[] = [],
    exhibit: [TowerKind, number, number][] = [];
  let traceStart = 0,
    clockSecond = -1,
    storageWarning = false;
  const current = () => fields[fieldId];
  const recordKey = () =>
    mode === "daily" ? "hold-daily-v1-" + daily.day : "hold-field-v3-" + fieldId;
  function loadField(id: number) {
    highlighted = "";
    fieldId = id;
    artLayer = undefined;
    path = layouts[id];
    points = current().turns.flatMap(([x, y]) => [x + 0.5, y + 0.5]);
    exhibit = current().display.map(([k, x, y]) => [k, x + 0.5, y + 0.5]);
    runKey = recordKey();
    save = readRecord(runKey, id);
    canvas.setAttribute(
      "aria-label",
      current().name + " field. Arrow keys to move, Enter to place or inspect.",
    );
    traceStart = demoTime;
  }

  function defaultBudget(index: number) {
    return (
      current().gold +
      WAVES.slice(0, index).reduce(
        (sum, w, i) =>
          sum + w.reduce((n, g) => n + scaledGold(ENEMIES[g.kind].gold, i) * g.count, 0),
        0,
      )
    );
  }
  function saveProgress() {
    if (mode === "practice") return;
    if (!writeRecord(runKey, save) && !storageWarning) {
      storageWarning = true;
      tell("Storage unavailable. Progress lasts until you close this tab.");
    }
  }
  function checkpointNow() {
    if (phase !== "prep") return;
    checkpoint = structuredClone({
      field: fieldId,
      simTime,
      nextId,
      shots: shots.filter((s) => s.alive),
      waveIndex,
      gold,
      lives,
      kills,
      leaks,
      goldEarned,
      spent,
      bonus,
      refund,
      towers,
      losses,
      stats,
      stops,
      historyRows,
      speed,
      seconds: Math.max(0, prepEndsAt - simTime),
      guided,
    });
    if (mode !== "practice") {
      save.checkpoint = checkpoint;
      save.bestWave = Math.max(save.bestWave, cleared);
      saveProgress();
    }
  }
  function restore(saved: Checkpoint, practice = false) {
    const c = structuredClone(saved);
    towers.push(...c.towers);
    nextId = c.nextId;
    simTime = c.simTime;
    shots.push(...c.shots);
    prepEndsAt = simTime + (practice ? PREP_FIRST : c.seconds);
    waveIndex = c.waveIndex;
    gold = c.gold;
    lives = c.lives;
    speed = c.speed;
    if (practice) return;
    kills = c.kills;
    leaks = c.leaks;
    goldEarned = c.goldEarned;
    spent = c.spent;
    bonus = c.bonus;
    refund = c.refund;
    stats = c.stats;
    stops = c.stops;
    historyRows = c.historyRows;
    losses = c.losses;
    cleared = c.waveIndex;
    guided = c.guided;
  }
  function prepMenu(animate = false) {
    if (phase !== "menu") return;
    const focused = (root.activeElement as HTMLElement | null)?.dataset?.act;
    daily = challenge();
    loadField(mode === "daily" ? daily.id : pickedId);
    const f = current(),
      saved = mode !== "practice" && save.checkpoint;
    body.dataset.mode = mode;
    all("#modes button").forEach((b) =>
      b.setAttribute("aria-pressed", String(b.dataset.act === "mode-" + mode)),
    );
    const head = $("name");
    head.textContent = f.name;
    head.dataset.size = f.name.length > 8 ? "long" : f.name.length > 6 ? "mid" : "short";
    const grade =
      '<span class="grade" aria-hidden="true">' +
      [1, 2, 3].map((n) => '<i class="' + (n <= f.grade ? "filled" : "") + '"></i>').join("") +
      "</span>" +
      gradeNames[f.grade];
    $("properties").innerHTML =
      mode === "daily"
        ? icon("clock") + '<time id="remaining"></time> until reset'
        : grade + (mode === "fields" ? '<i class="separator"></i>12 waves' : "");
    clockSecond = -1;
    clock();
    $("setup").innerHTML =
      mode === "practice"
        ? [
            ["Wave", practiceWave + 1, 1, 12],
            ["Gold", budget, 50, 5000],
            ["Lives", health, 1, 18],
          ]
            .map(
              ([label, value, min, max]) =>
                '<div class="adjust"><label for="set' +
                label +
                '">' +
                label +
                "</label>" +
                btn(
                  "less-" + label,
                  "−",
                  "",
                  'aria-label="Decrease ' + label + '" ' + (value === min ? "disabled" : ""),
                ) +
                '<input type="number" inputmode="numeric" id="set' +
                label +
                '" min="' +
                min +
                '" max="' +
                max +
                '" value="' +
                value +
                '">' +
                btn(
                  "more-" + label,
                  "+",
                  "",
                  'aria-label="Increase ' + label + '" ' + (value === max ? "disabled" : ""),
                ) +
                "</div>",
            )
            .join("")
        : mode === "daily"
          ? '<div class="conditions">' +
            coin(daily.gold) +
            '<span class="life">' +
            icon("heart") +
            daily.lives +
            "</span>12 waves</div>"
          : "";
    $("startButtons").innerHTML =
      btn(
        "play",
        icon("play") + (saved ? "Continue · " + padWave(saved.waveIndex + 1) : "Play"),
        "primary",
      ) +
      (saved
        ? btn("fresh", "New run", "secondary")
        : btn("guide", icon("book") + "Field guide", "secondary"));
    if (mode === "practice") {
      const z = tracks[fieldId];
      if (!freeSetup) {
        $("setup").innerHTML =
          '<div class="brief"><span>Wave ' +
          padWave(z.wave) +
          "</span><i></i><span>" +
          cap(z.finalPiece) +
          "</span><i></i><span>" +
          icon("heart") +
          " 18</span></div>";
      }
      $("startButtons").innerHTML = freeSetup
        ? btn("play", "Play", "primary") + btn("free", "One move", "secondary")
        : btn("puzzle", "One move", "primary") + btn("free", "Free play", "secondary");
    }
    $("best").innerHTML =
      mode === "practice"
        ? ""
        : mode === "daily"
          ? save.first === undefined
            ? save.attempts
              ? "First attempt underway"
              : ""
            : "First " +
              num(save.first) +
              " · Best " +
              num(save.bestScore) +
              (save.image
                ? btn("share", icon("share"), "icon", 'title="Share best" aria-label="Share best"')
                : "")
          : save.bestScore || save.bestWave
            ? icon("trophy") +
              (save.perfect ? "Perfect" : save.bestWave + "/12") +
              (save.bestScore ? " · " + num(save.bestScore) + " pts" : "")
            : "";
    $("fields").innerHTML =
      mode === "daily"
        ? '<div class="dateLine">' +
          icon("daily") +
          new Intl.DateTimeFormat("en-GB", {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric",
            timeZone: "UTC",
          }).format(new Date(daily.day)) +
          "</div>"
        : fields
            .map((entry, id) => {
              const stats = readRecord("hold-field-v3-" + id, id);
              const state =
                mode === "practice" && !freeSetup
                  ? isSolved(id)
                    ? "Perfect"
                    : ""
                  : stats.perfect
                    ? "Perfect"
                    : stats.checkpoint
                      ? "Wave " + (stats.checkpoint.waveIndex + 1)
                      : stats.bestWave
                        ? stats.bestWave + "/12"
                        : "";
              return btn(
                "field-" + id,
                diagram(id) +
                  '<span class="label"><b>' +
                  entry.name +
                  '</b><span class="' +
                  (state ? "status" : "") +
                  '">' +
                  (state ? state : padWave(id + 1)) +
                  "</span></span>",
                "tile",
                'aria-pressed="' +
                  (id === fieldId) +
                  '" aria-label="' +
                  entry.name +
                  " " +
                  state +
                  '"',
              );
            })
            .join("");
    resize();
    if (mode === "fields" && storedPrint())
      $("best").innerHTML += btn(
        "collection",
        icon("share"),
        "icon",
        'aria-label="Save best board" title="Save best board"',
      );
    if (focused?.startsWith("field-") && mode !== "daily")
      body
        .querySelector<HTMLButtonElement>('#fields [aria-pressed="true"]')
        ?.focus({ preventScroll: true });
    if (animate && !reduceMotion)
      canvas.animate(
        [
          { opacity: 0.52, transform: "translateY(5px) scale(.987)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: 230, easing: "ease-out" },
      );
  }
  function clock() {
    if (mode !== "daily" || phase !== "menu" || modal) return;
    const now = Date.now(),
      second = Math.floor(now / 1000);
    if (clockSecond === second) return;
    clockSecond = second;
    if (challenge(new Date(now)).day !== daily.day) {
      prepMenu(true);
      return;
    }
    const t = Math.ceil((86400000 - (now % 86400000)) / 1000);
    txt(
      "remaining",
      [Math.floor(t / 3600), Math.floor((t % 3600) / 60), t % 60].map(padWave).join(":"),
    );
  }
  function configure(label: string, value: number) {
    if (label === "Wave") {
      practiceWave = round(value, 1, 12) - 1;
      budget = defaultBudget(practiceWave);
    } else if (label === "Gold") budget = round(value, 50, 5000);
    else health = round(value, 1, 18);
    trial = undefined;
    lastTrial = null;
    for (const [key, n] of Object.entries({
      Wave: practiceWave + 1,
      Gold: budget,
      Lives: health,
    })) {
      const input = $("set" + key) as HTMLInputElement;
      input.value = String(n);
      (input.previousElementSibling as HTMLButtonElement).disabled = n <= Number(input.min);
      (input.nextElementSibling as HTMLButtonElement).disabled = n >= Number(input.max);
    }
  }
  $("setup").addEventListener("change", (e) => {
    const input = e.target as HTMLInputElement;
    if (input.tagName !== "INPUT") return;
    if (!Number.isFinite(input.valueAsNumber)) return prepMenu();
    configure(input.id.slice(3), Math.round(input.valueAsNumber));
  });
  function changeMode(next: Mode, id = pickedId) {
    if (next === mode && id === pickedId) return;
    mode = next;
    pickedId = id;
    trial = undefined;
    lastTrial = null;
    loadField(id);
    budget = defaultBudget(practiceWave);

    prepMenu(true);
  }
  function prepareRun(resume: boolean) {
    checkpoint = undefined;
    if (mode === "practice") {
      waveIndex = practiceWave;
      gold = budget;
      lives = health;
      if (trial) restore(trial, true);
      guided = true;
    } else if (resume && save.checkpoint) {
      restore(save.checkpoint);
    } else {
      if (mode === "daily") {
        if (save.attempts > 0 && save.first === undefined) save.first = 0;
        save.attempts++;
        gold = daily.gold;
        lives = daily.lives;
      } else gold = current().gold;
    }
    $("activeField").textContent = (mode === "fields" ? "" : cap(mode) + " · ") + current().name;
    checkpointNow();
  }
  function play(resume = true) {
    if (mode === "daily" && daily.day !== challenge().day) {
      dismiss();
      if (phase !== "menu") begin(true);
      else prepMenu(true);
      return;
    }
    begin(false, resume);
  }
  function retryFailed() {
    if (!checkpoint) return;
    trial = checkpoint;
    mode = "practice";
    pickedId = fieldId;
    practiceWave = trial.waveIndex;
    budget = defaultBudget(practiceWave);
    health = trial.lives;
    lastTrial = null;
    loadField(fieldId);
    begin();
  }

  let audioError = "",
    studioTimer = 0,
    awaitingGesture = false;
  const audio: AudioBus = createAudio((reason) => {
    audioError = reason;
    updateSoundUI();
  });
  let reduceMotion = pref.motion;

  let phase: Phase = "menu";
  let gold = START_GOLD;
  let lives = START_LIVES;
  let waveIndex = 0;
  let simTime = 0;
  let prepEndsAt = PREP_FIRST;
  let speed: 1 | 2 = 1;
  let paused = false;
  let shake = !reduceMotion;
  let placing: TowerKind | null = null;
  let selectedId: number | null = null;
  let hover: Cell | null = null;
  let kills = 0;
  let leaks = 0;
  let goldEarned = 0;
  let cleared = 0;
  let score = 0;
  let banner = 0;
  let gateFlash = 0;
  let trauma = 0;
  let hitstop = 0;
  let pubAcc = 0;
  let nextId = 1;
  const quiet = false;

  const towers: Tower[] = [];
  const enemies: Enemy[] = [];
  const shots: Shot[] = [];
  const particles: Particle[] = [];
  const floaters: Floater[] = [];
  let queue: SpawnItem[] = [];
  let qIndex = 0;

  const view = { cell: 48, ox: 0, oy: 0, w: 1, h: 1 };

  const playing = () => phase === "prep" || phase === "wave";

  const towerAt = (cell: Cell) => towers.find((tower) => tower.c === cell.c && tower.r === cell.r);

  const placeBlock = (cell: Cell): string | null => {
    if (path.set.has(cellKey(cell.c, cell.r))) return "Keep the route clear.";
    if (towerAt(cell)) return TOWERS[towerAt(cell)!.kind].name + " occupies this cell.";
    if (!placing) return null;
    if (gold < TOWERS[placing].cost) return TOWERS[placing].cost - gold + " more gold needed.";
    return null;
  };

  const creepCount = () => enemies.filter((e) => e.alive).length;
  const push = (_force = false) => {
    dirty = true;
  };
  const burst = (x: number, y: number, n: number, color: string, speed = 1.6) => {
    if (quiet || reduceMotion || particles.length > 88) return;
    for (let i = 0; i < n; i++) {
      if (particles.length > 180) particles.shift();
      const a = Math.random() * Math.PI * 2;
      const v = (0.4 + Math.random()) * speed;
      const life = 0.28 + Math.random() * 0.35;
      particles.push({
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        life,
        max: life,
        r: 0.05 + Math.random() * 0.06,
        color,
        square: true,
      });
    }
  };

  const floatText = (x: number, y: number, text: string, color: string) => {
    if (quiet) return;
    if (floaters.length > 36) floaters.shift();
    floaters.push({ x, y, text, color, life: 0.7, max: 0.7 });
  };

  const finish = () => {
    score = cleared * 1000 + kills * 8 + gold + lives * 30;
    finishRun();
    resultPending = true;
    audio.bed(false);
  };

  const punch = (amount: number) => {
    if (reduceMotion) return;
    hitstop = Math.min(0.09, Math.max(hitstop, amount));
  };

  const resetBoard = () => {
    towers.length = 0;
    enemies.length = 0;
    shots.length = 0;
    particles.length = 0;
    floaters.length = 0;
    queue = [];
    qIndex = 0;
    nextId = 1;
    gold = START_GOLD;
    lives = START_LIVES;
    waveIndex = 0;
    simTime = 0;
    kills = 0;
    leaks = 0;
    goldEarned = 0;
    cleared = 0;
    score = 0;
    banner = 0;
    gateFlash = 0;
    trauma = 0;
    hitstop = 0;
    selectedId = null;
    placing = null;
    hover = null;
    paused = false;
    speed = 1;
  };

  const killEnemy = (enemy: Enemy) => {
    if (!enemy.alive) return;
    fracture(enemy);
    hitMark(enemy.x, enemy.y, enemy.kind, enemy.ang, true);
    enemy.alive = false;
    gold += enemy.gold;
    goldEarned += enemy.gold;
    kills += 1;
    floatText(enemy.x, enemy.y - 0.25, `+${enemy.gold}`, palette.success);
    burst(
      enemy.x,
      enemy.y,
      enemy.kind === "core" ? 22 : 8,
      enemyColor[enemy.kind],
      enemy.kind === "core" ? 2.4 : 1.5,
    );
    if (enemy.kind === "core") rememberCue("finish", enemy.x);
    audio.kill(enemy.kind === "core", enemy.x);
    trauma = Math.min(1, trauma + (enemy.kind === "core" ? 0.55 : 0.07));
    punch(enemy.kind === "core" ? 0.08 : 0.032);
  };

  const hurt = (enemy: Enemy, raw: number, pierce: boolean, source: TowerKind) => {
    if (!enemy.alive) return;
    const amount = raw * (pierce ? 1 : enemy.armor);
    recordHit(source, enemy, amount);
    enemy.hp -= amount;
    enemy.flash = 0.08;
    if (enemy.hp <= 0) killEnemy(enemy);
  };

  const leak = (enemy: Enemy): boolean => {
    if (!enemy.alive) return false;
    enemy.alive = false;
    losses.push({
      kind: enemy.kind,
      wave: waveIndex + 1,
      n: Math.min(lives, enemy.leak),
    });
    lives -= enemy.leak;
    leaks += 1;
    gateFlash = 1;
    trauma = Math.min(1, trauma + (enemy.kind === "core" ? 0.85 : 0.42));
    rememberCue("gate", enemy.x);
    audio.leak(enemy.x);
    if (lives <= 0) {
      lives = 0;
      phase = "defeat";
      paused = false;
      finish();
      audio.lose();
      push(true);
      return true;
    }
    return false;
  };

  const pickTarget = (tower: Tower): Enemy | null => {
    const range = TOWERS[tower.kind].range;
    const range2 = range * range;
    let best: Enemy | null = null;
    let bestScore = 0;
    let seeded = false;
    for (const enemy of enemies) {
      if (!enemy.alive) continue;
      const d2 = (enemy.x - tower.x) ** 2 + (enemy.y - tower.y) ** 2;
      if (d2 > range2) continue;
      let score = 0;
      if (tower.targeting === "first") score = enemy.s;
      else if (tower.targeting === "last") score = -enemy.s;
      else if (tower.targeting === "near") score = -d2;
      else score = enemy.hp;
      if (!seeded || score > bestScore) {
        seeded = true;
        bestScore = score;
        best = enemy;
      }
    }
    return best;
  };

  const fire = (tower: Tower, target: Enemy) => {
    const spec = TOWERS[tower.kind];
    const damage = rankDamage(tower.kind, tower.dmgRank);
    const speedShot = spec.shotSpeed;
    let tx = target.x;
    let ty = target.y;
    if (tower.kind === "lance") {
      const dist = Math.hypot(target.x - tower.x, target.y - tower.y);
      const travel = dist / speedShot;
      const slow = simTime < target.slowUntil ? target.slowMul : 1;
      const future = samplePath(path, target.s + target.speed * slow * travel);
      tx = future.x;
      ty = future.y;
    }
    const dx = tx - tower.x;
    const dy = ty - tower.y;
    const dist = Math.hypot(dx, dy) || 0.001;
    shots.push({
      alive: true,
      kind: tower.kind,
      x: tower.x,
      y: tower.y,
      vx: (dx / dist) * speedShot,
      vy: (dy / dist) * speedShot,
      damage,
      splash: spec.splash,
      pierce: spec.pierce,
      ttl: 1.8,
      homing: tower.kind !== "bloom",
      targetId: target.id,
      destX: tx,
      destY: ty,
    });
    tower.recoil = 1;
    trace(tower, tx, ty);
    rememberCue(tower.kind, tower.x, tx);
    audio.shot(tower.kind, tower.x, tx);
  };

  const explode = (shot: Shot) => {
    shot.alive = false;
    for (const enemy of enemies) {
      if (!enemy.alive) continue;
      const d2 = (enemy.x - shot.x) ** 2 + (enemy.y - shot.y) ** 2;
      if (d2 <= shot.splash * shot.splash) {
        hurt(enemy, shot.damage, false, shot.kind);
      }
    }
    burst(shot.x, shot.y, 14, palette.ember, 2.1);
    if (particles.length < 180) {
      const life = 0.4;
      particles.push({
        x: shot.x,
        y: shot.y,
        vx: 0,
        vy: 0,
        life,
        max: life,
        r: 0.2,
        color: palette.ember,
        square: false,
        ring: true,
      });
    }
    trauma = Math.min(1, trauma + (shake ? 0.16 : 0));
    punch(0.045);
    hitMark(shot.x, shot.y, "bloom", 0);
    rememberCue("impact", shot.x);
    audio.explode(shot.x);
    if (!reduceMotion) petals.push([shot.x, shot.y, simTime]);
  };

  const sweepHit = (x0: number, y0: number, x1: number, y1: number, enemy: Enemy) => {
    const vx = x1 - x0;
    const vy = y1 - y0;
    const wx = enemy.x - x0;
    const wy = enemy.y - y0;
    const len2 = vx * vx + vy * vy || 1e-6;
    let t = (wx * vx + wy * vy) / len2;
    if (t < 0 || t > 1) return null;
    t = Math.max(0, Math.min(1, t));
    const dx = enemy.x - (x0 + vx * t);
    const dy = enemy.y - (y0 + vy * t);
    const rr = 0.16 + enemy.radius * 0.35;
    if (dx * dx + dy * dy > rr * rr) return null;
    return t;
  };

  const driftTick = (tower: Tower) => {
    const spec = TOWERS.drift;
    const damage = rankDamage("drift", tower.dmgRank);
    const range2 = spec.range * spec.range;
    let hits = 0;
    for (const enemy of enemies) {
      if (!enemy.alive) continue;
      const d2 = (enemy.x - tower.x) ** 2 + (enemy.y - tower.y) ** 2;
      if (d2 > range2) continue;
      enemy.slowMul = spec.slow;
      enemy.slowUntil = simTime + 0.62;
      recordHit("drift", enemy, damage * enemy.armor);
      enemy.hp -= damage * enemy.armor;
      enemy.flash = Math.max(enemy.flash, 0.04);
      hits += 1;
      if (enemy.hp <= 0) killEnemy(enemy);
    }
    if (hits > 0) {
      tower.pulse = 1;
      rememberCue("drift", tower.x, tower.x, hits);
      audio.shot("drift", tower.x, tower.x, hits);
    }
    return hits;
  };

  const beginWave = (early: boolean) => {
    if (phase !== "prep") return;
    tape.length = 0;
    liveCues.length = 0;
    showTimes = false;
    checkpointNow();
    if (early && prepEndsAt - simTime > 0.35) {
      gold += EARLY_BONUS;
      bonus += EARLY_BONUS;
    }
    const groups = WAVES[waveIndex] ?? [];
    queue = [];
    for (const group of groups) {
      for (let i = 0; i < group.count; i++) {
        queue.push({
          kind: group.kind,
          at: simTime + group.delay + i * group.interval,
        });
      }
    }
    queue.sort((a, b) => a.at - b.at);
    qIndex = 0;
    phase = "wave";
    recordWave();
    banner = 1.45;
    audio.wave();
    push(true);
  };

  const spawn = (kind: EnemyKind) => {
    const spec = ENEMIES[kind];
    const at = samplePath(path, 0);
    if (kind === "core") {
      arrival = simTime;
      audio.core();
    }
    const hp = scaledHp(spec.hp, waveIndex);
    enemies.push({
      id: nextId++,
      kind,
      alive: true,
      x: at.x,
      y: at.y,
      ang: at.ang,
      s: 0,
      hp,
      maxHp: hp,
      speed: scaledSpeed(spec.speed, waveIndex),
      gold: scaledGold(spec.gold, waveIndex),
      leak: spec.leak,
      armor: spec.armor,
      radius: spec.radius,
      slowMul: 1,
      slowUntil: 0,
      flash: 0,
      born: 0.18,
    });
  };

  const onCleared = () => {
    cleared = waveIndex + 1;
    if (mode === "practice") cleared = 1;
    if (mode === "practice" || waveIndex >= WAVES.length - 1) {
      phase = "victory";
      paused = false;
      finish();
      audio.win();
      push(true);
      return;
    }
    waveIndex += 1;
    phase = "prep";
    prepEndsAt = simTime + PREP_LATER;
    checkpointNow();
    push(true);
  };

  const tryPlace = (cell: Cell) => {
    if (!placing || !playing()) return false;
    if (placeBlock(cell)) {
      push(true);
      return false;
    }
    const spec = TOWERS[placing];
    gold -= spec.cost;
    spent += spec.cost;
    const x = cell.c + 0.5;
    const y = cell.r + 0.5;
    towers.push({
      id: nextId++,
      kind: placing,
      c: cell.c,
      r: cell.r,
      x,
      y,
      aim: aimAtPath(path, x, y),
      cooldown: 0.15,
      recoil: 0,
      pulse: 0,
      dmgRank: 0,
      rateRank: 0,
      targeting: "first",
      invested: spec.cost,
    });
    burst(x, y, 8, palette.ink, 1.1);
    audio.place(x);
    push(true);
    return true;
  };

  const step = (dt: number) => {
    simTime += dt;
    if (shine.length) shine = shine.filter((e) => simTime - e.t < 0.52);
    if (phase === "prep" && simTime >= prepEndsAt) beginWave(false);
    if (phase === "wave") {
      while (qIndex < queue.length && queue[qIndex].at <= simTime) {
        spawn(queue[qIndex].kind);
        qIndex += 1;
      }
      for (const enemy of enemies) {
        if (!enemy.alive) continue;
        if (simTime >= enemy.slowUntil) enemy.slowMul = 1;
        const slow = enemy.slowMul;
        enemy.s += enemy.speed * slow * dt;
        enemy.flash = Math.max(0, enemy.flash - dt);
        enemy.born = Math.max(0, enemy.born - dt);
        if (enemy.s >= path.total) {
          if (leak(enemy)) return;
          continue;
        }
        const at = samplePath(path, enemy.s);
        enemy.x = at.x;
        enemy.y = at.y;
        enemy.ang = at.ang;
      }
      if (phase !== "wave") return;
      for (const tower of towers) {
        const rate = rankRate(tower.kind, tower.rateRank);
        const interval = 1 / rate;
        tower.cooldown -= dt;
        tower.recoil *= Math.exp(-10 * dt);
        tower.pulse = Math.max(0, tower.pulse - dt * 1.6);
        const target = tower.kind === "drift" ? null : pickTarget(tower);
        if (target) {
          const ang = Math.atan2(target.y - tower.y, target.x - tower.x);
          tower.aim = lerpAngle(tower.aim, ang, 1 - Math.exp(-12 * dt));
        }
        if (tower.cooldown > 0) continue;
        if (tower.kind === "drift") {
          if (driftTick(tower) > 0) tower.cooldown += interval;
        } else if (target) {
          fire(tower, target);
          tower.cooldown += interval;
          if (tower.cooldown < 0) tower.cooldown = 0;
        }
      }
      for (const shot of shots) {
        if (!shot.alive) continue;
        if (shot.homing) {
          const target = enemies.find((enemy) => enemy.id === shot.targetId && enemy.alive);
          if (target) {
            const ang = Math.atan2(target.y - shot.y, target.x - shot.x);
            const spd = Math.hypot(shot.vx, shot.vy);
            const cur = Math.atan2(shot.vy, shot.vx);
            const next = lerpAngle(cur, ang, 1 - Math.exp(-9 * dt));
            shot.vx = Math.cos(next) * spd;
            shot.vy = Math.sin(next) * spd;
          }
        }
        const x0 = shot.x;
        const y0 = shot.y;
        shot.x += shot.vx * dt;
        shot.y += shot.vy * dt;
        shot.ttl -= dt;
        if (shot.splash > 0) {
          const dx = shot.destX - shot.x;
          const dy = shot.destY - shot.y;
          const passing = dx * shot.vx + dy * shot.vy < 0;
          if (passing || dx * dx + dy * dy < 0.03 || shot.ttl <= 0) {
            shot.x = shot.destX;
            shot.y = shot.destY;
            explode(shot);
          }
          continue;
        }
        let best: Enemy | null = null;
        let bestT = 2;
        for (const enemy of enemies) {
          if (!enemy.alive) continue;
          const hit = sweepHit(x0, y0, shot.x, shot.y, enemy);
          if (hit !== null && hit < bestT) {
            bestT = hit;
            best = enemy;
          }
        }
        if (best) {
          shot.alive = false;
          hitMark(best.x, best.y, shot.kind, Math.atan2(shot.vy, shot.vx));
          hurt(best, shot.damage, shot.pierce, shot.kind);
          burst(best.x, best.y, 4, shot.kind === "lance" ? palette.violet : palette.ink, 1);
        } else if (shot.ttl <= 0) shot.alive = false;
      }
      if (phase === "wave" && qIndex >= queue.length && creepCount() === 0) onCleared();
    }

    for (const particle of particles) {
      particle.life -= dt;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vx *= Math.exp(-2.2 * dt);
      particle.vy *= Math.exp(-2.2 * dt);
    }
    for (const floater of floaters) {
      floater.life -= dt;
      floater.y -= dt * 0.55;
    }
    banner = Math.max(0, banner - dt);
    gateFlash = Math.max(0, gateFlash - dt * 1.4);
    if (shake) trauma = Math.max(0, trauma - dt * 1.7);
    else trauma = 0;

    compact(enemies, (enemy) => enemy.alive);
    compact(shots, (shot) => shot.alive);
    compact(particles, (particle) => particle.life > 0);
    compact(floaters, (floater) => floater.life > 0);
  };

  const layer = document.createElement("canvas");
  let color: Record<string, string> = {},
    px = 1,
    uiTime = 0,
    demoTime = 0,
    demoRun = !pref.motion,
    dirty = true,
    resultPending = false,
    previous = 0,
    spent = 0,
    bonus = 0,
    refund = 0,
    losses: { kind: EnemyKind; wave: number; n: number }[] = [],
    stats: Record<string, { damage: number; kills: number }> = {},
    guided = false,
    keyCell: Cell | null = null,
    touch = false,
    flashId = 0,
    flashAt = 0,
    modal = "",
    section = "Route",
    demoItem = "needle",
    demoClock = 0,
    returnFocus: HTMLElement | null = null,
    fromPause = false;
  const colors = () => {
    const paper = pref.theme === "paper" || (pref.theme === "system" && os.matches);
    body.classList.toggle("paper", paper);
    body.classList.toggle("contrast", pref.contrast);
    body.classList.toggle("reduce", pref.motion);
    const pick = (a: string, b: string) => (paper ? b : a);
    color = {
      bg: pick("#101213", "#f3f1eb"),
      ink: pick("#f1f1eb", "#202522"),
      grid: pick("#262b2c", "#dee0d7"),
      major: pick("#495150", "#b3b8ae"),
      label: pick("#8c9695", "#616c65"),
      route: pick("#303638", "#d9dbd3"),
      edge: pick("#464e50", "#c0c4ba"),
      dash: pick("#747e7e", "#888f86"),
      mint: pick("#a8e3cf", "#186b54"),
      needle: pick("#f4f1df", "#343834"),
      lance: pick("#b7b3ff", "#5955b4"),
      bloom: pick("#ff9566", "#c14d1a"),
      drift: pick("#76d5bf", "#10776a"),
      red: pick("#ff8968", "#bc4021"),
      runner: pick("#f39571", "#c4552e"),
      swift: pick("#ffcc75", "#a96909"),
      wisp: pick("#f0a5c5", "#ac427d"),
      plate: pick("#e08766", "#9b4326"),
      core: pick("#ff714c", "#b83218"),
    };
    skin(paper);
    if (pref.contrast)
      Object.assign(color, {
        grid: pick("#42494b", "#c9ccc6"),
        edge: color.label,
        dash: color.ink,
        label: color.ink,
        route: pick("#4b5253", "#c5c8bf"),
      });
    Object.assign(palette, {
      ink: color.ink,
      success: color.mint,
      ember: color.bloom,
      violet: color.lance,
      muted: color.label,
    });
    Object.keys(enemyColor).forEach((k) => (enemyColor[k] = color[k]));
    $("theme").innerHTML = icon(paper ? "moon" : "sun");
    $("theme").title = paper ? "Switch to Graphite" : "Switch to Paper";
    $("theme").setAttribute("aria-label", $("theme").title);
    body.classList.toggle("noShortcuts", !pref.keys);
    $("speed").title = pref.keys ? "Change speed (F)" : "Change speed";
    body.querySelector<HTMLElement>("[data-act=pause]")!.title = pref.keys ? "Pause (P)" : "Pause";
    body.style.setProperty("--entry", paper ? "#086C59" : "#117461");
    body.style.setProperty("--exit", paper ? "#CF431C" : "#D94B1F");
    updateSoundUI();
    reduceMotion = pref.motion;
    shake = pref.shake && !reduceMotion;
  };
  function line(
    g: G,
    p: number[],
    c: Paint | null,
    w: number,
    close = false,
    fill: Paint | false = false,
  ) {
    g.beginPath();
    g.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
    if (close) g.closePath();
    if (fill) {
      g.fillStyle = fill;
      g.fill();
    }
    if (c) {
      g.strokeStyle = c;
      g.lineWidth = w;
      g.stroke();
    }
  }
  function ring(g: G, x: number, y: number, r: number, c: Paint, w = 0, from = 0, to = tau) {
    g.beginPath();
    g.arc(x, y, r, from, to);
    if (w) {
      g.strokeStyle = c;
      g.lineWidth = w;
      g.stroke();
    } else {
      g.fillStyle = c;
      g.fill();
    }
  }
  function at(g: G, x: number, y: number, angle: number, scale = 1) {
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    g.scale(scale, scale);
    g.lineCap = "round";
    g.lineJoin = "round";
  }
  function symbols() {
    for (const el of all<HTMLCanvasElement>("canvas.symbol")) {
      const g = el.getContext("2d")!,
        k = el.dataset.kind!;
      g.setTransform(144, 0, 0, 144, 0, 0);
      g.clearRect(0, 0, 1, 1);
      if (TOWERS[k as TowerKind]) piece(g, k as TowerKind, 0.5, 0.515, -0.76, 0.94);
      else unit(g, k as EnemyKind, 0.5, 0.5, 0, k === "core" ? 1 : 1.6);
    }
  }
  function coverage(x: number, y: number, r: number) {
    let length = 0;
    for (let i = 0; i < points.length - 2; i += 2) {
      const [ax, ay, bx, by] = points.slice(i, i + 4),
        len = Math.hypot(bx - ax, by - ay),
        vx = (bx - ax) / len,
        vy = (by - ay) / len;
      const h = (x - ax) * vx + (y - ay) * vy,
        perp = (x - ax) * vy - (y - ay) * vx;
      if (Math.abs(perp) >= r) continue;
      const l = Math.sqrt(r * r - perp * perp),
        p = Math.max(0, h - l),
        q = Math.min(len, h + l);
      if (p >= q) continue;
      length += q - p;
    }
    return length;
  }
  function range(g: G, x: number, y: number, k: TowerKind, preview = false) {
    const r = TOWERS[k as TowerKind].range,
      c = preview ? color[k] : color.mint;
    g.save();
    g.beginPath();
    g.rect(0, 0, 16, 10);
    g.clip();
    maskGates(g);
    ring(g, x, y, r, c + (preview ? "0e" : "15"));
    g.setLineDash([0.09, 0.084]);
    ring(g, x, y, r, c + (preview ? "90" : "e0"), 0.03);
    g.setLineDash([]);
    if (!preview && coverage(x, y, r) > 0) {
      // Reuse the exact route, including arcTo bends. Only the analytical centerline counts for range.
      g.beginPath();
      g.arc(x, y, r, 0, tau);
      g.clip();
      g.lineCap = g.lineJoin = "round";
      route(g, color.mint + "50", LANE_WIDTH - 0.068);
      route(g, color.mint, 0.067);
    }
    g.restore();
  }
  function alpha(n: number) {
    return Math.floor(round(n, 0, 1) * 255)
      .toString(16)
      .padStart(2, "0");
  }
  function render() {
    if (phase === "menu") {
      drawTable();
      return;
    }
    const g = ctx,
      s = view.cell;
    g.direction = "ltr";
    g.textAlign = "center";
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    const j = shake && playing() && !paused ? trauma * trauma * 0.14 : 0;
    g.translate((Math.random() - 0.5) * s * px * j, (Math.random() - 0.5) * s * px * j);
    g.drawImage(layer, 0, 0);
    g.translate(view.ox * px, view.oy * px);
    g.scale(s * px, s * px);
    g.lineJoin = "round";
    g.lineCap = "round";
    if (!reduceMotion && playing()) runningLights(g);
    const selected = towers.find((t) => t.id === selectedId),
      cell = hover || keyCell;
    if (selected) range(g, selected.x, selected.y, selected.kind);
    if (cell && playing() && (!selected || placing || keyCell)) {
      const { c, r } = cell,
        blocked = placing && placeBlock(cell),
        tint = blocked ? color.red : color.mint;
      if (placing && !blocked) {
        range(g, c + 0.5, r + 0.5, placing);
        piece(g, placing, c + 0.5, r + 0.5, aimAtPath(path, c + 0.5, r + 0.5), 0.88);
      }
      g.strokeStyle = tint;
      g.lineWidth = 0.035;
      g.fillStyle = tint + "14";
      g.fillRect(c, r, 1, 1);
      corners(g, c + 0.03, r + 0.03, 0.94, tint);
      if (blocked) line(g, [c + 0.36, r + 0.36, c + 0.64, r + 0.64], tint, 0.05);
    }
    if (!reduceMotion) {
      drawTraces(g);
      petals = petals.filter((p) => simTime - p[2] < 0.22);
      for (const [x, y, t] of petals) bloomMarks(g, x, y, (simTime - t) / 0.22);
    }
    for (const t of towers) {
      const z = !reduceMotion && t.id === flashId ? Math.max(0, 1 - (uiTime - flashAt) / 0.28) : 0;
      if (t.id === selectedId) ring(g, t.x, t.y, 0.545, color.mint, 0.04);
      if (z > 0) ring(g, t.x, t.y, 0.48 + (1 - z) * 0.39, color.mint + alpha(z), 0.045);
      if (t.pulse > 0 && !reduceMotion) driftMarks(g, t.x, t.y, (1 - t.pulse) / 0.448);
      piece(
        g,
        t.kind,
        t.x,
        t.y - (z > 0.5 ? 0.26 * (2 * z - 1) ** 3 : 0),
        t.kind === "drift" && !reduceMotion
          ? simTime * 0.48
          : lerpAngle(prior.get(t)?.[0] ?? t.aim, t.aim, fraction),
        0.96 + 0.09 * z * Math.cos(8 * (1 - z)),
        reduceMotion ? 0 : t.recoil,
        t.dmgRank + t.rateRank,
      );
    }
    if (soldPiece && !reduceMotion) {
      const t = soldPiece.p,
        v = round((uiTime - soldPiece.time) / 0.21, 0, 1);
      if (v < 1) {
        g.save();
        g.globalAlpha = 1 - v;
        piece(g, t.kind, t.x, t.y + v * 0.11, t.aim + v * 0.4, 1 - v * 0.83);
        g.restore();
      } else soldPiece = undefined;
    }
    for (const live of alertShown
      ? [...enemies].sort((a, b) => Number(a.kind === "core") - Number(b.kind === "core"))
      : enemies) {
      if (!live.alive) continue;
      const e = {
        ...live,
        ...motion(mixNum(prior.get(live)?.[0] ?? live.s, live.s, fraction)),
      };
      if (e.kind === "core") bossAura(g, e);
      unit(
        g,
        e.kind,
        e.x,
        e.y,
        e.ang,
        reduceMotion ? 1 : 1 - e.born * 1.45,
        reduceMotion ? 0 : e.flash,
        e.hp / e.maxHp,
        simTime + (fraction - 1) * STEP,
      );
      const r = e.radius + 0.11;
      if (e.slowMul < 1) ring(g, e.x, e.y, r, color.drift, 0.035);
      if (e.hp < e.maxHp) {
        const w = Math.max(0.4, e.radius * 1.7),
          y = e.y - r - 0.06;
        line(g, [e.x - w / 2, y, e.x + w / 2, y], color.bg, 0.092);
        line(g, [e.x - w / 2, y, e.x - w / 2 + (w * e.hp) / e.maxHp, y], color[e.kind], 0.054);
      }
    }
    for (const b of shots) {
      if (!b.alive) continue;
      const prev = prior.get(b);
      dart(
        g,
        b.kind,
        mixNum(prev?.[0] ?? b.x, b.x, fraction),
        mixNum(prev?.[1] ?? b.y, b.y, fraction),
        Math.atan2(b.vy, b.vx),
        simTime,
      );
    }
    if (!reduceMotion) {
      for (const e of shine)
        contact(g, e.x, e.y, e.k, (simTime - e.t) / (e.broken ? 0.42 : 0.21), e.ang, e.broken);
      for (const p of particles) {
        if (!p.ring) continue;
        g.globalAlpha = round(p.life / p.max, 0, 1);
        if (p.ring) ring(g, p.x, p.y, 0.18 + 1 - g.globalAlpha, p.color, 0.04);
        else {
          g.fillStyle = p.color;
          g.fillRect(p.x, p.y, p.r, p.r);
        }
      }
      g.globalAlpha = 1;
      g.save();
      g.scale(1 / s, 1 / s);
      for (const f of floaters) {
        if (f.life < 0 || !playing()) continue;
        g.globalAlpha = f.life / f.max;
        g.font = "bold " + Math.max(0.29 * s, 11) + 'px "Commit Mono",monospace';
        g.fillStyle = f.color;
        g.fillText(f.text, f.x * s, f.y * s);
      }
      g.restore();
    }
    if (gateFlash > 0 && playing())
      ring(g, path.pts.at(-1)!.x, path.pts.at(-1)!.y, 0.6, color.red + alpha(gateFlash), 0.07);
  }
  function guideDraw() {
    const el = $("example");
    if (!el) return;
    const g = el.getContext("2d")!,
      t = demoClock,
      k = demoItem,
      td = TOWERS[k as TowerKind],
      a = td ? 2.32 : 1.52;
    g.setTransform(100, 0, 0, 100, 0, 0);
    g.clearRect(0, 0, 12, 3.2);
    line(g, [0.5, a, 11.5, a], color.route, 0.8);
    g.setLineDash([0.1, 0.2]);
    line(g, [0.5, a, 11.5, a], color.dash, 0.03);
    g.setLineDash([]);
    const spd = td ? 1.7 : ENEMIES[k as EnemyKind].speed,
      x = 0.6 + ((t * spd + 4.1) % 10.7);
    if (td) {
      const ang = Math.atan2(a - 0.84, x - 6),
        f = (t * td.rate) % 1;
      ring(g, 6, 0.84, td.range, color[k] + "18");
      ring(g, 6, 0.84, td.range, color[k] + "88", 0.03);
      if (Math.hypot(x - 6, a - 0.84) < td.range) {
        if (k === "drift") ring(g, 6, 0.84, 0.52 + 1.33 * f, color.drift, 0.045);
        else {
          line(g, [6, 0.84, x, a], color[k] + alpha(1 - f), 0.045);
          ring(g, 6 + (x - 6) * f, 0.84 + (a - 0.84) * f, 0.08, color[k]);
          if (k === "bloom") ring(g, x, a, 1.05 * f, color.bloom, 0.04);
        }
      }
      piece(g, k as TowerKind, 6, 0.84, ang, 1.25);
    }
    unit(g, td ? "runner" : (k as EnemyKind), x, a, 0, td ? 1.1 : 1.84);
  }
  let petals: number[][] = [];
  let light = true,
    tabletop = false,
    arrival = -100,
    trails: {
      k: TowerKind;
      x: number;
      y: number;
      u: number;
      v: number;
      time: number;
    }[] = [],
    historyRows: { loss: number; stops: number }[] = [],
    highlighted = "",
    transitionCopy: HTMLCanvasElement | null = null;
  const tilt = -0.315,
    squash = 0.735;
  function skin(p: boolean) {
    artLayer = undefined;
    cutBase = undefined;
    light = p;
    Object.assign(
      color,
      p
        ? {
            bg: "#f3f1e9",
            top: "#f8f6ee",
            ink: "#1b2322",
            grid: "#dcdad1",
            major: "#b2b6ae",
            label: "#606b64",
            route: "#c6cbc1",
            edge: "#8e988e",
            dash: "#727e75",
            mint: "#006755",
            needle: "#202c2c",
            lance: "#6956cb",
            bloom: "#de4e20",
            drift: "#008978",
            red: "#d7411a",
            runner: "#f06434",
            swift: "#f1a025",
            plate: "#3b4a4c",
            wisp: "#cd5480",
            core: "#cb3f18",
            plateEdge: "#b3b3a9",
            metal: "#d3d3c7",
            body: "#303836",
          }
        : {
            bg: "#131718",
            top: "#1a2020",
            ink: "#f2f2e8",
            grid: "#2a3232",
            major: "#424c4c",
            label: "#a2aeaa",
            route: "#384242",
            edge: "#515d5a",
            dash: "#89938c",
            mint: "#93e2c5",
            needle: "#f4eeda",
            lance: "#aca1ff",
            bloom: "#ff8951",
            drift: "#59d8c1",
            red: "#ff8058",
            runner: "#fa854e",
            swift: "#ffca65",
            plate: "#dfdeca",
            wisp: "#eb97b4",
            core: "#ff5938",
            plateEdge: "#0c1010",
            metal: "#68726f",
            body: "#283130",
          },
    );
    document.querySelector("meta[name=theme-color]")?.setAttribute("content", color.bg);
  }
  function box(
    g: G,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    fill: Paint | null,
    border?: Paint,
    width = 0.02,
  ) {
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    if (fill) {
      g.fillStyle = fill;
      g.fill();
    }
    if (border) {
      g.lineWidth = width;
      g.strokeStyle = border;
      g.stroke();
    }
  }
  function corners(g: G, x: number, y: number, w: number, c: string) {
    for (let i = 0; i < 4; i++) {
      at(g, x + w / 2, y + w / 2, (i * tau) / 4);
      const q = w / 2;
      line(g, [-q + 0.24, -q, -q, -q, -q, -q + 0.24], c, 0.057);
      g.restore();
    }
  }
  function metal(g: G, x: number, y: number, d: number, a: string, b: string) {
    const v = g.createLinearGradient(x - d * 0.16, y - d, x + d * 0.3, y + d);
    v.addColorStop(0, a);
    v.addColorStop(1, b);
    return v;
  }
  function level(g: G, h: number) {
    if (tabletop) g.translate((-Math.sin(tilt) * h) / squash, (-Math.cos(tilt) * h) / squash);
    else g.translate(0, -h * 0.28);
  }
  function cylinder(g: G, r: number, h: number, base: Paint, top: Paint, bevel: string) {
    const n = tabletop ? Math.ceil(h * 27) : 2;
    for (let i = 0; i < n; i++) {
      ring(g, 0, 0, r, base);
      level(g, h / n);
    }
    ring(g, 0, 0, r, top);
    ring(g, 0, 0, r - 0.017, bevel, 0.029);
    ring(g, 0, 0, r - 0.021, "#ffffff88", 0.018, 3.49, 5.48);
  }
  function piece(
    g: G,
    k: TowerKind,
    x: number,
    y: number,
    a = 0,
    scale = 1,
    recoil = 0,
    ranks = 0,
  ) {
    at(g, x, y, 0, scale);
    const metallic = light ? "#e2e2d9" : "#56625d",
      black = "#1c2625",
      rim = light ? "#777f79" : "#0c100f",
      cream = "#faf8ed",
      ink = light ? black : cream;
    const lift = tabletop ? 0.105 : 0.034;
    if (!g.canvas.classList?.contains("symbol")) {
      g.save();
      g.translate(0.05, tabletop ? 0.22 : 0.062);
      for (let i = 0; i < 7; i++)
        ring(g, 0.015 * i, 0.015 * i, 0.486 + i * 0.017, light ? "#251b0d0b" : "#00000012");
      g.restore();
    }
    cylinder(
      g,
      0.496,
      lift,
      rim,
      metal(g, 0, 0, 0.48, light ? "#fbfaf5" : "#7d8a84", metallic),
      light ? "#ffffff" : "#7e8783",
    );
    ring(g, 0, 0, 0.457, "#ffffff90", 0.017, 3.35, 5.79);
    ring(g, 0, 0, 0.468, "#15181780", 0.019, 0.32, 2.55);
    ring(g, 0, 0, 0.42, black, 0.026);
    for (let i = 0; i < 24; i++) {
      g.rotate(tau / 24);
      line(g, [0.42, 0, 0.464, 0], i % 3 === 0 ? ink : rim, 0.012);
    }
    if (k === "needle") {
      cylinder(
        g,
        0.368,
        lift * 1.21,
        "#101514",
        metal(g, 0, 0, 0.4, "#44504c", "#15201e"),
        "#68716c",
      );
      for (let i = 0; i < 12; i++) {
        g.rotate(tau / 12);
        line(g, [i % 3 === 0 ? 0.23 : 0.278, 0, 0.312, 0], cream, 0.023);
      }
      g.rotate(a);
      g.translate(-0.085 * recoil, 0);
      line(g, [-0.135, 0, 0.525, 0], black, 0.145);
      line(g, [-0.15, 0, 0.51, 0], cream, 0.081);
      ring(g, 0, 0, 0.142, cream);
      ring(g, 0, 0, 0.088, black);
      ring(g, 0, 0, 0.039, "#ff7644");
    } else if (k === "lance") {
      cylinder(
        g,
        0.376,
        lift * 0.65,
        "#363455",
        metal(g, 0, 0, 0.42, "#6554c4", "#413a7e"),
        "#9c8bec",
      );
      g.rotate(a);
      g.translate(-recoil * 0.11, 0);
      for (const j of [1, -1]) {
        g.save();
        g.scale(1, j);
        line(
          g,
          [-0.348, 0.033, -0.085, 0.265, 0.551, 0.033, -0.035, 0.09],
          black,
          0.033,
          true,
          j === 1 ? "#c0adff" : "#f0eaff",
        );
        g.restore();
      }
      ring(g, -0.128, 0, 0.065, cream);
      ring(g, -0.128, 0, 0.035, "#4e3899");
    } else if (k === "bloom") {
      cylinder(g, 0.388, lift * 0.72, "#6a291a", "#712e1e", "#b7562b");
      g.rotate(a * 0.32);
      g.lineCap = "butt";
      for (let i = 0; i < 7; i++) {
        g.rotate(tau / 7);
        const h = 0.266 + recoil * 0.054;
        ring(g, 0, 0, h, "#fa6327", 0.185, -0.347, 0.347);
        ring(g, 0, 0, h + 0.074, "#ffa668", 0.022, -0.245, 0.245);
      }
      ring(g, 0, 0, 0.127, cream);
      ring(g, 0, 0, 0.084, "#ed501d");
      ring(g, 0, 0, 0.043, black);
    } else {
      cylinder(g, 0.386, lift * 0.75, "#0d3835", "#0c675f", "#2a9990");
      g.rotate(a);
      for (let i = 0; i < 3; i++) {
        g.rotate(tau / 3);
        ring(g, 0, 0, 0.306, "#80f1d3", 0.068, 0.12, 1.9);
        ring(g, 0, 0, 0.182, "#ccfff2", 0.062, -0.58, 1.03);
      }
      ring(g, 0, 0, 0.073, "#80f1d3");
    }
    g.restore();
    if (ranks) {
      at(g, x, y, 0, scale);
      for (let i = 0; i < ranks; i++)
        ring(g, 0, 0, 0.453, "#e8b156", 0.055, 3.08 + i * 0.53, 3.49 + i * 0.53);
      box(g, -0.066 * ranks, 0.346, ranks * 0.132, 0.139, 0.06, black);
      for (let i = 0; i < ranks; i++)
        ring(g, (i - (ranks - 1) / 2) * 0.13, 0.416, 0.038, "#f7d474");
      g.restore();
    }
  }
  function glint(g: G, x: number, y: number, r: number, hue: string, opacity: number) {
    if (reduceMotion || lowDetail || opacity <= 0) return;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, hue + alpha(opacity));
    gr.addColorStop(0.45, hue + alpha(opacity * 0.4));
    gr.addColorStop(1, hue + "00");
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  function dart(g: G, k: TowerKind, x: number, y: number, a: number, clock: number, dist = 2) {
    const c = color[k],
      small = g.getTransform().a < 30 ? 1.2 : 1;
    at(g, x, y, a, small);
    const tip = Math.min(Math.max(dist, 0.04), k === "lance" ? 1.24 : 0.46);
    if (k === "needle") {
      line(g, [-tip, 0, 0, 0], light ? "#17222050" : "#fff2cc62", 0.028);
      line(g, [-0.18, 0.017, 0.047, 0.017], "#182020", 0.102);
      line(g, [-0.17, -0.013, 0.039, -0.013], light ? "#788381" : "#ffe4ad", 0.063);
      line(g, [-0.14, -0.032, 0.028, -0.032], "#ffffff", 0.023);
      ring(g, 0.046, 0, 0.039, "#ffd89a");
    } else if (k === "lance") {
      glint(g, 0, 0, 0.49, "#a186ff", 0.48);
      line(
        g,
        [-tip, 0, -0.14, -0.065, 0.08, 0, -0.14, 0.065],
        null,
        0,
        true,
        light ? "#7660d478" : "#ac8cff8a",
      );
      line(g, [-tip, 0, 0.062, 0], c, 0.051);
      line(g, [-tip * 0.52, 0, 0.04, 0], "#fff9ff", 0.026);
      line(g, [-0.22, 0, -0.06, -0.085, 0.12, 0, -0.06, 0.085], c, 0.034, true, "#fffaff");
    } else {
      glint(g, 0, 0, 0.42, "#ff7530", 0.39);
      ring(g, 0.022, 0.047, 0.158, "#2215083a");
      ring(g, 0, 0, 0.152, "#722911");
      ring(g, 0, 0, 0.126, metal(g, 0, 0, 0.14, "#fff3ad", "#ef4d12"));
      for (let q = 0; q < 3; q++) {
        const a = (q * tau) / 3 + (reduceMotion ? 0 : clock * 9);
        ring(g, 0, 0, 0.101, "#ac350b", 0.041, a, a + 1.58);
      }
      ring(g, -0.032, -0.039, 0.046, "#fff7c4");
    }
    g.restore();
  }
  function contact(g: G, x: number, y: number, k: string, u: number, a = 0, broken = false) {
    if (reduceMotion || u < 0 || u >= 1) return;
    const hue = color[k] || color.mint,
      r = k === "core" ? 1.54 : 1;
    g.save();
    g.translate(x, y);
    g.scale(r, r);
    g.rotate(a);
    const fade = (1 - u) ** 2;
    glint(g, 0, 0, 0.55 + u * 0.35, hue, fade * 0.57);
    if (u < 0.32) ring(g, 0, 0, 0.12 * (1 - u / 0.32), "#fff6cb");
    if (broken || k === "bloom")
      ring(g, 0, 0, 0.15 + Math.sqrt(u) * 0.58, hue + alpha(fade * 0.85), 0.027);
    const n = lowDetail ? 2 : k === "bloom" ? 7 : k === "core" ? 14 : broken ? 6 : 3;
    for (let j = 0; j < n; j++) {
      const an = broken || k === "bloom" ? (j * tau) / n : (j - 1) * 0.59;
      const d = (0.29 + ((j * 7) % 11) * 0.033) * (1 - (1 - u) ** 3) * (broken ? 1.44 : 1);
      at(
        g,
        d * Math.cos(an),
        d * Math.sin(an) + u * u * 0.19,
        an + u * (j % 2 ? 2 : -1),
        1 - 0.66 * u,
      );
      g.globalAlpha = 1 - u * u;
      const tint = j % 3 ? hue : light ? "#786043" : "#fff3b2";
      if (k === "runner") ring(g, 0, 0, 0.069, tint, 0.047, -1.12, 1.1);
      else if (k === "plate") box(g, -0.065, -0.045, 0.126, 0.09, 0.018, tint, "#ffffffaa", 0.014);
      else if (k === "wisp" || broken)
        line(g, [-0.086, -0.035, 0.095, 0, -0.048, 0.049], null, 0, true, tint);
      else line(g, [-0.084, 0, 0.044, 0], tint, 0.036);
      g.restore();
    }
    g.restore();
  }
  function unit(
    g: G,
    k: EnemyKind,
    x: number,
    y: number,
    a = 0,
    scale = 1,
    flash = 0,
    hp = 1,
    time = demoTime,
  ) {
    at(g, x, y, 0, scale);
    const c = color[k],
      edge = "#1a2122",
      face = light ? "#ffeacf" : "#273536",
      t = reduceMotion ? 0 : time,
      d = tabletop ? 0.132 : 0.061;
    const size = k === "core" ? 0.53 : k === "plate" ? 0.333 : 0.222;
    ring(g, 0.05, 0.071, size, "#09121039");
    ring(g, 0.042, 0.04, size * 0.96, "#090f1540");
    if (k === "runner") {
      cylinder(g, 0.209, d, "#893416", metal(g, 0, 0, 0.214, "#ffad72", "#df4115"), "#d4441d");
      ring(g, 0, 0, 0.126, "#ffe5bf", 0.024);
      ring(g, 0, 0, 0.069, "#7a341e");
      ring(g, -0.019, -0.019, 0.028, "#ffd896");
      const aa = t * 2.3 + x * 0.4;
      ring(g, 0, 0, 0.169, "#fff6c7", 0.032, aa, aa + 0.94);
    } else if (k === "plate") {
      g.rotate(a);
      box(g, -0.3, -0.279, 0.6, 0.586, 0.079, edge);
      g.rotate(-a);
      level(g, d);
      g.rotate(a);
      box(
        g,
        -0.28,
        -0.27,
        0.56,
        0.52,
        0.06,
        metal(g, 0, 0, 0.28, light ? "#829390" : "#ffffee", light ? "#263635" : "#8a938f"),
        edge,
        0.027,
      );
      box(g, -0.208, -0.201, 0.394, 0.39, 0.039, c, face, 0.018);
      for (let i = 0; i < 3; i++) {
        if (hp > i * 0.29)
          line(g, [-0.111, -0.115 + i * 0.11, 0.096, -0.115 + i * 0.11], face, 0.045);
        else
          line(
            g,
            [
              -0.15,
              -0.12 + i * 0.09,
              -0.05,
              -0.16 + i * 0.1,
              0.024,
              -0.09 + i * 0.11,
              0.21,
              -0.18 + i * 0.1,
            ],
            edge,
            0.024,
          );
      }
    } else if (k === "core") {
      glint(g, 0, 0, 0.98, "#fc5222", 0.21);
      cylinder(g, 0.478, d, edge, metal(g, 0, 0, 0.47, "#6e3b29", "#251e1e"), "#150e0e");
      g.rotate(t * 0.26);
      for (let j = 0; j < 6; j++) {
        g.rotate(tau / 6);
        const lost = j >= Math.ceil(hp * 6);
        const top = lost ? "#743d31" : metal(g, 0, 0, 0.4, "#ffbe67", "#ec3916");
        line(
          g,
          [0.216, -0.092, 0.405, -0.183, 0.482, 0, 0.405, 0.183, 0.216, 0.092],
          edge,
          0.033,
          true,
          top,
        );
        line(g, [0.258, -0.066, 0.378, -0.115, 0.418, 0], lost ? "#bb5436" : "#ffecb4", 0.023);
        if (lost) line(g, [0.244, 0, 0.318, 0.04, 0.348, -0.02, 0.457, 0.022], edge, 0.04);
      }
      ring(g, 0, 0, 0.224, "#161c1b");
      g.rotate(-t * 1.76);
      for (let j = 0; j < 3; j++)
        ring(g, 0, 0, 0.168, "#ffe7ae", 0.046, (j * tau) / 3, (j * tau) / 3 + 1.59);
      ring(g, 0, 0, 0.111, "#fe561c");
      ring(g, 0, 0, 0.057 + 0.017 * Math.sin(5 * t), "#fffada");
    } else {
      g.rotate(a);
      if (k === "swift") {
        if (!reduceMotion)
          for (const j of [-1, 1]) line(g, [-0.51, j * 0.105, -0.13, j * 0.12], c + "85", 0.024);
        line(g, [-0.233, -0.229, 0.31, 0, -0.233, 0.229, -0.106, 0], edge, 0.031, true, c);
        line(g, [-0.186, -0.167, 0.252, 0, -0.076, -0.008], null, 0, true, "#fff1af");
        line(g, [-0.12, 0.12, 0.18, 0.024, -0.066, 0.031], null, 0, true, "#c46516");
      } else {
        const d = 0.19 + 0.02 * Math.sin(t * 3 + x);
        line(g, [-0.232, 0, 0, -d, 0.23, 0, 0, d], edge, 0.029, true, c + "dc");
        line(g, [-0.188, 0, 0, -d + 0.04, 0.13, -0.007], null, 0, true, "#fff2f5ac");
        ring(g, 0, 0, 0.066, "#86294c");
        ring(g, -0.014, -0.018, 0.034, "#fff6e9");
      }
    }
    if (flash > 0 && !reduceMotion)
      ring(g, 0, 0, size, "#fffce7" + alpha(Math.min(0.61, flash * 7)));
    g.restore();
  }
  type Planted = [TowerKind, number, number, number, number];
  type Print = {
    team: Planted[];
    marks: number[];
    perfect: boolean;
    label: string;
  };
  type Impact = {
    x: number;
    y: number;
    t: number;
    k: string;
    ang: number;
    broken: boolean;
  };
  let lowDetail = false,
    slowBudget = 0,
    fraction = 1,
    shine: Impact[] = [],
    timeOfCut = 0,
    playhead = 0,
    cutPlaying = false,
    cutBase: HTMLCanvasElement | undefined;
  let soldPiece: { p: Tower; time: number } | undefined;
  const prior = new WeakMap<Enemy | Shot | Tower, number[]>();
  const tape: ReturnType<typeof frameState>[] = [];
  const mixNum = (a: number, b: number, t: number) => a + (b - a) * t;
  function mark(g: G, x: number, y: number, r: number, gold: boolean) {
    ring(g, x + 0.011, y + 0.035, r + 0.024, light ? "#181d1838" : "#0b1011");
    ring(g, x, y, r, gold ? (light ? "#956221" : "#f6dba8") : color.mint);
    ring(g, x - 0.01, y - 0.015, r * 0.42, gold ? "#ffefc1" : color.top);
  }
  function roster(): Planted[] {
    return towers.map((t) => [t.kind, t.x, t.y, t.aim, t.rateRank + t.dmgRank]);
  }
  const liveCues: [string, number, number, number][] = [];
  const rememberCue = (key: string, x = 8, dest = x, n = 1) => {
    if (liveCues.length < 32) liveCues.push([key, x, dest, n]);
  };
  function frameState() {
    return {
      time: simTime,
      cues: liveCues.splice(0),
      team: roster(),
      actors: enemies
        .filter((e) => e.alive)
        .map((e) => [e.kind, e.x, e.y, e.ang, e.hp / e.maxHp, e.slowMul, e.id] as const),
      moving: shots
        .filter((s) => s.alive)
        .map((s) => [s.kind, s.x, s.y, Math.atan2(s.vy, s.vx)] as const),
      hits: shine.slice(-12),
      gate: gateFlash,
    };
  }
  function remember() {
    for (const e of enemies) prior.set(e, [e.s]);
    for (const s of shots) prior.set(s, [s.x, s.y]);
    for (const t of towers) prior.set(t, [t.aim]);
  }
  function motion(s: number) {
    const p = samplePath(path, s);
    if (!reduceMotion) {
      const a = samplePath(path, s - 0.195),
        b = samplePath(path, s + 0.195);
      p.ang = Math.atan2(b.y - a.y, b.x - a.x);
    }
    return p;
  }
  function hitMark(x: number, y: number, k: string, ang: number, broken = false) {
    if (reduceMotion) return;
    shine.push({ x, y, t: simTime, k, ang, broken });
    if (shine.length > (lowDetail ? 9 : 24)) shine.shift();
  }
  function etched(g: G, marks: number[], gold: boolean, p: number) {
    const start = path.total * (1 - p);
    if (p > 0) {
      const foil = g.createLinearGradient(0, 0, 16, 8);
      for (const [i, col] of (gold
        ? ["#ab7229", "#f9dba2", "#bc8131", "#ffedbc", "#c49149"]
        : light
          ? ["#0a634e", "#3e9c7b", "#066754", "#77bea1", "#066754"]
          : ["#79cfae", "#bcf8de", "#56bc9b", "#deffe8", "#7ddbb7"]
      ).entries())
        foil.addColorStop(i / 4, col);
      // Keep the print's metallic inlay on the same bends as the dashed route.
      if (start > 0) {
        const turns = path.cum.filter((at) => at > 0 && at < start).length;
        const from = start - turns * 0.27 * (2 - Math.PI / 2);
        g.setLineDash([0, from, path.total, 1]);
      }
      route(g, "#191f2130", 0.15);
      route(g, foil, 0.083);
      g.setLineDash([]);
      if (p < 1) {
        const a = samplePath(path, start);
        glint(g, a.x, a.y, 1.7, gold ? "#ffcb69" : "#5edaba", 0.55);
        ring(g, a.x, a.y, 0.113, "#fffdd6");
      }
    }
    const bins = new Map<number, number>();
    for (const q of marks) {
      if (q < start) continue;
      const bin = Math.round(q * 5),
        idx = bins.get(bin) ?? 0;
      if (idx >= 5) continue;
      bins.set(bin, idx + 1);
      const s = samplePath(path, bin / 5),
        off = [0, 1, -1, 2, -2][idx] * 0.139;
      mark(
        g,
        s.x - Math.sin(s.ang) * off,
        s.y + Math.cos(s.ang) * off,
        marks.length > 45 ? 0.055 : 0.083,
        gold,
      );
    }
  }
  let artLayer: HTMLCanvasElement | undefined;
  function podium(c: HTMLCanvasElement, print: Print, progress: number) {
    if (!artLayer) {
      artLayer = document.createElement("canvas");
      artLayer.width = 1880;
      artLayer.height = 1400;
      const base = artLayer.getContext("2d")!;
      base.setTransform(90, 0, 0, 90, 220, 250);
      tabletop = true;
      terrain(base, 50, true);
      tabletop = false;
    }
    const g = c.getContext("2d")!,
      w = c.width,
      h = c.height;
    g.resetTransform();
    g.clearRect(0, 0, w, h);
    const angle = tilt * progress,
      s = mixNum(Math.min(w / 17.5, h / 12), Math.min(w / 20.88, h / 13.63), progress);
    g.translate(w / 2, h / 2 - s * 0.32);
    g.scale(s, s * mixNum(1, squash, progress));
    g.rotate(angle);
    g.translate(-8, -5);
    g.drawImage(artLayer, -220 / 90, -250 / 90, 1880 / 90, 1400 / 90);
    tabletop = true;
    g.lineJoin = g.lineCap = "round";
    g.save();
    maskGates(g);
    etched(g, print.marks, print.perfect, Math.min(1, progress * 1.12));
    g.restore();
    for (const [k, x, y, a, r] of print.team) piece(g, k, x, y, a, 1.01, 0, r);
    tabletop = false;
  }
  function exportPrint(print: Print) {
    const c = document.createElement("canvas");
    c.width = 1800;
    c.height = 1390;
    const board = document.createElement("canvas");
    board.width = 1800;
    board.height = 1170;
    podium(board, print, 1);
    const g = c.getContext("2d")!;
    g.fillStyle = color.bg;
    g.fillRect(0, 0, 1800, 1390);
    g.drawImage(board, 0, 102);
    g.fillStyle = color.ink;
    g.font = 'bold 60px "Mona Sans Variable",sans-serif';
    g.fillText("Hold", 85, 108);
    g.font = '42px "Commit Mono",monospace';
    g.textAlign = "right";
    g.fillText(current().name, 1715, 108);
    g.fillText(print.label, 1715, 1304);
    g.textAlign = "left";
    g.fillStyle = print.perfect ? (light ? "#996719" : "#f6dba8") : color.mint;
    g.fillText(print.perfect ? "Perfect" : print.marks.length + " stopped", 85, 1304);
    const link = document.createElement("a");
    link.href = c.toDataURL();
    link.download = "Hold-" + current().name + ".png";
    link.click();
  }
  function currentPrint(): Print {
    return {
      team: roster(),
      marks: [...stops],
      perfect: phase === "victory" && !leaks,
      label: mode === "practice" ? "Wave " + padWave(waveIndex + 1) : num(score) + " pts",
    };
  }
  function storedPrint(): Print | undefined {
    try {
      const p = JSON.parse(localStorage.getItem("hold-imprint-" + fieldId) || "null");
      if (
        p &&
        Array.isArray(p.team) &&
        Array.isArray(p.marks) &&
        p.team.length <= 160 &&
        p.marks.length < 600 &&
        p.team.every(
          (v: unknown) =>
            Array.isArray(v) &&
            TOWER_ORDER.includes(v[0]) &&
            v.slice(1).every(Number.isFinite) &&
            v[4] <= 6,
        ) &&
        p.marks.every(Number.isFinite)
      )
        return p;
    } catch {
      /* Storage is optional. */
    }
  }
  function renderCut() {
    const c = $("finalMap");
    if (!c || !tape.length) return;
    const i = Math.floor(playhead),
      frame = tape[i],
      next = tape[Math.min(i + 1, tape.length - 1)],
      v = playhead - i;
    if (!cutBase) {
      cutBase = document.createElement("canvas");
      cutBase.width = c.width;
      cutBase.height = c.height;
      const b = cutBase.getContext("2d")!;
      b.setTransform(50, 0, 0, 50, 38, 32);
      terrain(b, 50);
    }
    const g = c.getContext("2d")!;
    g.resetTransform();
    g.clearRect(0, 0, c.width, c.height);
    g.drawImage(cutBase, 0, 0);
    g.setTransform(50, 0, 0, 50, 38, 32);
    g.lineCap = g.lineJoin = "round";
    for (const [k, x, y, a, r] of frame.team) piece(g, k, x, y, a, 0.97, 0, r);
    for (const [k, x, y, a, h, slow, id] of frame.actors) {
      const n = next.actors.find((e) => e[6] === id);
      unit(g, k, n ? mixNum(x, n[1], v) : x, n ? mixNum(y, n[2], v) : y, a, 1, 0, h, frame.time);
      if (slow < 1) ring(g, x, y, ENEMIES[k].radius + 0.09, color.drift, 0.04);
    }
    for (const [k, x, y, a] of frame.moving) dart(g, k, x, y, a, frame.time);
    for (const e of frame.hits)
      contact(g, e.x, e.y, e.k, (frame.time - e.t) / 0.42, e.ang, e.broken);
    if (frame.gate > 0)
      ring(g, points.at(-2)!, points.at(-1)!, 0.65, color.red + alpha(frame.gate), 0.056);
    const slider = $("cutSeek") as HTMLInputElement;
    if (slider) slider.value = String(i);
  }
  function cutTick(dt: number) {
    const el = $("cutPlay");
    if (cutPlaying && el) {
      const old = Math.floor(playhead);
      playhead = Math.min(tape.length - 1, playhead + dt * 45);
      for (let i = old + 1; i <= playhead; i++) {
        const f = tape[i];
        for (const [key, x, dest, n] of f.cues) {
          if (key === "gate") audio.leak(x);
          else if (key === "finish") audio.kill(true, x);
          else if (key === "impact") audio.explode(x);
          else audio.shot(key, x, dest, n);
        }
      }
      renderCut();
      if (playhead >= tape.length - 1) {
        cutPlaying = false;
        audio.quiet();
        audio.bed(false);
        el.textContent = "Replay";
        timeOfCut = uiTime;
      }
    } else if ($("finalMap") && timeOfCut >= 0) {
      const elapsed = uiTime - timeOfCut,
        p = reduceMotion ? 1 : round((elapsed - 0.172) / 1.07, 0, 1);
      podium($("finalMap"), currentPrint(), p * p * (3 - 2 * p));
      if (p === 1) timeOfCut = -1;
      const last = tape.at(-1);
      if (!reduceMotion && last && elapsed < 0.42) {
        const g = $("finalMap").getContext("2d")!;
        for (const h of last.hits)
          contact(g, h.x, h.y, h.k, (last.time - h.t + elapsed) / 0.42, h.ang, h.broken);
        if (last.gate > 0)
          ring(
            g,
            points.at(-2)!,
            points.at(-1)!,
            0.62 + elapsed * 0.72,
            color.red + alpha((1 - elapsed / 0.42) * last.gate),
            0.055,
          );
      }
    }
  }
  function route(g: G, stroke: Paint, width: number, dy = 0) {
    g.beginPath();
    g.moveTo(points[0], points[1] + dy);
    for (let i = 2; i < points.length - 2; i += 2)
      g.arcTo(points[i], points[i + 1] + dy, points[i + 2], points[i + 3] + dy, 0.27);
    g.lineTo(points.at(-2)!, points.at(-1)! + dy);
    g.strokeStyle = stroke;
    g.lineWidth = width;
    g.stroke();
  }
  // Holes keep dynamic overlays away from both the face and its keyline.
  function maskGates(g: G) {
    g.beginPath();
    g.rect(-1, -1, 18, 12);
    for (const p of [path.pts[0], path.pts.at(-1)!]) {
      g.moveTo(p.x + GATE_RADIUS, p.y);
      g.arc(p.x, p.y, GATE_RADIUS, 0, tau);
    }
    g.clip("evenodd");
  }
  function gate(g: G, entry: boolean, raised: boolean) {
    const center = entry ? path.pts[0] : path.pts.at(-1)!;
    const face = body.style.getPropertyValue(entry ? "--entry" : "--exit");
    at(g, center.x, center.y, 0);
    // Give the menu pieces depth along the same projection as the instruments.
    // The top stays exactly on the lane axis, even for the reversed Spiral exit.
    const depth = raised ? 0.104 : 0.056;
    g.save();
    level(g, -depth);
    const steps = raised ? 4 : 1;
    for (let i = 0; i < steps; i++) {
      ring(g, 0, 0, GATE_RADIUS + 0.004, light ? "#26332e" : "#0c1514");
      level(g, depth / steps);
    }
    g.restore();
    ring(g, 0, 0, GATE_RADIUS, face);
    const edge = pref.contrast ? 0.044 : 0.024;
    ring(g, 0, 0, GATE_RADIUS - edge / 2, pref.contrast ? "#fffef3" : "#ffffff96", edge);
    if (entry) {
      g.rotate(samplePath(path, 0).ang);
      line(g, [-0.072, -0.17, 0.101, 0, -0.072, 0.17], "#f7ffec", 0.083);
    } else for (const h of [-0.086, 0.086]) line(g, [h, -0.157, h, 0.157], "#fff7e9", 0.07);
    g.restore();
  }
  function terrain(g: G, s: number, menu = false, mini = false) {
    const c = color,
      b = menu ? 0.72 : mini ? 0.26 : 0.55;
    g.lineJoin = g.lineCap = "round";
    if (!mini) {
      if (menu) {
        g.save();
        const w = 17.44,
          h = 11.44;
        for (let i = 0; i < 26; i++) {
          g.save();
          level(g, -0.49 - 0.027 * i);
          g.translate(0.16 + i * 0.006, 0);
          box(
            g,
            -b - i * 0.014,
            -b - i * 0.016,
            w + 0.028 * i,
            h + 0.028 * i,
            0.62 + i * 0.018,
            light ? "#39312604" : "#0000000a",
          );
          g.restore();
        }
        for (let i = 22; i >= 0; i--) {
          g.save();
          level(g, -i * 0.023);
          box(
            g,
            -b,
            -b,
            w,
            h,
            0.49,
            i > 19
              ? light
                ? "#898d84"
                : "#050907"
              : i === 16
                ? light
                  ? "#747871"
                  : "#070b0a"
                : i < 3
                  ? light
                    ? "#e3e1d6"
                    : "#3c4543"
                  : light
                    ? "#b7b8ad"
                    : "#171c1d",
          );
          g.restore();
        }
        g.restore();
      }
      box(
        g,
        -b,
        -b,
        16 + 2 * b,
        10 + 2 * b,
        menu ? 0.49 : 0.25,
        metal(g, 0, 0, 11, light ? "#fffef7" : "#252c2b", light ? "#e8e7dc" : "#171e1d"),
        menu ? (light ? "#ffffff" : "#596362") : c.major,
        0.022,
      );
      g.save();
      g.beginPath();
      g.roundRect(-b, -b, 16 + 2 * b, 10 + 2 * b, 0.5);
      g.clip();
      let seed = 91;
      function rand() {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
      }
      for (let i = 0; i < (lowDetail ? 9000 : 17500); i++) {
        g.fillStyle = i % 2 ? "#2a271510" : "#ffffff0d";
        g.fillRect(
          -0.72 + rand() * 17.44,
          -0.7 + rand() * 11.4,
          (light ? 0.013 : 0.025) + rand() * (light ? 0.025 : 0.092),
          light ? 0.015 : 0.009,
        );
      }
      g.restore();
      for (let i = 0; i <= 16; i++) line(g, [i, 0, i, 10], c.grid, 0.8 / s);
      for (let j = 0; j <= 10; j++) line(g, [0, j, 16, j], c.grid, 0.8 / s);
      for (let i = 0; i <= 16; i++)
        for (let j = 0; j <= 10; j++) {
          const main = i % 4 === 0 && j % 5 === 0;
          if (main) {
            line(g, [i - 0.095, j, i + 0.095, j], c.label, 1.14 / s);
            line(g, [i, j - 0.095, i, j + 0.095], c.label, 1.14 / s);
          } else ring(g, i, j, 0.025, c.major);
        }
      if (s > 27 || menu) {
        // Fractional pixel font sizes collapse the advance of the second digit.
        // Keep the board projection but lay out the labels in whole font pixels.
        g.save();
        g.scale(1 / 100, 1 / 100);
        g.fillStyle = c.label;
        g.font = "520 " + Math.min(22, 1150 / s) + 'px "Commit Mono",monospace';
        g.textAlign = "center";
        g.textBaseline = "middle";
        for (let i = 0; i < 16; i++) g.fillText(String.fromCharCode(65 + i), i * 100 + 50, -26);
        for (let j = 0; j < 10; j++) g.fillText(padWave(j + 1), -28, j * 100 + 50);
        g.restore();
        for (let i = 0; i < 16; i++) line(g, [i + 0.5, 10.1, i + 0.5, 10.19], c.major, 0.02);
      }
      if (menu) {
        for (const x of [-0.34, 16.34])
          for (const y of [-0.34, 10.34]) {
            ring(g, x, y, 0.129, c.major);
            ring(g, x, y, 0.099, c.top);
            line(g, [x - 0.054, y + 0.035, x + 0.054, y - 0.035], c.label, 0.029);
          }
      }
    }
    route(g, light ? "#ffffff" : "#414c48", 0.971, 0.038);
    route(g, light ? "#a0a49b" : "#0b1111", 0.938);
    route(g, light ? "#b6bab0" : "#232c2c", 0.89, 0.028);
    route(g, c.route, LANE_WIDTH);
    route(g, light ? "#4c564514" : "#00000026", 0.803, 0.016);
    route(g, light ? "#edf0df43" : "#60776d46", 0.74, 0.077);
    g.save();
    maskGates(g);
    g.setLineDash([0.11, 0.145]);
    route(g, c.dash, 0.028);
    g.setLineDash([]);
    for (let p = 2.5; p < path.total - 0.8; p += 4) {
      const z = samplePath(path, p);
      at(g, z.x, z.y, z.ang);
      line(g, [-0.2, 0, 0.2, 0], c.route, 0.19);
      line(g, [-0.08, -0.124, 0.042, 0, -0.08, 0.124], c.label, 0.048);
      g.restore();
    }
    g.restore();
    gate(g, true, menu);
    gate(g, false, menu);
  }
  function setProjection(g: G) {
    g.setTransform(px, 0, 0, px, 0, 0);
    g.translate(view.w / 2, view.h / 2 - view.cell * 0.35);
    g.scale(view.cell, view.cell * squash);
    g.rotate(tilt);
    g.translate(-8, -5);
  }
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    const menu = phase === "menu",
      dpr = Math.min(2.6, Math.max(menu ? 1.75 : 1.35, window.devicePixelRatio || 1));
    canvas.width = layer.width = Math.round(w * dpr);
    canvas.height = layer.height = Math.round(h * dpr);
    const s = menu ? Math.min(w / 21.39, h / 14.14) : Math.min(w / 17.19, h / 11.22);
    Object.assign(view, {
      cell: s,
      ox: (w - s * 16) / 2,
      oy: (h - s * 10) / 2,
      w,
      h,
    });
    px = dpr;
    const g = layer.getContext("2d")!;
    tabletop = menu;
    if (menu) setProjection(g);
    else g.setTransform(s * dpr, 0, 0, s * dpr, view.ox * dpr, view.oy * dpr);
    terrain(g, s, menu);
    tabletop = false;
    render();
  }
  function drawTable() {
    const g = ctx,
      t = demoTime;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.drawImage(layer, 0, 0);
    setProjection(g);
    tabletop = true;
    if (demoRun && !reduceMotion) {
      g.save();
      const portion = (t - traceStart) / 1.55;
      if (portion < 1) {
        maskGates(g);
        g.setLineDash([path.total * portion + 0.001, path.total + 1]);
        route(g, color.mint + "c0", 0.078);
      }
      g.restore();
    }
    const actors = (
      [
        ["runner", 0.85],
        ["runner", 1.67],
        ["runner", 2.5],
        ["swift", 6.8],
        ["swift", 7.62],
        ["plate", 11.47],
        ["runner", 16.6],
        ["runner", 17.57],
        ["runner", 18.54],
        ["wisp", 22.3],
        ["wisp", 22.98],
        ["plate", 29.07],
        ["runner", 33.4],
        ["runner", 34.42],
      ] as [EnemyKind, number][]
    ).map(([k, d]) => ({
      k,
      ...samplePath(
        path,
        0.65 + (((d / 37.6) * (path.total - 1.4) + t * 0.68) % (path.total - 1.4)),
      ),
    }));
    for (const [k, x, y] of exhibit) {
      const e = actors.reduce((a, b) =>
        Math.hypot(a.x - x, a.y - y) < Math.hypot(b.x - x, b.y - y) ? a : b,
      );
      const a = Math.atan2(e.y - y, e.x - x),
        f = (t * TOWERS[k as TowerKind].rate + x * 0.56) % 1,
        c = color[k],
        near = Math.hypot(e.x - x, e.y - y) < TOWERS[k as TowerKind].range;
      if (highlighted === k) range(g, x, y, k);
      else if (!highlighted && (k === "bloom" || k === "needle")) range(g, x, y, k, true);
      if (k === "drift") {
        for (const f0 of [f, (f + 0.5) % 1])
          ring(g, x, y, 0.59 + f0 * 1.25, c + alpha((1 - f0) * 0.64), 0.052);
      } else if (near) {
        const q = Math.min(1, f * 1.84);
        if (f < 0.62) {
          dart(g, k, x + (e.x - x) * q, y + (e.y - y) * q, a, t, Math.hypot(e.x - x, e.y - y) * q);
        }
        if (k === "bloom") ring(g, e.x, e.y, 0.12 + f * 0.88, c + alpha(1 - f), 0.052);
      }
      piece(
        g,
        k as TowerKind,
        x,
        y,
        k === "drift" ? t * 0.42 : a,
        highlighted === k ? 1.54 : 1.33,
        near ? 1 - f : 0,
      );
    }
    for (const e of actors) unit(g, e.k, e.x, e.y, e.ang, 1.14);
    tabletop = false;
  }
  let rackKey = "",
    forecastKey = "",
    lastHint = "",
    hintUntil = 0,
    transition: Animation | null = null;
  const pick = () => towers.find((t) => t.id === selectedId),
    spot = () => hover || keyCell,
    can = () => playing() && !paused && !modal;
  const position = (cell: Cell) => String.fromCharCode(65 + cell.c) + padWave(cell.r + 1);
  function recordHit(k: TowerKind, e: Enemy, d: number) {
    if (!stats[k])
      stats[k] = {
        damage: 0,
        kills: 0,
      };
    stats[k].damage += Math.min(e.hp, d);
    if (e.hp <= d) stats[k].kills++;
  }
  function updateSoundUI() {
    for (const button of all<HTMLButtonElement>('#sound, [data-act="move-mute"]')) {
      const label = pref.sound ? "Mute" : "Enable sound";
      if (button.title !== label) button.innerHTML = icon(pref.sound ? "volume" : "mute");
      button.title = label;
      button.setAttribute("aria-label", label);
      button.classList.toggle("needsAudio", Boolean(pref.sound && audioError));
    }
    const silent = pref.mix[1] === 0 && pref.mix[2] === 0;
    const restore = silent
      ? '<div class="audioNotice"><span>Music and Room are off</span>' +
        btn("restoreAudio", "Restore background audio") +
        "</div>"
      : "";
    const error =
      pref.sound && audioError
        ? '<div class="audioNotice"><span>' +
          audioError +
          "</span>" +
          btn("retryAudio", "Retry sound") +
          "</div>"
        : "";
    const note = !pref.sound ? '<div class="audioNotice">Master sound is off</div>' : "";
    for (const el of all<HTMLElement>("[data-audio-note]")) {
      const hint =
        el.id === "mixStatus"
          ? error + restore + note
          : el.id === "menuStatus"
            ? error + (pref.sound ? restore : "")
            : error;
      if (el.innerHTML !== hint) el.innerHTML = hint;
    }
    const saved = $("prefsNote");
    if (saved)
      saved.textContent = localSettings
        ? "Preferences and records are saved on this device when browser storage is available."
        : "Browser storage is unavailable. Changes will last for this session.";
    const toggle = body.querySelector<HTMLElement>('[data-act="set-sound"]');
    toggle?.setAttribute("aria-checked", String(pref.sound));
  }

  function audioSync() {
    const visible = !document.hidden && !awaitingGesture;
    const menu = phase === "menu" && !preview;
    audio.setMuted(!pref.sound || !visible);
    audio.palette(pref.profile);
    audio.volumes(pref.mix);
    audio.focus(fieldId);
    if (studio || menu) {
      audio.stage(studio ? "preview" : "menu");
      audio.density(0, 1);
    }
    audio.bed(
      visible &&
        pref.sound &&
        (studio || menu || cutPlaying || !!preview?.audible() || (playing() && !paused)),
    );
  }
  function activateSound(retry = false) {
    if (document.hidden) return;
    if (awaitingGesture) {
      awaitingGesture = false;
      audioSync();
    }
    audio.unlock(retry);
  }
  function stopSample() {
    clearTimeout(studioTimer);
    if (!studio) return;
    studio = false;
    audio.quiet();
    audio.solo(-1);
  }
  function sampleMix(channel = -1) {
    if (!pref.sound || document.hidden) return;
    clearTimeout(studioTimer);
    if (!studio || channel !== 0) audio.quiet();
    studio = true;
    audio.solo(channel);
    audioSync();
    activateSound();
    if (channel === 0) audio.place();
    studioTimer = window.setTimeout(
      () => {
        stopSample();
        audioSync();
      },
      channel === 0 ? 950 : 3500,
    );
  }
  function toggleSound() {
    stopSample();
    pref.sound = !pref.sound;
    persist();
    audioSync();
    if (pref.sound) {
      activateSound(true);
      if (modal === "settings") sampleMix();
    }
    updateSoundUI();
  }
  function tell(v: string) {
    lastHint = v;
    hintUntil = uiTime + 2;
    $("announce").textContent = v;
  }
  function announceCell() {
    const cell = spot();
    if (!cell) return "";
    const pos = position(cell),
      why = placeBlock(cell),
      t = towerAt(cell);
    if (placing)
      return (
        pos +
        " · " +
        (why ||
          fmt(coverage(cell.c + 0.5, cell.r + 0.5, TOWERS[placing].range)) +
            " cells in range · " +
            (gold - TOWERS[placing].cost) +
            " gold left")
      );
    return pos + " · " + (t ? TOWERS[t.kind].name : why || "Open cell");
  }
  function hintText() {
    if (hintUntil > uiTime) return lastHint;
    if (placing)
      return spot()
        ? announceCell()
        : touch
          ? "Tap a cell or drag to aim, then confirm."
          : "Choose a cell beside the route. Esc cancels.";
    if (keyCell && (!pick() || keyCell.c !== pick()!.c || keyCell.r !== pick()!.r))
      return announceCell();
    if (pick())
      return (
        "Range " +
        TOWERS[pick()!.kind].range +
        " · " +
        fmt(coverage(pick()!.x, pick()!.y, TOWERS[pick()!.kind].range)) +
        " cells covered"
      );
    if (guided && mode === "practice" && pref.taught) return "";
    if (!towers.length && !pref.taught) return "Select an instrument, then choose an open cell.";
    return "";
  }
  function demoUpdate() {
    $("demoSwitch").classList.toggle("stopped", !demoRun);
    $("demoSwitch").innerHTML = icon(demoRun ? "pause" : "play");
    $("demoSwitch").setAttribute("aria-label", demoRun ? "Pause preview" : "Play preview");
  }
  function update(force = false) {
    dirty = false;
    if (resultPending) {
      resultPending = false;
      show("result");
      return;
    }
    if (!playing()) {
      return;
    }
    syncDetails();
    txt("life", lives);
    txt("gold", gold);
    txt("wave", padWave(waveIndex + 1));
    txt("speed", speed + "×");
    txt("hint", hintText());
    const t = pick(),
      cell = spot(),
      key = [
        gold,
        placing,
        selectedId,
        t?.targeting,
        t?.dmgRank,
        t?.rateRank,
        touch,
        placing && cell ? placeBlock(cell) || "ready" : "",
        guided,
      ].join("/");
    let changed = false;
    const focused = (root.activeElement as HTMLElement | null)?.dataset?.act;
    if (force || key !== rackKey) {
      rackKey = key;
      changed = true;
      const rack = $("rack");
      rack.classList.toggle("inspect", !!t);
      if (t) {
        const k = t.kind,
          spec = TOWERS[k as TowerKind];
        const upgrade = (d: boolean) => {
          const rank = d ? t.dmgRank : t.rateRank,
            fn = d ? rankDamage : rankRate,
            cost = upgradeCost(spec.cost, rank),
            max = rank === MAX_RANK,
            block = max || gold < cost;
          const v =
            fmt(fn(k, rank)) + (max ? " MAX" : " → " + fmt(fn(k, rank + 1))) + (d ? "" : "/s");
          return (
            '<div class="up">' +
            btn(
              d ? "damage" : "rate",
              '<div class="copy"><b>' +
                (d ? "Damage" : "Fire rate") +
                '</b><small class="value">' +
                v +
                '</small></div><div><div class="ranks" aria-label="Rank ' +
                rank +
                ' of 3">' +
                [0, 1, 2].map((i) => '<i class="' + (rank > i ? "past" : "") + '"></i>').join("") +
                "</div>" +
                (max ? "" : coin(cost)) +
                "</div>",
              "row",
              (block ? "disabled " : "") +
                'title="' +
                (max
                  ? "Maximum rank"
                  : block
                    ? cost - gold + " more gold needed"
                    : gold - cost + " gold after upgrade") +
                '"',
            ) +
            "</div>"
          );
        };
        rack.innerHTML =
          '<div class="group">' +
          symbol(k, 40) +
          "<h2>" +
          spec.name +
          '</h2><span class="note">' +
          fmt(rankDamage(k, t.dmgRank) * rankRate(k, t.rateRank)) +
          " DPS</span>" +
          btn(
            "cancel",
            icon("back"),
            "icon",
            'aria-label="Back to instruments" title="Back to instruments"',
          ) +
          "</div>" +
          upgrade(true) +
          upgrade(false) +
          (k === "drift"
            ? '<p class="note">Every pulse slows all enemies in range by 40% for 0.62 seconds.</p>'
            : '<div class="target">' +
              Object.keys(modes)
                .map((m) =>
                  btn(
                    "target-" + m,
                    cap(m),
                    m === t.targeting ? "active" : "",
                    'title="' + modes[m] + '" aria-pressed="' + (m === t.targeting) + '"',
                  ),
                )
                .join("") +
              '</div><div class="note explain">' +
              modes[t.targeting] +
              "</div>") +
          btn("sell", "Sell " + coin("+" + Math.floor(t.invested * SELL_RATIO)), "sell");
      } else {
        rack.innerHTML =
          TOWER_ORDER.map((k, i) => {
            const spec = TOWERS[k as TowerKind],
              short = spec.cost - gold;
            return btn(
              "pick-" + k,
              symbol(k, 40) +
                '<div class="copy"><b>' +
                spec.name +
                "</b><kbd>" +
                (i + 1) +
                "</kbd><small>" +
                desc[k] +
                "</small></div>" +
                coin(spec.cost),
              "row " + (placing === k ? "active" : ""),
              'aria-pressed="' +
                (placing === k) +
                '" aria-label="' +
                spec.name +
                ", " +
                desc[k] +
                ", " +
                spec.cost +
                " gold" +
                (short > 0 ? ", need " + short + " more" : "") +
                '" ' +
                (short > 0 ? 'aria-disabled="true"' : ""),
            );
          }).join("") +
          (placing
            ? '<div class="placing">' +
              btn("cancel", "Cancel", "secondary") +
              (touch
                ? btn(
                    "place",
                    "Place " + TOWERS[placing].name,
                    "primary",
                    !cell || placeBlock(cell) ? "disabled" : "",
                  )
                : "") +
              "</div>"
            : "");
      }
    }
    const ready = phase === "prep",
      sec = Math.max(0, prepEndsAt - simTime),
      early = sec > 0.35,
      code = [waveIndex, ready, guided, early].join("/");
    if (force || code !== forecastKey) {
      changed = true;
      forecastKey = code;
      $("strip").innerHTML = WAVES.map(
        (_, i) =>
          '<i class="' + (i < waveIndex ? "past" : i === waveIndex ? "active" : "") + '"></i>',
      ).join("");
      $("mobileWave").innerHTML = current().name + "<div>" + $("strip").innerHTML + "</div>";
      const info = WAVES[waveIndex],
        fresh = info.find(
          (w) => !WAVES.slice(0, waveIndex).some((gr) => gr.some((z) => z.kind === w.kind)),
        );
      const details = info
        .map(
          ({ count, kind }) =>
            "<span>" +
            symbol(kind, 19) +
            count +
            " " +
            cap(kind) +
            (count === 1 ? "" : "s") +
            "</span>",
        )
        .join("");
      const tip =
        fresh && waveIndex
          ? {
              runner: "",
              swift: "New · Fast",
              plate: "New · Armoured",
              wisp: "New · Swarms",
              core: "Core · 6 lives",
            }[fresh.kind]
          : "";
      const enemyList =
        '<div class="incoming">' +
        details +
        (tip && ready ? "<small>" + tip + "</small>" : "") +
        "</div>";
      const timer = guided
        ? ""
        : '<div class="countdown">' + icon("clock") + '<span id="seconds"></span></div>';
      $("forecast").innerHTML = ready
        ? '<div class="pair">' +
          btn(
            "timing",
            enemyList,
            "timing",
            'aria-label="Wave timing" aria-expanded="' + showTimes + '"',
          ) +
          (showTimes ? timeline(waveIndex) : "") +
          timer +
          "</div>" +
          btn("send", "Send wave " + (early ? coin("+15") : icon("play")), "primary")
        : enemyList +
          '<div class="combat"><div class="pair"><span id="left"></span></div><div class="progress"><div id="bar"></div></div></div>';
    }
    if (ready && !guided) txt("seconds", Math.ceil(sec) + "s");
    if (!ready) {
      const remaining = creepCount() + queue.length - qIndex;
      txt("left", remaining + " left");
      $("bar").style.width = 100 - (remaining * 100) / queue.length + "%";
    }
    if (changed) {
      symbols();
      if (focused && !root.activeElement)
        body.querySelector<HTMLElement>('[data-act="' + focused + '"]:not(:disabled)')?.focus({
          preventScroll: true,
        });
    }
  }
  function clearPick() {
    touchLens(null);
    placing = null;
    selectedId = null;
    hover = keyCell = null;
    hintUntil = 0;
    touch = false;
    dirty = true;
  }
  function choose(k: TowerKind, keyboard = false) {
    if (gold < TOWERS[k as TowerKind].cost) {
      tell(
        TOWERS[k as TowerKind].name +
          " needs " +
          (TOWERS[k as TowerKind].cost - gold) +
          " more gold.",
      );
      return;
    }
    const old = placing,
      cursor = keyCell;
    clearPick();
    if (old !== k) {
      placing = k;
      touch = !keyboard && matchMedia("(pointer: coarse)").matches;
      if (keyboard) {
        keyCell = cursor || {
          c: 6,
          r: 2,
        };
        canvas.focus({
          preventScroll: true,
        });
      }
    }
  }
  function accept(cell: Cell | null) {
    if (!can() || !cell) return;
    if (placing) {
      const reason = placeBlock(cell);
      if (reason) {
        tell(reason);
        return;
      }
      const keep = !!keyCell,
        name = TOWERS[placing].name;
      if (tryPlace(cell)) {
        flashId = towers[towers.length - 1].id;
        flashAt = uiTime;
        clearPick();
        if (keep) keyCell = cell;
        teach();
        checkpointNow();
        tell(name + " placed at " + position(cell) + " · " + gold + " gold left.");
      }
    } else {
      const current = keyCell,
        t = towerAt(cell);
      clearPick();
      keyCell = current;
      selectedId = t?.id || null;
    }
    update();
  }
  function teach() {
    if (guided && mode !== "practice") {
      guided = false;
      pref.taught = true;
      persist();
      prepEndsAt = simTime + PREP_FIRST;
    }
  }
  function improve(d: boolean) {
    const t = pick();
    if (!t) return;
    const key = d ? "dmgRank" : "rateRank",
      cost = upgradeCost(TOWERS[t.kind].cost, t[key]);
    if (t[key] === MAX_RANK || gold < cost) return;
    gold -= cost;
    spent += cost;
    t.invested += cost;
    t[key]++;
    checkpointNow();
    flashAt = uiTime;
    flashId = t.id;
    audio.lift();
    tell((d ? "Damage" : "Fire rate") + " upgraded · " + gold + " gold left.");
  }
  function begin(menu = false, resume = false) {
    const fly = phase === "menu" && !menu && !reduceMotion;
    const old = canvas.getBoundingClientRect(),
      cell = view.cell;
    let preview: HTMLCanvasElement | undefined;
    if (fly) {
      preview = document.createElement("canvas");
      preview.width = canvas.width;
      preview.height = canvas.height;
      preview.getContext("2d")!.drawImage(canvas, 0, 0);
    }
    resetDetails();
    acc = 0;
    transition?.cancel();
    dismiss();
    resetBoard();
    clearPick();
    phase = menu ? "menu" : "prep";
    body.classList.toggle("menu", menu);
    canvas.tabIndex = menu ? -1 : 0;
    spent = bonus = refund = 0;
    stats = {};
    losses = [];
    guided = !pref.taught;
    prepEndsAt = PREP_FIRST;
    flashId = 0;
    if (menu) {
      if (mode === "practice" && trial) {
        trial = undefined;
        lastTrial = null;
      }
      prepMenu();
    } else prepareRun(resume);
    activateSound();
    audioSync();
    if (menu) canvas.style.cursor = "";
    if (!menu) audio.start();
    else audio.quiet();
    update(true);
    resize();
    if (fly && preview) {
      const r = cell / view.cell;
      flyFrom(
        old,
        {
          a: r * Math.cos(tilt),
          b: r * squash * Math.sin(tilt),
          c: -r * Math.sin(tilt),
          d: r * squash * Math.cos(tilt),
          cell,
        },
        preview,
      );
    }
  }
  function cellAt(e: PointerEvent, drag = false) {
    const r = canvas.getBoundingClientRect();
    const c = Math.floor((((e.clientX - r.left) * view.w) / r.width - view.ox) / view.cell);
    let y = Math.floor((((e.clientY - r.top) * view.h) / r.height - view.oy) / view.cell);
    if (drag) y = round(y - 2, 0, 9);
    return c >= 0 && c < 16 && y >= 0 && y < 10
      ? {
          c,
          r: y,
        }
      : null;
  }
  let pointer: { id: number; x: number; y: number; drag: boolean } | null = null;
  function instrumentAt(e: PointerEvent) {
    const r = canvas.getBoundingClientRect(),
      x = (e.clientX - r.left - r.width / 2) / view.cell,
      y = ((e.clientY - r.top - r.height / 2) / view.cell + 0.35) / squash;
    const u = 8 + x * Math.cos(tilt) + y * Math.sin(tilt),
      v = 5 + y * Math.cos(tilt) - x * Math.sin(tilt);
    return exhibit.find(([, a, b]) => Math.hypot(a - u, b - v) < 0.85)?.[0] || "";
  }
  canvas.onpointerdown = (e) => {
    if (phase === "menu" && !modal && e.button === 0) {
      pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, drag: false };
      canvas.setPointerCapture(e.pointerId);
      return;
    }
    if (!can() || e.button !== 0) return;
    transition?.cancel();
    activateSound();
    pointer = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      drag: false,
    };
    canvas.setPointerCapture(e.pointerId);
    keyCell = null;
    touch = e.pointerType !== "mouse";
    hover = cellAt(e);
    touchLens(hover);
    hintUntil = 0;
    update();
  };
  canvas.onpointermove = (e) => {
    if (phase === "menu" && !modal) {
      const k = instrumentAt(e);
      if (k !== highlighted) {
        highlighted = k;
        render();
      }
      return;
    }
    if (!can() || (e.pointerType !== "mouse" && !pointer)) return;
    if (pointer && Math.hypot(e.clientX - pointer.x, e.clientY - pointer.y) > 9)
      pointer.drag = true;
    keyCell = null;
    hover = cellAt(e, !!placing && touch && pointer?.drag);
    if (placing) {
      hintUntil = 0;
      touchLens(hover);
    }
    canvas.style.cursor = placing ? "crosshair" : hover && towerAt(hover) ? "pointer" : "default";
    dirty = true;
  };
  canvas.onpointerup = (e) => {
    if (phase === "menu" && !modal && pointer && pointer.id === e.pointerId) {
      activateSound();
      const dx = e.clientX - pointer.x,
        dy = e.clientY - pointer.y;
      pointer = null;
      highlighted = "";
      if (Math.abs(dx) > 40 && mode !== "daily")
        changeMode(mode, (pickedId + (dx > 0 ? 5 : 1)) % 6);
      else if (Math.hypot(dx, dy) < 12) {
        const k = instrumentAt(e);
        if (k) {
          section = "Instruments";
          demoItem = k;
          demoClock = 0;
          show("guide");
        } else action("demo");
      }
      return;
    }
    if (!pointer || pointer.id !== e.pointerId || !can()) return;
    hover = cellAt(e, !!placing && touch && pointer.drag);
    pointer = null;
    touchLens(null);
    if (touch && placing) {
      update();
      return;
    }
    accept(hover);
  };
  canvas.onpointerleave = () => {
    if (phase === "menu") {
      highlighted = "";
      render();
      return;
    }
    if (!touch && !pointer) {
      hover = null;
      dirty = true;
    }
  };
  canvas.onpointercancel = () => {
    touchLens(null);
    pointer = null;
    hover = null;
    dirty = true;
  };
  function pause() {
    if (!playing()) return;
    checkpointNow();
    touchLens(null);
    paused = true;
    transition?.cancel();
    pointer = null;
    audioSync();
    show("pause");
  }
  function dismiss() {
    stopSample();
    if (cutPlaying) {
      audio.quiet();
      audio.bed(false);
    }
    cutPlaying = false;
    if (modal === "share") clearShare();
    if ($("dialog").open) $("dialog").close();
    modal = "";
    fromPause = false;
  }
  function back() {
    stopSample();
    if (modal === "move") {
      preview?.stop();
      dismiss();
      prepMenu();
      audioSync();
      body.querySelector<HTMLButtonElement>("[data-act=puzzle]")?.focus({ preventScroll: true });
      return;
    }
    if (modal === "settings") audio.bed(false);
    if (modal === "share" && phase !== "menu") {
      show("result");
      return;
    }
    if (modal === "result") {
      begin(true);
      return;
    }
    if (
      ["restart", "end", "leave"].includes(modal) ||
      (fromPause && ["guide", "settings"].includes(modal))
    ) {
      show("pause");
      return;
    }
    dismiss();
    paused = false;
    audioSync();
    returnFocus?.focus?.({
      preventScroll: true,
    });
    dirty = true;
  }
  type DialogKind =
    | "pause"
    | "guide"
    | "settings"
    | "result"
    | "sell"
    | "end"
    | "leave"
    | "restart"
    | "fresh"
    | "share";
  function show(which: DialogKind, keep = false) {
    const d = $("dialog");
    if (which !== "result" && cutPlaying) {
      cutPlaying = false;
      audio.quiet();
      audio.bed(false);
    }
    if (which === "settings" && !keep) stopSample();
    if (modal === "share" && which !== "share") clearShare();
    if (!modal) {
      returnFocus = root.activeElement as HTMLElement | null;
      fromPause = false;
    }
    if (modal === "pause") fromPause = true;
    if (playing()) {
      checkpointNow();
      paused = true;
      if (!studio) audio.quiet();
      audioSync();
    }
    modal = which;
    d.className = which;
    const title = {
      share: "Daily result",
      pause: "Paused",
      guide: "Field guide",
      settings: "Settings",
      result:
        phase === "victory"
          ? mode === "practice"
            ? "Wave cleared"
            : leaks
              ? "Route held"
              : "Perfect clear"
          : phase === "defeat"
            ? "Gate breached"
            : "Run ended",
      sell: "Sell " + (pick() ? TOWERS[pick()!.kind].name : "") + "?",
      end: "End this run?",
      leave: "Return to menu?",
      fresh: "Replace this run?",
      restart: mode === "practice" ? "Reset setup?" : "Restart field?",
    }[which];
    let html = "";
    if (which === "pause")
      html =
        '<div class="stack">' +
        btn("back", "Resume " + icon("play"), "primary") +
        btn("restart", mode === "practice" ? "Reset setup" : "Restart field", "secondary") +
        btn("guide", "Field guide", "secondary") +
        btn("settings", "Settings", "secondary") +
        btn("end", "End run", "danger") +
        btn("leave", "Return to menu") +
        "</div>";
    else if (which === "settings")
      html =
        '<div class="segment">' +
        ["dark", "paper", "system"]
          .map((k) =>
            btn(
              "theme-" + k,
              k === "dark" ? "Graphite" : cap(k),
              pref.theme === k ? "active" : "",
              'aria-pressed="' + (pref.theme === k) + '"',
            ),
          )
          .join("") +
        "</div>" +
        audioOptions() +
        Object.entries({
          sound: "Master sound",

          motion: "Reduced motion",
          shake: "Screen shake",
          contrast: "High contrast",
          keys: "Keyboard shortcuts",
        })
          .map(([k, label]) =>
            btn(
              "set-" + k,
              label + '<span class="switch"></span>',
              "step",
              'role="switch" aria-checked="' +
                pref[k as keyof typeof pref] +
                '" ' +
                (k === "shake" && pref.motion ? "disabled" : ""),
            ),
          )
          .join("") +
        '<p class="note" id="prefsNote" style="margin-top:14px"></p>';
    else if (which === "guide") html = manual();
    else if (which === "share")
      html =
        '<img class="sharePreview" alt="Daily result for ' +
        current().name +
        '"><div class="shareOptions"><a download="Hold-' +
        daily.day +
        '.png">Save image</a>' +
        (navigator.canShare?.({ files: [shareFile!] }) ? btn("native", "Share", "primary") : "") +
        "</div>";
    else if (which === "result") html = runReport();
    else {
      const amount = which === "sell" ? Math.floor(pick()!.invested * SELL_RATIO) : 0;
      const msg = {
        sell:
          "Recover " +
          amount +
          " gold (60% of your investment). Your balance will be " +
          (gold + amount) +
          " gold.",
        end: "Finish now and review your score.",
        leave:
          mode === "practice"
            ? "Leave this practice wave?"
            : phase === "wave"
              ? "Continue from the start of this wave."
              : "Your positions are saved.",
        fresh:
          mode === "daily" && save.first === undefined
            ? "Your first attempt will count as zero."
            : "Your saved positions will be lost.",
        restart:
          mode === "practice"
            ? "Remove all instruments and restore your budget."
            : mode === "daily" && save.first === undefined
              ? "Your first attempt will count as zero."
              : "Start again at wave 01.",
      }[which];
      html =
        '<div class="stack"><p>' +
        msg +
        "</p>" +
        btn("back", "Cancel", "secondary") +
        btn(
          "yes-" + which,
          {
            sell: "Sell for " + amount + " gold",
            end: "End run",
            leave: "Return to menu",
            fresh: "New run",
            restart: mode === "practice" ? "Reset" : "Restart field",
          }[which],
          "danger",
        ) +
        "</div>";
    }
    const focus = (root.activeElement as HTMLElement | null)?.dataset.act,
      scroll = d.scrollTop;
    d.innerHTML =
      '<div class="modalTop"><h2 id="dialogTitle">' +
      title +
      "</h2>" +
      btn("back", icon("close"), "icon", 'aria-label="Close"') +
      "</div>" +
      html;
    if (which === "result" || which === "pause")
      d.insertAdjacentHTML("beforeend", '<div data-audio-note role="status"></div>');
    if (which === "share") {
      d.querySelector("img")!.src = shareURL;
      d.querySelector("a")!.href = shareURL;
    }
    if (which === "settings" || which === "pause" || which === "result") updateSoundUI();
    if (!d.open) d.showModal();
    if (keep) {
      d.querySelector<HTMLElement>('[data-act="' + focus + '"]')?.focus({
        preventScroll: true,
      });
      d.scrollTop = scroll;
    } else {
      d.scrollTop = 0;
      d.querySelector<HTMLElement>(".primary, .modalTop button")?.focus({
        preventScroll: true,
      });
    }
    symbols();
    guideDraw();
    if (which === "result") {
      cutPlaying = false;
      timeOfCut = uiTime;
      playhead = 0;
      podium($("finalMap"), currentPrint(), reduceMotion ? 1 : 0);
      if ($("cutSeek"))
        ($("cutSeek") as HTMLInputElement).oninput = (e) => {
          cutPlaying = false;
          timeOfCut = -1;
          playhead = Number((e.target as HTMLInputElement).value);
          $("cutPlay").textContent = "Play";
          audio.quiet();
          audio.bed(false);
          renderCut();
        };
    }
  }
  function manual() {
    const tabs = ["Route", "Instruments", "Enemies", "Upgrades", "Scoring", "Keys"];
    let html =
      '<div class="tabs">' +
      tabs
        .map((k) =>
          btn(
            "tab-" + k,
            k,
            k === section ? "active" : "",
            'aria-pressed="' + (k === section) + '"',
          ),
        )
        .join("") +
      '</div><section class="manual">';
    if (section === "Route")
      html +=
        "<p>Keep at least one life. Enemies that reach the orange gate cost lives.</p><p>Choose an instrument and point to an open cell. The highlighted route shows its reach. Click to place, or tap a cell and confirm. Drag to aim two rows above your finger.</p><p>Send a wave early for 15 gold. Practice waits until you send.</p><p>Daily resets at midnight UTC. Everyone starts with the same field, gold and lives.</p>";
    else if (["Instruments", "Enemies"].includes(section)) {
      const towersTab = section === "Instruments",
        k = demoItem,
        s = towersTab ? TOWERS[k as TowerKind] : ENEMIES[k as EnemyKind];
      html +=
        '<div class="tabs">' +
        (towersTab ? TOWER_ORDER : Object.keys(ENEMIES))
          .map((n) =>
            btn(
              "item-" + n,
              symbol(n, 23) + cap(n),
              n === k ? "active" : "",
              'aria-pressed="' + (n === k) + '"',
            ),
          )
          .join("") +
        '</div><canvas id="example" width="1200" height="320" aria-hidden="true"></canvas>';
      if ("cost" in s)
        html +=
          "<p>" +
          {
            needle: "Rapid fire at one target. Try the inside of a bend.",
            lance: "Long range. Ignores armour on Plates and the Core.",
            bloom:
              "Hits a 1.05-cell radius around the original target position. Best against clusters.",
            drift:
              "Each pulse slows every enemy in range by 40% for 0.62 seconds and deals damage.",
          }[k as TowerKind] +
          "</p><p>" +
          s.cost +
          " gold · " +
          s.range +
          " range · " +
          s.damage +
          " damage · " +
          s.rate +
          " attacks/s</p>";
      else
        html +=
          "<p>" +
          about[k] +
          "</p><p>Base values · " +
          s.hp +
          " health · " +
          s.speed +
          " cells/s · " +
          s.gold +
          " gold · " +
          s.leak +
          " life cost</p><p>Health, speed and rewards scale with each wave.</p>";
    } else if (section === "Upgrades")
      html +=
        "<p>Select an instrument on the board to inspect it. Damage and fire rate have three ranks each. Selling returns 60% of all gold invested, rounded down.</p><h3>Target priority</h3>" +
        Object.entries(modes)
          .map(([k, d]) => '<div class="stat"><b>' + cap(k) + "</b>" + d + "</div>")
          .join("") +
        "<p>Drift affects the entire area and needs no target.</p>";
    else if (section === "Scoring")
      html +=
        "<p>Practice does not count toward records. Finish all 12 waves without losing a life for a perfect clear.</p>" +
        [
          ["Wave cleared", "1,000"],
          ["Enemy stopped", "8"],
          ["Gold remaining", "1 per gold"],
          ["Life remaining", "30"],
        ]
          .map(([k, n]) => '<div class="stat">' + k + "<b>" + n + "</b></div>")
          .join("") +
        "<p>Best score and waves cleared are tracked locally.</p>";
    else if (!pref.keys)
      html +=
        "<p>Keyboard shortcuts are off. Turn them on in Settings.</p><p>Tab moves between controls. On the board, use the arrow keys to move and Enter to place or inspect.</p>";
    else
      html += [
        ["Select instrument", "1 – 4"],
        ["Move on grid", "Arrow keys"],
        ["Place or inspect", "Enter"],
        ["Play / send / pause", "Space"],
        ["Pause / resume", "P"],
        ["Change speed", "F"],
        ["Field guide", "?"],
        ["Cancel / go back", "Esc"],
        ["Sell with confirmation", "Delete"],
        ["Navigate controls", "Tab / Shift Tab"],
      ]
        .map(([k, n]) => '<div class="stat">' + k + "<b>" + n + "</b></div>")
        .join("");
    return html + "</section>";
  }
  let stops: number[] = [],
    lastPanel = "",
    lastWave = 0,
    alertShown = false,
    oldLives = START_LIVES,
    oldGold = START_GOLD;
  function recordWave() {
    historyRows[waveIndex] = {
      loss: 0,
      stops: 0,
    };
    if (!reduceMotion) {
      $("strip").animate(
        [
          {
            opacity: 0.4,
          },
          {
            opacity: 1,
          },
        ],
        {
          duration: 330,
        },
      );
      $("mobileWave").animate(
        [
          {
            opacity: 0.4,
          },
          {
            opacity: 1,
          },
        ],
        {
          duration: 330,
        },
      );
    }
  }
  function fracture(e: Enemy) {
    stops.push(e.s);
    if (historyRows[waveIndex]) historyRows[waveIndex].stops++;
  }
  function trace(t: Tower, x: number, y: number) {
    if (!reduceMotion)
      trails.push({
        k: t.kind,
        x: t.x,
        y: t.y,
        u: x,
        v: y,
        time: simTime,
      });
  }
  function drawTraces(g: G) {
    trails = trails.filter((p) => simTime - p.time < 0.28);
    for (const p of trails) {
      const k = p.k,
        f = round((simTime - p.time) / 0.28, 0, 1),
        c = color[k];
      if (k === "lance" && f < 0.38) glint(g, p.x, p.y, 0.79, c, 0.23 * (1 - f / 0.38));
      if (k === "needle" && f < 0.29) {
        const a = Math.atan2(p.v - p.y, p.u - p.x);
        ring(g, p.x, p.y, 0.53, c + alpha(1 - f / 0.29), 0.032, a - 0.21, a + 0.21);
      }
    }
  }
  function runningLights(g: G) {
    if (phase !== "prep") return;
    for (let i = 0; i < 5; i++) {
      const d = (simTime * 1.4 + i * 8) % path.total;
      if (d < 0.8 || d > path.total - 0.8) continue;
      const z = samplePath(path, d);
      at(g, z.x, z.y, z.ang);
      line(g, [-0.125, -0.093, 0, 0, -0.125, 0.093], color.mint + "76", 0.031);
      g.restore();
    }
  }
  function bossAura(g: G, e: Enemy) {
    const age = simTime - arrival;
    if (age < 1.6 && !reduceMotion) {
      g.save();
      g.beginPath();
      g.rect(-0.5, -0.5, 17, 11);
      g.clip();
      for (let i = 0; i < 3; i++) {
        const q = (age - i * 0.26) / 0.97;
        if (q > 0 && q < 1)
          ring(g, points[0], points[1], 0.51 + 2.12 * q, color.core + alpha((1 - q) * 0.88), 0.055);
      }
      g.restore();
    }
    at(g, e.x, e.y, reduceMotion ? 0 : age * 1.25);
    for (let i = 0; i < 3; i++) {
      ring(g, 0, 0, 0.568, color.red, 0.041, 0.3, 1.7);
      g.rotate(tau / 3);
    }
    g.restore();
  }
  function signal(el: HTMLElement) {
    if (!reduceMotion)
      el.animate(
        [
          {
            transform: "scale(1)",
          },
          {
            transform: "scale(1.12)",
            offset: 0.32,
          },
          {
            transform: "scale(1)",
          },
        ],
        {
          duration: 210,
        },
      );
  }
  function syncDetails() {
    if (!playing()) return;
    const next = phase === "wave" && enemies.some((e) => e.kind === "core" && e.alive);
    if (next !== alertShown) {
      alertShown = next;
      $("alert").classList.toggle("live", next);
      if (next) $("alert").innerHTML = '<span class="beacon"></span> Core · 6 lives';
      else $("alert").textContent = "";
    }
    const panel = selectedId ? "s" + selectedId : placing || "rack";
    if (panel !== lastPanel) {
      if (
        !reduceMotion &&
        lastPanel &&
        lastPanel[0] !== panel[0] &&
        (panel[0] === "s" || lastPanel[0] === "s")
      )
        $("rack").animate(
          [
            {
              opacity: 0.36,
              transform: "translateY(5px)",
            },
            {
              opacity: 1,
              transform: "none",
            },
          ],
          {
            duration: 185,
            easing: "ease-out",
          },
        );
      lastPanel = panel;
    }
    if (lives !== oldLives) {
      signal($("life"));
      oldLives = lives;
    }
    if (gold !== oldGold) {
      signal($("gold"));
      oldGold = gold;
    }
    if (phase === "wave" && lastWave !== waveIndex + 1) {
      lastWave = waveIndex + 1;
      if (!reduceMotion)
        $("forecast").animate(
          [
            {
              opacity: 0.44,
            },
            {
              opacity: 1,
            },
          ],
          {
            duration: 245,
          },
        );
    }
  }
  function flyFrom(
    old: DOMRect,
    matrix: { a: number; b: number; c: number; d: number; cell: number },
    preview: HTMLCanvasElement,
  ) {
    const r = canvas.getBoundingClientRect(),
      cx = r.x + r.width / 2,
      cy = r.y + r.height / 2;
    const a = matrix.a,
      b = matrix.b,
      c = matrix.c,
      d = matrix.d;
    const x = old.x + old.width / 2 - cx,
      y = old.y + old.height / 2 - matrix.cell * 0.35 - cy;
    const start = "matrix(" + [a, b, c, d, x, y].join(",") + ")",
      timing = {
        duration: 610,
        easing: "cubic-bezier(.22,.75,.18,1)",
      };
    transition = canvas.animate(
      [
        {
          transform: start,
          opacity: 0.05,
        },
        {
          opacity: 1,
          offset: 0.72,
        },
        {
          transform: "none",
          opacity: 1,
        },
      ],
      timing,
    );
    const inv = new DOMMatrix([a, b, c, d, 0, 0]).inverse(),
      tx = cx - (old.x + old.width / 2),
      ty = cy - (old.y + old.height / 2) + matrix.cell * 0.35;
    const final = "matrix(" + [inv.a, inv.b, inv.c, inv.d, tx, ty].join(",") + ")";
    preview.style.cssText =
      "position:fixed;z-index:9;pointer-events:none;left:" +
      old.left +
      "px;top:" +
      old.top +
      "px;width:" +
      old.width +
      "px;height:" +
      old.height +
      "px;transform-origin:50% calc(50% - " +
      matrix.cell * 0.35 +
      "px)";
    body.append(preview);
    transitionCopy = preview;
    const anim = preview.animate(
      [
        {
          opacity: 1,
          transform: "none",
        },
        {
          opacity: 0,
          transform: final,
        },
      ],
      timing,
    );
    const cleanup = () => {
      preview.remove();
      if (transitionCopy === preview) transitionCopy = null;
    };
    anim.onfinish = cleanup;
    transition.oncancel = cleanup;
    preview.setAttribute("aria-hidden", "true");
    body.querySelector<HTMLElement>("aside")?.animate(
      [
        {
          opacity: 0,
          transform: "translateY(10px)",
        },
        {
          opacity: 1,
          transform: "none",
        },
      ],
      {
        duration: 380,
        easing: "ease-out",
      },
    );
  }
  function resetDetails() {
    transitionCopy?.remove();
    transitionCopy = null;
    petals = [];
    shine = [];
    soldPiece = undefined;
    tape.length = 0;
    liveCues.length = 0;
    cutPlaying = false;
    cutBase = undefined;
    timeOfCut = -1;
    trails = [];
    stops = [];
    arrival = -100;
    historyRows = [];
    lastPanel = "";
    lastWave = 0;
    alertShown = false;
    $("alert").classList.remove("live");
    $("alert").textContent = "";
    highlighted = "";
    oldGold = 125;
    oldLives = 18;
  }
  function finishRun() {
    previous = save.bestScore;
    if (mode === "practice") return;
    const newBest = score > previous;
    if (mode === "fields" && (newBest || (phase === "victory" && !leaks && !save.perfect))) {
      try {
        const last = storedPrint(),
          p = currentPrint();
        if (!last?.perfect || p.perfect)
          localStorage.setItem("hold-imprint-" + fieldId, JSON.stringify(p));
      } catch {
        /* Storage is optional. */
      }
    }
    if (newBest) save.bestScore = score;
    save.bestWave = Math.max(save.bestWave, cleared);
    if (phase === "victory" && !leaks) save.perfect = true;
    delete save.checkpoint;
    if (mode === "daily") {
      if (save.attempts === 1 && save.first === undefined) save.first = score;
      if (newBest) save.image = makeCard();
    }
    saveProgress();
  }

  function makeCard() {
    const card = document.createElement("canvas");
    card.width = 1080;
    card.height = 900;
    const g = card.getContext("2d")!;
    g.fillStyle = color.bg;
    g.fillRect(0, 0, 1080, 900);
    g.fillStyle = color.ink;
    g.font = '740 66px "Mona Sans Variable",sans-serif';
    g.fillText("Hold.", 65, 96);
    g.font = '30px "Commit Mono",monospace';
    g.textAlign = "right";
    g.fillText("Daily  /  " + daily.day, 1015, 90);
    g.save();
    g.translate(80, 154);
    g.scale(57.5, 57.5);
    terrain(g, 57.5, false, true);
    dots(g);
    for (const t of towers) piece(g, t.kind, t.x, t.y, t.aim, 0.97, 0, t.dmgRank + t.rateRank);
    g.restore();
    g.textAlign = "left";
    g.fillStyle = color.ink;
    g.font = '650 44px "Inter Variable",sans-serif';
    g.fillText(current().name, 65, 832);
    g.font = '32px "Commit Mono",monospace';
    g.textAlign = "right";
    g.fillText(
      (cleared === 12 && !leaks ? "Perfect" : cleared + "/12 waves") +
        "  ·  " +
        num(score) +
        " pts",
      1015,
      832,
    );
    return card.toDataURL("image/png");
  }
  function clearShare() {
    if (shareURL) URL.revokeObjectURL(shareURL);
    shareFile = undefined;
    shareURL = "";
  }
  function share() {
    const image = phase === "menu" ? save.image : makeCard();
    if (!image) return;
    clearShare();
    const bytes = Uint8Array.from(atob(image.split(",")[1]), (c) => c.charCodeAt(0));
    shareFile = new File([bytes], "Hold-" + daily.day + ".png", {
      type: "image/png",
    });
    shareURL = URL.createObjectURL(shareFile);
    show("share");
  }
  function runReport() {
    const practice = mode === "practice",
      lost = (practice ? health : mode === "daily" ? daily.lives : START_LIVES) - lives;
    const row = (k: string, v: string | number) =>
      '<div class="stat">' + k + "<b>" + v + "</b></div>";
    const graph = WAVES.map((_, i) => {
      const n = historyRows[i]?.stops ?? 0,
        q = losses.filter((e) => e.wave === i + 1).reduce((m, e) => m + e.n, 0);
      return (
        '<span title="Wave ' +
        (i + 1) +
        " · " +
        n +
        " stopped · " +
        q +
        ' lives lost"><i style="height:' +
        Math.max(2, n * 1.28) +
        "px;background:" +
        (i < cleared || n ? "var(--mint)" : "var(--line)") +
        '"></i><i style="height:' +
        q * 2 +
        'px;background:var(--danger)"></i>' +
        padWave(i + 1) +
        "</span>"
      );
    }).join("");
    let outcome =
      score > previous
        ? "New best"
        : score === previous
          ? "Personal best"
          : "Best " + num(previous);
    if (mode === "daily" && save.first !== score)
      outcome += " <small>First " + num(save.first ?? 0) + "</small>";
    const heading = practice
      ? ""
      : '<div class="pair scoreHead"><div class="score">' +
        num(score) +
        ' pts</div><div class="record">' +
        outcome +
        "</div></div>";
    const summary = practice
      ? row("Wave", padWave(waveIndex + 1))
      : row("Waves cleared", cleared + " / 12");
    const breakdown = TOWER_ORDER.filter((k) => stats[k])
      .map((k) =>
        row(cap(k), num(Math.round(stats[k].damage)) + " damage · " + stats[k].kills + " stops"),
      )
      .join("");
    const comparison =
      practice && lastTrial
        ? '<p class="comparison">Previous · ' +
          lastTrial.kills +
          " stopped · " +
          lastTrial.lost +
          " lives lost · " +
          lastTrial.gold +
          " gold left</p>"
        : "";
    if (practice) lastTrial = { kills, lost, gold };
    return (
      heading +
      '<div class="resultField"><canvas id="finalMap" width="876" height="564" aria-label="Final positions and stops"></canvas><section>' +
      summary +
      row("Stopped", kills) +
      row("Escaped", leaks) +
      row("Lives lost", lost) +
      row("Gold left", gold) +
      "</section></div>" +
      '<div class="film">' +
      (tape.length > 1
        ? btn("cut", "Replay", "secondary", 'id="cutPlay"') +
          '<input type="range" min="0" max="' +
          (tape.length - 1) +
          '" value="0" id="cutSeek" aria-label="Last seconds">'
        : "") +
      btn("print", icon("share"), "icon", 'aria-label="Save board PNG" title="Save board PNG"') +
      "</div>" +
      (practice
        ? comparison
        : '<div class="pair"><span>Stops by wave</span><span class="note danger">Lives lost</span></div><div class="graphs">' +
          graph +
          "</div>") +
      "<details><summary>Instruments and gold</summary>" +
      breakdown +
      row("Gold earned", goldEarned + bonus) +
      row("Gold spent", spent) +
      row("Resale returns", refund) +
      "</details>" +
      '<div class="actions">' +
      btn("menu", "Menu", "secondary") +
      (mode === "daily" ? btn("share", icon("share") + "Share", "secondary") : "") +
      (!practice && phase === "defeat"
        ? btn("retrywave", "Practise wave " + padWave(waveIndex + 1), "secondary")
        : "") +
      btn("again", practice ? "Retry" : "Play again", "primary") +
      "</div>"
    );
  }
  function dots(g: G) {
    const used = new Set();
    for (const d of stops) {
      const q = Math.round(d * 6);
      let n = q,
        h = 0;
      for (let offset = 0; offset < 500; offset++) {
        n = q + (offset % 2 === 0 ? 1 : -1) * Math.ceil(offset / 2);
        if (n < 3 || n > (path.total - 0.5) * 6) continue;
        h = 0;
        while (used.has(n * 6 + h) && h < 5) h++;
        if (h < 5) break;
      }
      used.add(n * 6 + h);
      const z = samplePath(path, n / 6),
        shift = [0, -1, 1, -2, 2][h] * 0.139;
      ring(g, z.x - Math.sin(z.ang) * shift, z.y + Math.cos(z.ang) * shift, 0.062, color.mint);
    }
  }
  function touchLens(cell: Cell | null) {
    const el = $("lens");
    if (!cell || !placing || !touch) {
      el.style.display = "none";
      return;
    }
    el.style.display = "flex";
    el.style.left = round(view.ox + view.cell * (cell.c + 0.5), 40, view.w - 40) + "px";
    const y = view.oy + view.cell * (cell.r + 0.5);
    el.style.top = (y < 59 ? y + view.cell * 0.8 : y - view.cell * 0.7 - 43) + "px";
    el.textContent = position(cell) + (placeBlock(cell) ? " ×" : " ✓");
    el.classList.toggle("bad", !!placeBlock(cell));
  }
  let freeSetup = false;
  function isSolved(id: number) {
    try {
      return JSON.parse(localStorage.getItem("hold-one-v1-" + id) || "[]").includes(
        tracks[id].answer.cell,
      );
    } catch {
      return false;
    }
  }
  let tracksOpen = false,
    preview: {
      handle: (k: string) => void;
      pausePuzzle: () => void;
      audible: () => boolean;
      stop: () => void;
    } | null = null,
    studio = false,
    showTimes = false;
  const names = ["Walnut", "Crystal", "Tide"];
  function mixButtons() {
    return (
      '<div class="mixChoices" role="group" aria-label="Audio palette">' +
      names
        .map((name, i) => btn("mix-" + i, name, "", 'aria-pressed="' + (i === pref.profile) + '"'))
        .join("") +
      "</div>"
    );
  }
  function audioOptions() {
    return (
      mixButtons() +
      ["Effects", "Music", "Room"]
        .map(
          (k, i) =>
            '<label class="channel">' +
            k +
            '<input type="range" data-channel="' +
            i +
            '" min="0" max="100" value="' +
            Math.round(pref.mix[i] * 100) +
            '" aria-label="' +
            k +
            '"><output>' +
            Math.round(pref.mix[i] * 100) +
            "</output></label>",
        )
        .join("") +
      '<div id="mixStatus" role="status" data-audio-note></div>' +
      '<details class="credit"><summary>Audio credits</summary>Salamander Grand Piano V2 by Alexander Holm, <a target="_blank" rel="noopener" href="https://creativecommons.org/licenses/by/3.0/">CC BY 3.0</a> · <a target="_blank" rel="noopener" href="https://github.com/Tonejs/audio/tree/master/salamander">Recordings</a>. <a target="_blank" rel="noopener" href="https://kenney.nl/assets/impact-sounds">Kenney Impact Sounds</a>, CC0. Adapted through pitch, filtering, granular processing, spatial mixing and new arrangements.</details>'
    );
  }
  body.addEventListener(
    "input",
    (e) => {
      const el = e.target as HTMLInputElement;
      if (el.dataset.channel != null) {
        const i = Number(el.dataset.channel);
        pref.mix[i] = Number(el.value) / 100;
        el.nextElementSibling!.textContent = el.value;
        persist();
        audio.volumes(pref.mix);
        updateSoundUI();
        sampleMix(i);
      }
    },
    listenerOptions,
  );
  function chooseSound(i: number) {
    pref.profile = i;
    persist();
    audio.palette(i);
    all(".mixChoices button").forEach((b, j) => b.setAttribute("aria-pressed", String(i === j)));
    updateSoundUI();
    sampleMix();
  }
  function restoreBackground() {
    pref.mix[1] = DEFAULT_MIX[1];
    pref.mix[2] = DEFAULT_MIX[2];
    persist();
    for (const el of all<HTMLInputElement>("[data-channel]")) {
      el.value = String(Math.round(pref.mix[Number(el.dataset.channel)] * 100));
      el.nextElementSibling!.textContent = el.value;
    }
    updateSoundUI();
    audioSync();
    if (modal === "settings") {
      body.querySelector<HTMLInputElement>('[data-channel="1"]')?.focus({ preventScroll: true });
      sampleMix();
    } else $("sound").focus({ preventScroll: true });
    $("announce").textContent = "Background audio levels restored.";
  }
  function timeline(index: number) {
    const groups = WAVES[index],
      last = (q: (typeof groups)[number]) => fmt(q.delay + (q.count - 1) * q.interval),
      end = Math.max(...groups.map(last), 1),
      times = (q: (typeof groups)[number], spoken = false) =>
        q.count === 1 ? String(q.delay) : q.delay + (spoken ? " to " : "–") + last(q);
    return (
      '<div class="scoreLine" role="img" aria-label="' +
      groups
        .map(
          (q) =>
            q.count + " " + q.kind + (q.count > 1 ? "s" : "") + ", " + times(q, true) + " seconds",
        )
        .join(". ") +
      '">' +
      groups
        .map(
          (q) =>
            "<div><span>" +
            cap(q.kind) +
            "</span><i>" +
            Array.from(
              { length: q.count },
              (_, j) =>
                '<b style="--at:' +
                (((q.delay + j * q.interval) / end) * 100).toFixed(3) +
                "%;--shade:" +
                color[q.kind] +
                '"></b>',
            ).join("") +
            "</i><small>" +
            times(q) +
            " s</small></div>",
        )
        .join("") +
      "</div>"
    );
  }
  function bloomMarks(g: G, x: number, y: number, u: number) {
    if (reduceMotion || u < 0 || u > 1) return;
    for (let i = 0; i < 7; i++) {
      const z = (i * tau) / 7;
      ring(
        g,
        x,
        y,
        0.15 + 0.92 * (1 - (1 - u) ** 2),
        color.bloom + alpha(0.82 * (1 - u)),
        0.043,
        z + 0.08,
        z + 0.76,
      );
    }
  }
  function driftMarks(g: G, x: number, y: number, u: number) {
    if (reduceMotion || u < 0 || u > 1) return;
    if (!lowDetail) {
      const r = 1.78 - u * 1.1,
        band = 0.147 * Math.sin(Math.PI * u);
      if (band > 0.01) {
        const t = g.getTransform(),
          w = (r + 0.16) * t.a,
          cx = x * t.a + t.e,
          cy = y * t.d + t.f;
        g.save();
        g.beginPath();
        g.arc(x, y, r, 0, tau);
        g.arc(x, y, r - band, 0, tau, true);
        g.clip("evenodd");
        g.drawImage(
          g.canvas,
          cx - w,
          cy - w,
          2 * w,
          2 * w,
          x - r - 0.16 + band * 0.23,
          y - r - 0.16 + band * 0.23,
          2 * (r + 0.16 - band * 0.23),
          2 * (r + 0.16 - band * 0.23),
        );
        g.restore();
      }
    }
    for (let i = 0; i < 3; i++) {
      const z = (i * tau) / 3 + 0.16;
      ring(g, x, y, 1.78 - u * 1.1, color.drift + alpha(0.67 * (1 - u)), 0.035, z, z + 1.64);
    }
  }
  function moveBoard() {
    const z = tracks[fieldId],
      d = $("dialog"),
      base = document.createElement("canvas"),
      id = fieldId;
    const slots = z.candidates;
    let placed = "",
      clip: Clip | null = null,
      cur = 0,
      timer = 0,
      prev = 0,
      playingBack = false,
      idx = 0,
      rate = 1,
      done = false,
      compare = false,
      stamp = 0,
      echo = false,
      gate = -50,
      kindById: Record<number, EnemyKind> = {},
      aims: number[] = [],
      flash: number[] = [],
      coverage = false;
    const key = "hold-one-v1-" + id;
    let tried = new Set();
    try {
      tried = new Set(JSON.parse(localStorage.getItem(key) || "[]"));
    } catch {
      /* Storage is optional. */
    }
    const parse = (s: string): [number, number] => [
        s.charCodeAt(0) - 64.5,
        Number(s.slice(1)) - 0.5,
      ],
      fixed: [TowerKind, number, number][] = z.fixed.map((p) => [p.piece, ...parse(p.cell)]);
    const solution = (): Print => ({
      team: pieces().map(([k, x, y], i) => [k, x, y, aims[i] ?? aimAtPath(path, x, y), 0]),
      marks: clip!.events.filter((e) => e[1] === "stop").map((e) => e[2]),
      perfect: !clip!.leaks,
      label: cap(z.finalPiece) + " · " + placed,
    });
    const controls = () => $("moves");
    returnFocus = root.activeElement as HTMLElement | null;
    modal = "move";
    tracksOpen = true;
    d.className = "oneMove";
    d.innerHTML =
      '<div class="modalTop"><h2 id="dialogTitle">' +
      z.field +
      '</h2><span class="waveLabel">Wave ' +
      padWave(z.wave) +
      "</span>" +
      btn("move-mute", icon(pref.sound ? "volume" : "mute"), "icon", 'aria-label="Toggle sound"') +
      btn("back", icon("close"), "icon", 'aria-label="Close"') +
      '</div><canvas id="table" width="1376" height="896" aria-label="Puzzle board"></canvas><div class="transport" id="transport"></div><div id="moves"></div><div data-audio-note role="status"></div>';
    d.showModal();
    updateSoundUI();
    const board = $("table"),
      g = board.getContext("2d")!;
    let compactLabels = board.clientWidth < 580;
    base.width = 1376;
    base.height = 896;
    const bg = base.getContext("2d")!;
    bg.setTransform(80, 0, 0, 80, 48, 48);
    terrain(bg, 50);
    const toXY = (s: number) => samplePath(path, s);
    const pieces = (): [TowerKind, number, number][] =>
      placed ? [...fixed, [z.finalPiece, ...parse(placed)]] : fixed;
    const mayCompare = () => slots.every((s) => tried.has(s));
    function draw() {
      if (done && !clip!.leaks) {
        const elapsed = performance.now() - stamp,
          u = reduceMotion ? 1 : round((elapsed - 172) / 1070, 0, 1);
        podium(board, solution(), u * u * (3 - 2 * u));
        if (!reduceMotion && elapsed < 420) {
          const hit = [...clip!.events].reverse().find((e) => e[1] === "stop");
          if (hit) {
            const p = toXY(hit[2]);
            contact(g, p.x, p.y, String(hit[3]), elapsed / 420, p.ang, true);
          }
        }
        return;
      }
      g.resetTransform();
      g.clearRect(0, 0, board.width, board.height);
      g.drawImage(base, 0, 0);
      g.setTransform(80, 0, 0, 80, 48, 48);
      const ps = pieces();
      g.lineJoin = "round";
      g.lineCap = "round";
      if (!clip || compare || coverage) {
        for (const s of slots) {
          const [x, y] = parse(s);
          if (placed === s) {
            range(g, x, y, z.finalPiece);
          } else if (!coverage) {
            ring(g, x, y, 0.421, color.mint, 0.033);
            ring(g, x, y, 0.322, color.mint + "21");
            g.save();
            // Draw at backing-store resolution so subpixel font rounding cannot stack glyphs.
            g.resetTransform();
            g.fillStyle = color.mint;
            g.textAlign = "center";
            g.textBaseline = "middle";
            const label = compactLabels ? String.fromCharCode(65 + slots.indexOf(s)) : s;
            const size = compactLabels ? 44 : 28;
            g.font = "bold " + size + 'px "Commit Mono", monospace';
            const measured = g.measureText(label).width;
            if (measured > 53)
              g.font = "bold " + Math.floor((size * 53) / measured) + 'px "Commit Mono", monospace';
            g.fillText(label, 48 + x * 80, 49 + y * 80);
            g.restore();
          }
        }
      }
      if (done) {
        const p = reduceMotion ? 1 : Math.min(1, (performance.now() - stamp) / 1250);
        if (clip!.leaks === 0) {
          const lin = g.createLinearGradient(0, 0, 16, 10);
          lin.addColorStop(0, color.mint);
          lin.addColorStop(0.42, light ? "#0d8d73" : "#8aeeca");
          lin.addColorStop(0.62, light ? "#9c8946" : "#ffe0a3");
          lin.addColorStop(1, color.mint);
          g.beginPath();
          for (let u = path.total - 0.44; u > Math.max(0.47, path.total * (1 - p)); u -= 0.065) {
            const s = toXY(u);
            g.lineTo(s.x, s.y);
          }
          g.strokeStyle = lin;
          g.lineWidth = 0.084;
          g.stroke();
        }
        for (const e of clip!.events)
          if (e[1] === "stop") {
            const q = toXY(e[2]);
            ring(g, q.x, q.y, 0.095, color.mint);
          }
      }
      if (clip && !done) {
        for (let j = idx - 1; j >= 0; j--) {
          const [u, k, a, b, c, l, trail] = clip!.events[j],
            dt = (cur - u) / 60;
          if (dt > 1.86) break;
          if (k === "contact" && dt < 0.42) contact(g, a, b, String(l), dt / 0.42, c);
          if (k === "stop" && dt < 0.52 && !reduceMotion) {
            const p = toXY(a);
            contact(g, p.x, p.y, String(b), dt / 0.52, p.ang, true);
          }
          if (k === "drift" && flash[a] === u) driftMarks(g, b, c, dt / 0.28);
          if (k === "impact") {
            bloomMarks(g, b, c, dt / 0.22);
            contact(g, b, c, "bloom", dt / 0.32);
          }
          if (["needle", "lance", "bloom"].includes(k) && trail) {
            const i = Math.floor(cur - u) * 2;
            if (!trail || i + 3 >= trail.length) continue;
            const f = cur - u - i / 2,
              x = mixNum(trail[i], trail[i + 2], f),
              y = mixNum(trail[i + 1], trail[i + 3], f);
            dart(
              g,
              k as TowerKind,
              x,
              y,
              Math.atan2(trail[i + 3] - trail[i + 1], trail[i + 2] - trail[i]),
              cur / 60,
              Math.hypot(x - trail[0], y - trail[1]),
            );
          }
        }
      }
      ps.forEach(([k, x, y], i) =>
        piece(
          g,
          k,
          x,
          y,
          aims[i] ?? aimAtPath(path, x, y),
          0.95,
          reduceMotion ? 0 : Math.max(0, 1 - (cur - (flash[i] ?? -100)) / 7),
        ),
      );
      if (clip) {
        const fi = Math.min(clip!.frames.length - 1, Math.max(0, Math.floor(cur / 4))),
          nn = clip!.frames[fi + 1];
        const fr = done ? clip!.frames.at(-1)! : clip!.frames[fi];
        if (!done)
          for (const [eid, dist, hp, slow] of fr[1]) {
            const n = nn?.[1].find((q) => q[0] === eid),
              progress = n ? round((cur - fr[0]) / (nn[0] - fr[0]), 0, 1) : 0;
            const s = motion((dist + ((n?.[1] ?? dist) - dist) * progress) / 1000),
              kind = kindById[eid];
            if (!kind) continue;
            unit(g, kind, s.x, s.y, s.ang, 1, 0, hp / 100, cur / 60);
            if (slow) ring(g, s.x, s.y, ENEMIES[kind].radius + 0.097, color.drift, 0.04);
            if (hp < 100) {
              const x = s.x - 0.31,
                y = s.y - ENEMIES[kind].radius - 0.19;
              line(g, [x, y, x + 0.62, y], color.major, 0.079);
              line(g, [x, y, x + (0.62 * hp) / 100, y], color[kind], 0.061);
            }
          }
        if (cur - gate < 43) {
          const p = path.pts.at(-1)!;
          ring(g, p.x, p.y, 0.67, color.red, 0.079);
        }
        if ($("healthP") && $("healthP").textContent !== String(fr[2]))
          $("healthP").textContent = String(fr[2]);
        if ($("seek")) $("seek").value = String(Math.floor(cur));
        const ct = (cur / 60).toFixed(1) + "s";
        if ($("clockP") && $("clockP").textContent !== ct) $("clockP").textContent = ct;
      }
    }
    function renderControls() {
      const c = controls(),
        transport = $("transport");
      transport.innerHTML = "";
      if (!clip) {
        transport.innerHTML =
          "<b>" +
          (compare ? "Compare" : cap(z.finalPiece)) +
          "</b><span>" +
          (compare ? "Lives left" : "Keep all 18 lives") +
          "</span>";
        c.innerHTML =
          slots
            .map((s, i) =>
              btn(
                "move-c" + i,
                (compactLabels
                  ? '<span class="slotKey">' + String.fromCharCode(65 + i) + "</span>"
                  : "") +
                  s +
                  (compare ? " · " + z.clips[s].lives : ""),
                "secondary",
                'aria-pressed="' + (s === placed) + '"',
              ),
            )
            .join("") + btn("move-go", "Send wave", "primary", placed ? "" : "disabled");
        if (compare && id === 5)
          transport.innerHTML = "<span>The Lance at K06 reaches the far lane.</span>";
      } else if (done) {
        transport.innerHTML =
          "<b>" +
          (clip!.leaks ? "Lost " + (18 - clip!.lives) + " lives" : "Perfect") +
          "</b><span>" +
          placed +
          " · " +
          clip!.kills +
          " stopped</span>";
        c.innerHTML =
          btn("move-again", "Retry", "primary") +
          btn("move-echo", "Replay", "secondary") +
          (mayCompare() ? btn("move-compare", "Compare", "secondary") : "") +
          (!clip!.leaks
            ? btn("move-save", icon("share"), "secondary", 'aria-label="Save PNG" title="Save PNG"')
            : "");
      } else {
        transport.innerHTML =
          '<span id="clockP"></span><input id="seek" type="range" aria-label="Wave time" min="0" max="' +
          clip!.tick +
          '" value="' +
          Math.floor(cur) +
          '"><span class="hearts">' +
          icon("heart") +
          '<b id="healthP"></b></span>';
        $("seek").oninput = (e) => {
          playingBack = false;
          audio.quiet();
          audio.bed(false);
          seek(+(e.target as HTMLInputElement).value);
          $("toggleP").textContent = "Play";
          draw();
        };
        c.innerHTML =
          btn("move-toggle", playingBack ? "Pause" : "Play", "primary", 'id="toggleP"') +
          btn("move-rate", rate + "×", "secondary") +
          (id === 5 ? btn("move-edge", "Far lane", "secondary") : "") +
          btn("move-end", "Finish", "secondary");
      }
    }
    function seek(t: number) {
      idx = 0;
      cur = Math.max(0, t);
      gate = -50;
      aims = [];
      flash = [];
      kindById = {};
      dispatch(false);
    }
    function dispatch(hear: boolean) {
      const ps = pieces();
      while (idx < clip!.events.length && clip!.events[idx][0] <= cur) {
        const [tick, k, a, b, c] = clip!.events[idx++];
        if (k === "contact") continue;
        if (k === "spawn") {
          kindById[a] = b as unknown as EnemyKind;
          if (hear && String(b) === "core") audio.core();
        } else if (k === "leak") {
          gate = tick;
          if (hear) audio.leak(toXY(path.total).x);
        } else if (k === "stop") {
          if (hear) audio.kill(String(b) === "core", toXY(a).x);
        } else if (k === "impact") {
          if (hear) audio.explode(b);
        } else {
          const p = ps[a];
          aims[a] = Math.atan2(c - p[2], b - p[1]);
          flash[a] = tick;
          if (hear) audio.shot(k, p[1], b);
        }
      }
    }
    function paint(t: number) {
      if (!tracksOpen) return;
      const dt = Math.max(0, Math.min(0.09, (t - prev) / 1000));
      prev = t;
      if (clip && !done && playingBack) {
        cur = Math.min(clip!.tick, cur + dt * 60 * rate);
        dispatch(true);
        if (coverage && cur > 2870) coverage = false;
        audio.density(
          clip!.frames[Math.min(clip!.frames.length - 1, Math.max(0, Math.floor(cur / 4)))][1]
            .length,
          rate > 1 ? 2 : 1,
        );
        if (cur >= clip!.tick) {
          stamp = performance.now();
          done = true;
          playingBack = false;
          audio.quiet();
          audio.bed(false);
          if (!echo) {
            tried.add(placed);
            try {
              localStorage.setItem(key, JSON.stringify([...tried]));
            } catch {
              /* Storage is optional. */
            }
          }
          if (!clip!.leaks && !echo) audio.win();
          renderControls();
        }
        draw();
      } else if (done && t - stamp < 1350 && !reduceMotion) draw();
      timer = requestAnimationFrame(paint);
    }
    function reset() {
      clip = null;
      placed = "";
      cur = 0;
      idx = 0;
      aims = [];
      flash = [];
      playingBack = done = echo = coverage = compare = false;
      audio.rewind();
      audio.stage("prep");
      audio.bed(true);
      renderControls();
      draw();
    }
    function select(i: number) {
      if (clip) return;
      placed = slots[i];
      audio.place(parse(placed)[0]);
      renderControls();
      draw();
      d.querySelector<HTMLButtonElement>('[data-act="move-c' + i + '"]')!.focus({
        preventScroll: true,
      });
    }
    function run(t: number, replay = false) {
      coverage = false;
      clip = z.clips[placed];
      done = false;
      compare = false;
      echo = replay;
      playingBack = true;
      rate = replay ? 0.75 : 1;
      audio.quiet();
      audio.bed(true);
      if (!replay) audio.wave();
      else audio.stage("replay");
      seek(t);
      renderControls();
      draw();
      prev = performance.now();
    }
    function pausePuzzle() {
      playingBack = false;
      audio.bed(false);
      audio.quiet();
      if (clip && !done) {
        renderControls();
        draw();
      }
    }
    function handle(k: string) {
      if (k === "c0" || k === "c1") select(+k.slice(1));
      if (k === "go" && placed) run(0);
      if (k === "again") reset();
      if (k === "compare") {
        reset();
        compare = true;
        select(0);
      }
      if (k === "echo") run(Math.max(0, clip!.tick - 360), true);
      if (k === "edge" || k === "end") {
        prev = performance.now();
        echo = false;
        coverage = k === "edge";
        audio.quiet();
        seek(coverage ? 2210 : clip!.tick - 338);
        playingBack = true;
        audio.bed(true);
        renderControls();
        draw();
      }
      if (k === "toggle") {
        playingBack = !playingBack;
        audio.bed(playingBack);
        if (!playingBack) audio.quiet();
        renderControls();
        draw();
      }
      if (k === "rate") {
        rate = rate === 2 ? 1 : 2;
        renderControls();
        draw();
      }
      if (k === "save") exportPrint(solution());
    }
    board.onclick = (e) => {
      if (clip) return;
      const r = board.getBoundingClientRect(),
        x = (((e.clientX - r.x) / r.width) * 1376 - 48) / 80,
        y = (((e.clientY - r.y) / r.height) * 896 - 48) / 80;
      const ds = slots.map((s) => {
        const [a, b] = parse(s);
        return Math.hypot(a - x, b - y);
      });
      if (Math.min(...ds) < 0.69) select(ds[0] < ds[1] ? 0 : 1);
    };
    const sizing = new ResizeObserver(() => {
      const small = board.clientWidth < 580;
      if (small === compactLabels) return;
      compactLabels = small;
      if (!clip) {
        const focus = (root.activeElement as HTMLElement | null)?.dataset.act;
        renderControls();
        if (focus?.startsWith("move-c"))
          d.querySelector<HTMLButtonElement>('[data-act="' + focus + '"]')?.focus({
            preventScroll: true,
          });
      }
      draw();
    });
    sizing.observe(board);
    document.fonts
      .load('28px "Commit Mono"')
      .then(() => {
        if (!board.isConnected || lifeCycle.signal.aborted) return;
        bg.clearRect(-1, -1, 18, 12);
        terrain(bg, 50);
        draw();
      })
      .catch(() => {
        /* Keep the measured fallback font. */
      });
    preview = {
      handle,
      pausePuzzle,
      audible: () => !clip || playingBack,
      stop: () => {
        sizing.disconnect();
        cancelAnimationFrame(timer);
        tracksOpen = false;
        audio.quiet();
        audio.bed(false);
        preview = null;
      },
    };
    audio.start();
    audio.focus(id);
    audio.bed(true);
    renderControls();
    draw();
    timer = requestAnimationFrame(paint);
  }

  function action(act: string, keyboard = false) {
    const [name, arg] = act.split("-");
    if (["sound", "set-sound", "move-mute"].includes(act)) return toggleSound();
    activateSound(act === "retryAudio");
    if (act === "retryAudio") {
      if (modal === "settings") sampleMix();
      return;
    }
    if (act === "restoreAudio") return restoreBackground();
    if (act === "cut") {
      if (playhead >= tape.length - 1) playhead = 0;
      timeOfCut = -1;
      cutPlaying = !cutPlaying;
      $("cutPlay").textContent = cutPlaying ? "Pause" : "Play";
      audio.quiet();
      if (cutPlaying) {
        audio.stage("replay");
        audio.density(0, 1);
      }
      audioSync();
      return;
    }
    if (act === "collection") {
      const p = storedPrint();
      if (p) exportPrint(p);
      return;
    }
    if (act === "print") return exportPrint(currentPrint());
    if (act === "free") {
      freeSetup = !freeSetup;
      prepMenu();
      return;
    }
    if (act === "puzzle") return moveBoard();
    if (name === "move") return preview?.handle(arg);
    if (name === "mix") return chooseSound(Number(arg));
    if (act === "timing") {
      showTimes = !showTimes;
      forecastKey = "";
      update(true);
      return;
    }
    if (name === "mode") return changeMode(arg as Mode);
    if (name === "field") return changeMode(mode, Number(arg));
    if (name === "less" || name === "more") {
      const value =
        (arg === "Gold" ? budget : arg === "Lives" ? health : practiceWave + 1) +
        (name === "more" ? 1 : -1) * (arg === "Gold" ? 25 : 1);
      configure(arg, value);
      body
        .querySelector<HTMLButtonElement>('[data-act="' + act + '"]')
        ?.focus({ preventScroll: true });
      return;
    }
    if (act === "share") return share();
    if (act === "native" && shareFile) {
      void navigator.share({ title: "Hold · " + daily.day, files: [shareFile] }).catch((err) => {
        if (err.name !== "AbortError")
          body.querySelector<HTMLAnchorElement>(".shareOptions a")?.focus();
      });
      return;
    }
    if (act === "retrywave") return retryFailed();
    if (act === "fresh") return show("fresh");
    if (act === "again") {
      if (mode === "practice" && checkpoint) trial = checkpoint;
      return play(false);
    }
    if (act === "play") return play();
    if (act === "menu") return begin(true);
    if (act === "back") return back();
    if (act === "demo") {
      demoRun = !demoRun;
      demoUpdate();
      return;
    }
    if (act === "pause") return pause();
    if (["settings", "guide", "sell", "end", "leave", "restart"].includes(act)) {
      if (act === "guide") section = "Route";
      show(act as DialogKind);
      return;
    }
    if (name === "tab" || name === "item") {
      if (name === "tab") {
        section = arg;
        demoItem = section === "Enemies" ? "runner" : "needle";
      } else demoItem = arg;
      demoClock = 0;
      show("guide", true);
      return;
    }
    if (name === "yes") {
      if (arg === "restart" && mode === "practice" && trial) {
        trial = undefined;
        lastTrial = null;
      }
      if (arg === "restart" || arg === "fresh") return play(false);
      if (arg === "leave") {
        checkpointNow();
        return begin(true);
      }
      if (arg === "end") {
        dismiss();
        phase = "ended";
        paused = false;
        finish();
        audio.close();
        update();
        return;
      }
      if (arg === "sell") {
        const t = pick()!,
          v = Math.floor(t.invested * SELL_RATIO);
        refund += v;
        audio.sell();
        gold += v;
        soldPiece = { p: t, time: uiTime };
        towers.splice(towers.indexOf(t), 1);
        checkpointNow();
        clearPick();
        back();
        tell("Sold " + TOWERS[t.kind].name + " · " + v + " gold returned.");
      }
    }
    if (["theme", "set"].includes(name)) {
      if (name === "theme")
        pref.theme = arg || (body.classList.contains("paper") ? "dark" : "paper");
      else {
        const k = arg as "motion" | "contrast" | "shake" | "keys";
        pref[k] = !pref[k];
        if (k === "motion") {
          demoRun = !pref.motion;
          demoUpdate();
        }
      }
      persist();
      colors();
      symbols();
      resize();
      audioSync();
      if (modal === "settings") show("settings", true);

      return;
    }
    if (!can()) return;
    if (name === "pick") choose(arg as TowerKind, keyboard);
    if (name === "target" && pick() && pick()!.kind !== "drift") {
      pick()!.targeting = arg as TargetMode;
      checkpointNow();

      $("announce").textContent = modes[arg];
    }

    if (act === "place") accept(spot());
    if (act === "send") {
      teach();
      guided = false;
      beginWave(true);
      hintUntil = 0;
    }
    if (act === "speed") {
      speed = speed === 2 ? 1 : 2;
      checkpointNow();

      signal($("speed"));
    }
    if (act === "cancel") clearPick();
    if (act === "rate" || act === "damage") improve(act === "damage");
    update();
  }
  function costHint(e: Event) {
    const row = (e.target as Element).closest<HTMLElement>("#rack.inspect .row");
    if (row?.title) {
      hintUntil = uiTime + 1.6;
      lastHint = row.title;
      dirty = true;
    }
  }
  body.addEventListener("focusin", costHint);
  body.addEventListener("pointerover", costHint);
  body.addEventListener("click", (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>("button[data-act]");
    if (b && !b.disabled) action(b.dataset.act!, e.detail === 0);
  });
  $("dialog").oncancel = (e) => {
    e.preventDefault();
    back();
  };
  // Only arrow selection gives Space the menu's primary action on a tile.
  // Tabbing to a tile preserves its native button behavior.
  let arrowTile: Element | null = null;
  body.addEventListener(
    "focusout",
    () => {
      arrowTile = null;
    },
    listenerOptions,
  );
  body.addEventListener(
    "pointerdown",
    () => {
      arrowTile = null;
    },
    listenerOptions,
  );
  document.addEventListener(
    "keydown",
    (e) => {
      const target = e.composedPath()[0];
      if (
        !(target instanceof Element) ||
        (target !== document.body && target !== document.documentElement && !body.contains(target))
      )
        return;
      const k = e.key.toLowerCase();
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (modal) {
        if (
          modal === "pause" &&
          pref.keys &&
          (k === "p" || (k === " " && target.tagName !== "BUTTON"))
        ) {
          e.preventDefault();
          action("back", true);
        }
        return;
      }
      const onGrid = target === canvas && playing();
      if (target.matches("input, select, textarea, [contenteditable]")) return;
      if (!pref.keys && !(onGrid && (k.startsWith("arrow") || k === "enter" || k === "escape")))
        return;
      if (
        k === " " &&
        target.tagName === "BUTTON" &&
        target.matches(":focus-visible") &&
        target !== arrowTile
      )
        return;
      if (k === "?" && !e.repeat) {
        action("guide");
        return;
      }
      if (phase === "menu") {
        if (target.tagName === "INPUT") return;
        if (mode !== "daily" && (k === "arrowleft" || k === "arrowright")) {
          e.preventDefault();
          activateSound();
          changeMode(mode, (pickedId + (k === "arrowleft" ? 5 : 1)) % 6);
          const tile = body.querySelector<HTMLButtonElement>('#fields [aria-pressed="true"]');
          tile?.focus({ preventScroll: true });
          arrowTile = tile;
          return;
        }
        if (k === " " && !e.repeat) {
          e.preventDefault();
          const primary = body.querySelector<HTMLButtonElement>("#startButtons .primary");
          if (primary && !primary.disabled) action(primary.dataset.act!, true);
        }
        return;
      }
      if (!can()) return;
      if (k.startsWith("arrow") || (k === "enter" && target === canvas)) {
        e.preventDefault();
        transition?.cancel();
        touch = false;
        const was = keyCell || hover;
        keyCell = was || {
          c: 6,
          r: 2,
        };
        hover = null;
        hintUntil = 0;
        canvas.focus({
          preventScroll: true,
        });
        if (k === "enter") {
          activateSound();
          if (!e.repeat) accept(keyCell);
          return;
        }
        keyCell = {
          c: round(keyCell.c + Number(k === "arrowright") - Number(k === "arrowleft"), 0, 15),
          r: round(keyCell.r + Number(k === "arrowdown") - Number(k === "arrowup"), 0, 9),
        };
        update();
        return;
      }
      if (e.repeat) return;
      if (k === "escape") {
        if (placing || selectedId || spot()) clearPick();
        else if (pref.keys) pause();
      } else if (k === " " || k === "p") {
        e.preventDefault();
        action(k === " " && phase === "prep" ? "send" : "pause");
      } else if (k === "f") action("speed");
      else if (k === "delete" || k === "backspace") {
        e.preventDefault();
        if (pick()) show("sell");
      } else if (/^[1234]$/.test(k)) action("pick-" + TOWER_ORDER[Number(k) - 1], true);
    },
    listenerOptions,
  );
  window.addEventListener("pagehide", checkpointNow, listenerOptions);
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) {
        awaitingGesture = true;
        stopSample();
        audio.quiet();
      }
      if (document.hidden && preview) preview.pausePuzzle();
      if (document.hidden && cutPlaying) {
        cutPlaying = false;
        if ($("cutPlay")) $("cutPlay").textContent = "Play";
      }
      if (document.hidden && can()) pause();
      audioSync();
      last = performance.now();
    },
    listenerOptions,
  );
  os.addEventListener(
    "change",
    () => {
      colors();
      symbols();
      resize();
    },
    listenerOptions,
  );
  colors();
  prepMenu();
  audioSync();
  demoUpdate();
  symbols();
  resize();
  update();
  const obs = new ResizeObserver(resize);
  obs.observe(canvas);
  document.fonts.ready.then(() => {
    if (!lifeCycle.signal.aborted) resize();
  });
  window.addEventListener("resize", resize, listenerOptions);
  let last = performance.now(),
    acc = 0,
    raf = 0;
  function frame(now: number) {
    const dt = round((now - last) / 1000, 0, 0.25);
    last = now;
    uiTime += dt;
    if (dt > 0 && dt < 0.15 && !document.hidden) {
      slowBudget = round(slowBudget + (dt > 0.026 ? 1 : -0.4), 0, 35);
      if (slowBudget > 16) lowDetail = true;
      else if (slowBudget < 4) lowDetail = false;
    }
    if (modal === "result") cutTick(dt);
    pubAcc += dt;
    if (modal === "guide" && !reduceMotion) {
      demoClock += dt;
      guideDraw();
    }
    if (phase === "menu") {
      if (!tracksOpen) clock();
      if (demoRun && !modal) {
        demoTime += dt;
        if (!lowDetail || pubAcc >= 0.03) {
          pubAcc = 0;
          render();
        }
      }
    } else if (can()) {
      if (!guided) {
        acc += dt * speed;
        while (acc >= STEP && playing()) {
          remember();
          const active = phase === "wave";
          step(STEP);
          if (active || phase === "wave") {
            tape.push(frameState());
            if (tape.length > 361) tape.shift();
          }
          acc -= STEP;
        }
      }
      fraction = reduceMotion ? 1 : round(acc / STEP, 0, 1);
      audio.stage(
        phase === "prep"
          ? "prep"
          : lives <= 4
            ? "danger"
            : enemies.some((e) => e.kind === "core")
              ? "core"
              : "wave",
      );
      audio.density(enemies.length, speed);
      if (dirty || pubAcc > 0.09) {
        pubAcc = 0;
        update();
      }
      render();
    } else if (resultPending) update();
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
  return {
    destroy() {
      clearShare();
      clearTimeout(studioTimer);
      lifeCycle.abort();
      obs.disconnect();
      cancelAnimationFrame(raf);
      transition?.cancel();
      transitionCopy?.remove();
      preview?.stop();
      audio.stop();
      if (oldTheme)
        document.querySelector("meta[name=theme-color]")?.setAttribute("content", oldTheme);
    },
  };
}
function lerpAngle(a: number, b: number, t: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function compact<T>(list: T[], keep: (item: T) => boolean) {
  let write = 0;
  for (let i = 0; i < list.length; i++) {
    if (keep(list[i])) list[write++] = list[i];
  }
  list.length = write;
}
