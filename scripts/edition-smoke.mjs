// Run against the real offline artifact with the browser network disabled.
import { chromium } from "playwright";
import { strict as assert } from "node:assert";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const url =
  process.env.HOLD_TEST_URL || pathToFileURL(resolve("standalone/Hold-Edition.html")).href;
const errors = [];
async function boot(settings, options = {}) {
  const p = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
    ...options,
  });
  p.setDefaultTimeout(7000);
  if (url.startsWith("file:")) await p.context().setOffline(true);
  else
    await p.route("**/*", (req) =>
      new URL(req.request().url()).origin === new URL(url).origin ? req.continue() : req.abort(),
    );
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  await p.addInitScript(
    ({ saved, roomFailure, noStorage }) => {
      if (noStorage)
        Object.defineProperty(window, "localStorage", {
          get() {
            throw new DOMException("Unavailable", "SecurityError");
          },
        });
      if (saved && !localStorage.getItem("hold-edition-settings"))
        localStorage.setItem("hold-edition-settings", JSON.stringify(saved));
      // Measure the Web Audio output after the limiter. No test hooks ship in the game.
      const connect = AudioNode.prototype.connect;
      const original = AudioBufferSourceNode.prototype.start;
      const decode = AudioContext.prototype.decodeAudioData;
      const inspect = (window.holdTest = { loops: [], starts: 0, fx: 0, decodes: 0 });
      AudioContext.prototype.decodeAudioData = function (bytes, ...args) {
        inspect.decodes++;
        return decode.call(this, bytes, ...args).then((buffer) => {
          if (roomFailure && Math.round(buffer.duration) === 31) {
            roomFailure = false;
            throw new Error("simulated unavailable room");
          }
          return buffer;
        });
      };
      AudioNode.prototype.connect = function (dest, ...args) {
        if (dest === this.context.destination) {
          const meter = this.context.createAnalyser();
          meter.fftSize = 4096;
          connect.call(this, meter);
          inspect.meter = meter;
          inspect.rms = () => {
            const samples = new Float32Array(meter.fftSize);
            meter.getFloatTimeDomainData(samples);
            return Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length);
          };
        }
        return connect.call(this, dest, ...args);
      };
      AudioBufferSourceNode.prototype.start = function (...args) {
        if (this.loop) {
          inspect.starts++;
          inspect.loops.push(this.loopEnd);
          this.addEventListener("ended", () =>
            inspect.loops.splice(inspect.loops.indexOf(this.loopEnd), 1),
          );
        } else inspect.fx++;
        return original.apply(this, args);
      };
    },
    { saved: settings?.prefs, roomFailure: settings?.roomFailure, noStorage: settings?.noStorage },
  );
  await p.goto(url);
  await p.locator("#board").waitFor();
  return p;
}
const click = (p, a) => p.locator('[data-act="' + a + '"]:visible').click();
const prefs = (p) => p.evaluate(() => JSON.parse(localStorage.getItem("hold-edition-settings")));
const sound = async (p, label) => {
  await p.waitForFunction(
    () => window.holdTest.meter?.context.state === "running" && window.holdTest.rms?.() > 0.0015,
  );
  const measurement = await p.evaluate(() => ({
    state: window.holdTest.meter.context.state,
    rms: window.holdTest.rms(),
    loops: window.holdTest.loops,
  }));
  assert.equal(measurement.state, "running");
  console.log(label, measurement);
};
const silent = async (p) => p.waitForFunction(() => window.holdTest.rms?.() < 0.00002);
const visible = (p, q) => p.locator(q).waitFor({ state: "visible" });
async function review() {
  const p = await boot({
    prefs: { fx: true, sound: true, ambient: false, theme: "dark", taught: true },
  });
  await visible(p, "#menuStatus [data-act=restoreAudio]");
  assert.deepEqual((await prefs(p)).mix, [0.86, 0, 0]);
  await click(p, "restoreAudio");
  await sound(p, "restored");
  await p.reload();
  await visible(p, "#board");
  assert.deepEqual((await prefs(p)).mix, [0.86, 0.57, 0.72]);
  assert.equal(await p.evaluate(() => !!window.holdTest.meter), false);
  await click(p, "mode-practice");
  await sound(p, "menu");
  await p.keyboard.press("ArrowRight");
  await p.keyboard.press("Space");
  await visible(p, "dialog.oneMove #table");
  assert.match(await p.locator(".waveLabel").innerText(), /04/);
  await click(p, "move-mute");
  await silent(p);
  await click(p, "back");
  assert.equal(await p.locator("#sound").getAttribute("aria-label"), "Enable sound");
  await click(p, "settings");
  assert.equal(await p.locator('[data-act="set-sound"]').getAttribute("aria-checked"), "false");
  await click(p, "set-sound");
  await sound(p, "unmuted");
  await p.waitForFunction(() => window.holdTest.loops.length === 2);
  for (const n of [1, 2, 0]) {
    const starts = await p.evaluate(() => window.holdTest.starts);
    await click(p, "mix-" + n);
    await p.waitForFunction((v) => window.holdTest.starts === v + 2, starts);
    await p.waitForFunction(() => window.holdTest.loops.length === 2);
    await sound(p, "palette " + n);
  }
  const before = await p.evaluate(() => window.holdTest.starts);
  // Queue palette changes in the same task, before any decoder can finish.
  await p.locator(".mixChoices button").evaluateAll((buttons) => {
    for (const i of [1, 2, 1, 0]) buttons[i].click();
  });
  await p.waitForFunction(
    (prev) => window.holdTest.starts === prev + 2 && window.holdTest.loops.length === 2,
    before,
  );
  await sound(p, "rapid palette changes");
  const fx = await p.evaluate(() => window.holdTest.fx);
  await p.getByRole("slider", { name: "Effects" }).press("ArrowLeft");
  await p.waitForFunction((count) => window.holdTest.fx > count, fx);
  await click(p, "set-keys");
  await click(p, "back");
  await click(p, "free");
  await click(p, "play");
  await click(p, "timing");
  assert.match(await p.locator(".scoreLine").innerText(), /0–8.4 s/);
  assert.match(
    await p.locator(".scoreLine").getAttribute("aria-label"),
    /8 runners, 0 to 8.4 seconds/i,
  );
  await p.locator("#board").focus();
  await p.keyboard.press("f");
  assert.equal(await p.locator("#speed").innerText(), "1×");
  assert.equal(await p.locator("kbd:visible").count(), 0);
  await click(p, "settings");
  await click(p, "set-keys");
  await click(p, "back");
  await p.keyboard.press("f");
  await p.locator("#speed").filter({ hasText: "2×" }).waitFor();
  await p.keyboard.press("1");
  await p.keyboard.press("Enter");
  await click(p, "send");
  await sound(p, "wave");
  // Allow enough time for a playable replay even on slower CI machines.
  const start = await p.evaluate(() => window.holdTest.meter.context.currentTime);
  await p.waitForFunction((t) => window.holdTest.meter.context.currentTime > t + 1, start);
  await p.keyboard.press("p");
  await silent(p);
  await p.keyboard.press("p");
  await sound(p, "resume");
  await p.keyboard.press("p");
  await click(p, "end");
  await click(p, "yes-end");
  await click(p, "cut");
  await sound(p, "replay");
  await p.locator("#cutSeek").press("Home");
  await silent(p);
  await click(p, "cut");
  await sound(p, "replay after seek");
  await p.locator("#cutPlay").filter({ hasText: "Replay" }).waitFor({ timeout: 15000 });
  await silent(p);
  await p.close();
}
async function independent() {
  const p = await boot({ prefs: { mix: [0, 0.57, 0] }, roomFailure: true });
  await click(p, "play");
  await sound(p, "music only, Room decode failed");
  await click(p, "settings");
  await visible(p, "#mixStatus [data-act=retryAudio]");
  assert.match(await p.locator("#mixStatus").innerText(), /Room unavailable/);
  await p.locator("#mixStatus [data-act=retryAudio]").click();
  await p.waitForFunction(() => window.holdTest.loops.length === 2);
  assert.equal(await p.evaluate(() => window.holdTest.decodes), 4);
  await click(p, "back");
  await sound(p, "only failed channel retried");
  assert.equal(await p.evaluate(() => window.holdTest.starts), 2);
  await p.close();
}
async function lifecycle() {
  const p = await boot(
    { prefs: { mix: [0.3, 0, 0], sound: false, theme: "dark" } },
    { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
  );
  const tap = (a) => p.locator('[data-act="' + a + '"]:visible').tap();
  await tap("settings");
  await p.locator("#mixStatus [data-act=restoreAudio]").tap();
  assert.equal((await prefs(p)).sound, false);
  assert.deepEqual((await prefs(p)).mix, [0.3, 0.57, 0.72]);
  assert.equal(await p.evaluate(() => !!window.holdTest.meter), false);
  await tap("set-sound");
  await sound(p, "mobile restore");
  await tap("back");
  await p.evaluate(() => window.holdTest.meter.context.suspend());
  await visible(p, "#menuStatus [data-act=retryAudio]");
  await tap("retryAudio");
  await sound(p, "retry suspended browser");
  await tap("mode-practice");
  await tap("field-2");
  await tap("puzzle");
  assert.match(await p.locator("[data-act=move-c0]").innerText(), /A\s*I06/);
  assert.match(await p.locator("[data-act=move-c1]").innerText(), /B\s*J06/);
  await tap("move-c0");
  await tap("move-go");
  await tap("move-rate");
  await sound(p, "One move");
  const hide = (hidden) =>
    p.evaluate((hidden) => {
      Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  await hide(true);
  await silent(p);
  await hide(false);
  assert.equal(await p.locator("#toggleP").innerText(), "Play");
  await tap("move-toggle");
  await sound(p, "One move resumed");
  await p.locator("#seek").press("Home");
  await silent(p);
  await tap("back");
  await sound(p, "menu after puzzle");
  await p.close();
}
async function fresh() {
  const p = await boot();
  assert.equal(await p.evaluate(() => !!window.holdTest.meter), false);
  await click(p, "play");
  await sound(p, "fresh installation");
  await click(p, "pause");
  await silent(p);
  await click(p, "restart");
  await click(p, "yes-restart");
  await sound(p, "restart");
  await click(p, "pause");
  await click(p, "leave");
  await click(p, "yes-leave");
  await p.reload();
  await p.locator("[data-act=play]").filter({ hasText: "Continue" }).waitFor();
  await click(p, "play");
  await sound(p, "continued field");
  await p.close();
  const limited = await boot({ noStorage: true });
  await click(limited, "settings");
  assert.match(await limited.locator("#prefsNote").innerText(), /session/);
  await click(limited, "set-sound");
  await click(limited, "back");
  assert.equal(await limited.locator("#sound").getAttribute("aria-label"), "Enable sound");
  await limited.close();
}
try {
  await fresh();
  await lifecycle();
  await independent();
  await review();
  assert.deepEqual(errors, []);
  console.log("Hold playback and interaction checks passed.");
} finally {
  await browser.close();
}
