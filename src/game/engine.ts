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
type SpawnItem = { kind: EnemyKind; at: number };
type G = CanvasRenderingContext2D;
type Paint = string | CanvasGradient;

export function createGame(body: HTMLDivElement) {
  const root = body.getRootNode() as ShadowRoot;
  type Parts = {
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
    sound: true,
    fx: true,
    ambient: false,
    motion: less.matches,
    contrast: false,
    shake: false,
    keys: true,
    taught: false,
  };
  try {
    const previousTheme = localStorage.getItem("hold-theme");
    if (previousTheme === "light" || previousTheme === "dark")
      pref.theme = previousTheme === "light" ? "paper" : "dark";
    Object.assign(pref, JSON.parse(localStorage.getItem("hold-edition-settings") || "{}"));
  } catch {
    /* Browser storage is optional. */
  }
  function persist() {
    try {
      localStorage.setItem("hold-edition-settings", JSON.stringify(pref));
    } catch {
      /* Private window. */
    }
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
              const state = stats.perfect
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
    if (animate && !reduceMotion)
      canvas.animate(
        [
          { opacity: 0.32, transform: "translateY(7px)" },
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
    audio.ui();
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

  const audio: AudioBus = createAudio();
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
    audio.kill(enemy.kind === "core");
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
    losses.push({ kind: enemy.kind, wave: waveIndex + 1, n: Math.min(lives, enemy.leak) });
    lives -= enemy.leak;
    leaks += 1;
    gateFlash = 1;
    trauma = Math.min(1, trauma + (enemy.kind === "core" ? 0.85 : 0.42));
    audio.leak();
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
    audio.shot(tower.kind);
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
    audio.explode();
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
      audio.shot("drift");
    }
    return hits;
  };

  const beginWave = (early: boolean) => {
    if (phase !== "prep") return;
    checkpointNow();
    if (early && prepEndsAt - simTime > 0.35) {
      gold += EARLY_BONUS;
      bonus += EARLY_BONUS;
    }
    const groups = WAVES[waveIndex] ?? [];
    queue = [];
    for (const group of groups) {
      for (let i = 0; i < group.count; i++) {
        queue.push({ kind: group.kind, at: simTime + group.delay + i * group.interval });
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
    audio.place();
    push(true);
    return true;
  };

  const step = (dt: number) => {
    simTime += dt;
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
    $("theme").title = paper ? "Switch to Graphite" : "Switch to paper";
    $("sound").innerHTML = icon(pref.sound ? "volume" : "mute");
    $("sound").title = pref.sound ? "Mute" : "Enable sound";
    $("sound").setAttribute("aria-label", $("sound").title);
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
  function coverage(x: number, y: number, r: number, g?: G) {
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
      if (g) {
        g.lineCap = "butt";
        const pts = [ax + p * vx, ay + p * vy, ax + q * vx, ay + q * vy];
        line(g, pts, color.mint + "50", 0.77);
        line(g, pts, color.mint, 0.067);
      }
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
    ring(g, x, y, r, c + (preview ? "0e" : "15"));
    g.setLineDash([0.09, 0.084]);
    ring(g, x, y, r, c + (preview ? "90" : "e0"), 0.03);
    g.setLineDash([]);
    if (!preview) coverage(x, y, r, g);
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
    if (!reduceMotion) drawTraces(g);
    for (const t of towers) {
      const z = !reduceMotion && t.id === flashId ? Math.max(0, 1 - (uiTime - flashAt) / 0.28) : 0;
      if (t.id === selectedId) ring(g, t.x, t.y, 0.545, color.mint, 0.04);
      if (z > 0) ring(g, t.x, t.y, 0.48 + (1 - z) * 0.39, color.mint + alpha(z), 0.045);
      if (t.pulse > 0 && !reduceMotion)
        ring(g, t.x, t.y, 0.45 + 1.4 * (1 - t.pulse), color.drift + alpha(t.pulse), 0.035);
      piece(
        g,
        t.kind,
        t.x,
        t.y,
        t.kind === "drift" && !reduceMotion ? simTime * 0.48 : t.aim,
        0.94 + 0.12 * z,
        reduceMotion ? 0 : t.recoil,
        t.dmgRank + t.rateRank,
      );
    }
    for (const e of alertShown
      ? [...enemies].sort((a, b) => Number(a.kind === "core") - Number(b.kind === "core"))
      : enemies) {
      if (!e.alive) continue;
      if (e.kind === "core") bossAura(g, e);
      unit(
        g,
        e.kind,
        e.x,
        e.y,
        e.ang,
        reduceMotion ? 1 : 1 - e.born * 1.45,
        reduceMotion ? 0 : e.flash,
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
      line(g, [b.x - b.vx * 0.024, b.y - b.vy * 0.024, b.x, b.y], color[b.kind], 0.066);
      ring(g, b.x, b.y, b.kind === "bloom" ? 0.12 : 0.067, color[b.kind]);
    }
    if (!reduceMotion) {
      shards(g);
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
      for (const f of floaters) {
        if (f.life < 0 || !playing()) continue;
        g.globalAlpha = f.life / f.max;
        g.font = "bold " + Math.max(0.29, 11 / s) + 'px "Commit Mono",monospace';
        g.fillStyle = f.color;
        g.fillText(f.text, f.x, f.y);
      }
      g.globalAlpha = 1;
    }
    if (gateFlash > 0 && playing())
      ring(g, points.at(-2)!, points.at(-1)!, 0.6, color.red + alpha(gateFlash), 0.07);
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
  let light = true,
    tabletop = false,
    arrival = -100,
    trails: { k: TowerKind; x: number; y: number; u: number; v: number; time: number }[] = [],
    fragments: {
      x: number;
      y: number;
      a: number;
      t: number;
      k: EnemyKind;
      v: number;
      size: number;
    }[] = [],
    historyRows: { loss: number; stops: number }[] = [],
    highlighted = "",
    transitionCopy: HTMLCanvasElement | null = null;
  const tilt = -0.315,
    squash = 0.735;
  function skin(p: boolean) {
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
      box(g, -0.066 * ranks, 0.346, ranks * 0.132, 0.139, 0.06, black);
      for (let i = 0; i < ranks; i++)
        ring(g, (i - (ranks - 1) / 2) * 0.13, 0.416, 0.038, "#f7d474");
      g.restore();
    }
  }
  function unit(g: G, k: EnemyKind, x: number, y: number, a = 0, scale = 1, flash = 0) {
    at(g, x, y, 0, scale);
    const c = flash ? color.ink : color[k],
      edge = light ? "#342c26" : "#111715",
      face = light ? "#fff4dc" : "#1a2420";
    const d = tabletop ? 0.126 : 0.04;
    if (k === "runner") {
      ring(g, 0.04, 0.06, 0.233, "#00000032");
      cylinder(g, 0.207, d, "#9e3720", c, "#ec6435");
      ring(g, 0, 0, 0.111, "#ffbc89", 0.025);
      ring(g, 0, 0, 0.058, "#76321d");
    } else if (k === "plate") {
      box(g, -0.259, -0.219, 0.59, 0.58, 0.097, "#00000038");
      g.rotate(a);
      box(g, -0.287, -0.278, 0.574, 0.556, 0.08, edge);
      g.rotate(-a);
      level(g, d);
      g.rotate(a);
      box(g, -0.266, -0.253, 0.532, 0.506, 0.065, c, edge, 0.028);
      box(g, -0.141, -0.145, 0.263, 0.29, 0.036, null, face, 0.038);
      line(g, [0.182, -0.125, 0.182, 0.125], face, 0.026);
    } else if (k === "core") {
      g.rotate(a);
      for (let i = 0; i < 6; i++) {
        g.rotate(tau / 6);
        line(
          g,
          [0.208, -0.09, 0.44, -0.19, 0.49, 0.025, 0.406, 0.192, 0.208, 0.091],
          edge,
          0.044,
          true,
          c,
        );
        line(g, [0.32, -0.069, 0.32, 0.063], face, 0.026);
      }
      ring(g, 0, 0, 0.216, edge);
      ring(g, 0, 0, 0.14, "#ffd69a");
      ring(g, 0, 0, 0.081, "#e53b15");
    } else {
      g.rotate(a);
      const p =
        k === "swift"
          ? [-0.23, -0.23, 0.291, 0, -0.23, 0.23, -0.106, 0]
          : [-0.21, 0, 0, -0.18, 0.21, 0, 0, 0.18];
      line(g, p, edge, 0.036, true, c);
      if (k === "wisp") ring(g, 0, 0, 0.05, edge);
    }
    g.restore();
  }
  function route(g: G, stroke: string, width: number, dy = 0) {
    g.beginPath();
    g.moveTo(points[0], points[1] + dy);
    for (let i = 2; i < points.length - 2; i += 2)
      g.arcTo(points[i], points[i + 1] + dy, points[i + 2], points[i + 3] + dy, 0.27);
    g.lineTo(points.at(-2)!, points.at(-1)! + dy);
    g.strokeStyle = stroke;
    g.lineWidth = width;
    g.stroke();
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
      for (let i = 0; i < 16500; i++) {
        g.fillStyle = i % 2 ? "#2a271510" : "#ffffff0d";
        g.fillRect(-0.72 + rand() * 17.44, -0.7 + rand() * 11.4, 0.012 + rand() * 0.014, 0.013);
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
        g.fillStyle = c.label;
        g.font = "520 " + Math.min(0.222, 11.5 / s) + 'px "Commit Mono",monospace';
        g.textAlign = "center";
        g.textBaseline = "middle";
        for (let i = 0; i < 16; i++) {
          g.fillText(String.fromCharCode(65 + i), i + 0.5, -0.259);
          line(g, [i + 0.5, 10.1, i + 0.5, 10.19], c.major, 0.02);
        }
        for (let j = 0; j < 10; j++) g.fillText(padWave(j + 1), -0.277, j + 0.5);
      }
      if (menu) {
        for (const x of [-0.34, 16.34])
          for (const y of [-0.34, 10.34]) {
            ring(g, x, y, 0.129, c.major);
            ring(g, x, y, 0.099, c.top);
            line(g, [x - 0.054, y + 0.035, x + 0.054, y - 0.035], c.label, 0.029);
          }
        g.fillStyle = c.label;
        g.font = '600 .225px "Commit Mono",monospace';
        g.textAlign = "left";
      }
    }
    route(g, light ? "#ffffff" : "#414c48", 0.971, 0.038);
    route(g, light ? "#a0a49b" : "#0b1111", 0.938);
    route(g, light ? "#b6bab0" : "#232c2c", 0.89, 0.028);
    route(g, c.route, 0.838, 0.043);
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
    for (const entry of [true, false]) {
      const end = samplePath(path, entry ? 0 : path.total);
      const k = entry ? "#117461" : "#d94b1f";
      at(g, end.x, end.y, end.ang);
      box(g, -0.36, -0.397, 0.72, 0.842, 0.143, "#111b19");
      level(g, menu ? 0.127 : 0.04);
      box(g, -0.36, -0.418, 0.72, 0.817, 0.143, k, "#ffffff8a", 0.025);
      if (entry) line(g, [-0.098, -0.174, 0.084, 0, -0.098, 0.174], "#f7ffec", 0.085);
      else for (const h of [-0.087, 0.087]) line(g, [h, -0.16, h, 0.16], "#fff7e9", 0.07);
      g.restore();
    }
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
          line(g, [x, y, e.x, e.y], c + alpha(1 - f), k === "lance" ? 0.055 : 0.026);
          ring(g, x + (e.x - x) * q, y + (e.y - y) * q, 0.089, c);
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
  function audioSync() {
    audio.setMuted(!pref.sound || document.hidden);
    audio.effects(pref.fx);
    audio.bed(playing() && !paused && pref.ambient && pref.sound && !document.hidden);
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
          enemyList +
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
    audio.choose(k);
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
      if (t) audio.ui();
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
    audio.unlock();
    audioSync();
    if (menu) canvas.style.cursor = "";
    if (menu) audio.ui();
    else audio.start();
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
    audio.unlock();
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
    if (modal === "share") clearShare();
    if ($("dialog").open) $("dialog").close();
    modal = "";
    fromPause = false;
  }
  function back() {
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
    if (modal === "share" && which !== "share") clearShare();
    if (!modal) {
      returnFocus = root.activeElement as HTMLElement | null;
      fromPause = false;
    }
    if (modal === "pause") fromPause = true;
    if (playing()) {
      checkpointNow();
      paused = true;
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
        Object.entries({
          sound: "Master sound",
          fx: "Sound effects",
          ambient: "Ambient audio",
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
        '<p class="note" style="margin-top:14px">Preferences and records are saved on this device when browser storage is available.</p>';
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
    if (which === "share") {
      d.querySelector("img")!.src = shareURL;
      d.querySelector("a")!.href = shareURL;
    }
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
      const g = $("finalMap").getContext("2d")!;
      g.setTransform(52, 0, 0, 52, 22, 22);
      terrain(g, 52, false, true);
      dots(g);
      for (const t of towers) piece(g, t.kind, t.x, t.y, t.aim, 0.97, 0, t.dmgRank + t.rateRank);
      if (leaks) ring(g, points.at(-2)!, points.at(-1)!, 0.62, color.red, 0.06);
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
    if (reduceMotion || fragments.length > 84) return;
    const n = e.kind === "core" ? 16 : e.kind === "plate" ? 7 : 5;
    for (let i = 0; i < n; i++) {
      const a = (i * tau) / n + e.ang;
      fragments.push({
        x: e.x,
        y: e.y,
        a,
        t: simTime,
        k: e.kind,
        v: (0.42 + ((i * 13) % 7) * 0.046) * (n === 16 ? 1.85 : 1),
        size: (0.068 + (i % 3) * 0.016) * (n === 16 ? 1.85 : 1),
      });
    }
  }
  function shards(g: G) {
    fragments = fragments.filter((p) => simTime - p.t < (p.k === "core" ? 0.65 : 0.34));
    for (const p of fragments) {
      const u = (simTime - p.t) / (p.k === "core" ? 0.65 : 0.34),
        h = p.v * (1 - (1 - u) ** 3);
      at(g, p.x + h * Math.cos(p.a), p.y + h * Math.sin(p.a), p.a + u * 2, p.size * (1 - u * 0.55));
      g.globalAlpha = 1 - u;
      const c = color[p.k];
      if (p.k === "runner") ring(g, 0, 0, 0.86, c, 0.53, 0, 2.3);
      else if (p.k === "plate") box(g, -0.55, -0.55, 1.1, 1.1, 0.13, c);
      else line(g, [-1, -0.5, 1, 0, -0.5, 0.85], null, 0, true, c);
      g.restore();
    }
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
      if (k === "lance") {
        line(g, [p.x, p.y, p.u, p.v], c + alpha((1 - f) ** 2 * 0.28), 0.104);
        line(g, [p.x, p.y, p.u, p.v], c + alpha(1 - f), 0.031);
      }
      if (k === "bloom" && f < 0.7)
        ring(g, p.x, p.y, 0.43 + f * 0.67, c + alpha(0.68 - f * 0.9), 0.041);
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
    fragments = [];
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
    shareFile = new File([bytes], "Hold-" + daily.day + ".png", { type: "image/png" });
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
  function action(act: string, keyboard = false) {
    const [name, arg] = act.split("-");
    audio.unlock();
    audio.effects(pref.fx);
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
        gold += v;
        towers.splice(towers.indexOf(t), 1);
        checkpointNow();
        clearPick();
        back();
        tell("Sold " + TOWERS[t.kind].name + " · " + v + " gold returned.");
      }
    }
    if (["theme", "sound", "set"].includes(name)) {
      if (name === "theme")
        pref.theme = arg || (body.classList.contains("paper") ? "dark" : "paper");
      else {
        const k = (arg || name) as Exclude<keyof typeof pref, "theme">;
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
      audio.ui();
      return;
    }
    if (!can()) return;
    if (name === "pick") choose(arg as TowerKind, keyboard);
    if (name === "target" && pick() && pick()!.kind !== "drift") {
      pick()!.targeting = arg as TargetMode;
      checkpointNow();
      audio.ui();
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
      audio.ui();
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
          back();
        }
        return;
      }
      if (!pref.keys && target !== canvas) return;
      if (k === " " && target.tagName === "BUTTON" && target.matches(":focus-visible")) return;
      if (k === "?" && !e.repeat) {
        action("guide");
        return;
      }
      if (phase === "menu") {
        if (target.tagName === "INPUT") return;
        if (mode !== "daily" && (k === "arrowleft" || k === "arrowright")) {
          e.preventDefault();
          changeMode(mode, (pickedId + (k === "arrowleft" ? 5 : 1)) % 6);
          return;
        }
        if (k === " " && !e.repeat) {
          e.preventDefault();
          play();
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
        else pause();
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
      if (document.hidden && can()) pause();
      if (playing() || modal) audioSync();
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
  demoUpdate();
  symbols();
  resize();
  update();
  const obs = new ResizeObserver(resize);
  obs.observe(canvas);
  window.addEventListener("resize", resize, listenerOptions);
  let last = performance.now(),
    acc = 0,
    raf = 0;
  function frame(now: number) {
    const dt = round((now - last) / 1000, 0, 0.25);
    last = now;
    uiTime += dt;
    pubAcc += dt;
    if (modal === "guide" && !reduceMotion) {
      demoClock += dt;
      guideDraw();
    }
    if (phase === "menu") {
      clock();
      if (demoRun && !modal) {
        demoTime += dt;
        if (pubAcc >= 1 / 40) {
          pubAcc = 0;
          render();
        }
      }
    } else if (can()) {
      if (!guided) {
        acc += dt * speed;
        while (acc >= STEP && playing()) {
          step(STEP);
          acc -= STEP;
        }
      }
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
      lifeCycle.abort();
      obs.disconnect();
      cancelAnimationFrame(raf);
      transition?.cancel();
      transitionCopy?.remove();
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
