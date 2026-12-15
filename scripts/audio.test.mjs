import { test } from "node:test";
import assert from "node:assert/strict";
import { audioPreferences, DEFAULT_MIX } from "../src/game/preferences.ts";

test("fresh mix, old switches and a second launch preserve the intended levels", () => {
  assert.deepEqual(audioPreferences({}).mix, DEFAULT_MIX);
  const old = audioPreferences({ ambient: false, fx: true, sound: true });
  assert.deepEqual(old.mix, [0.86, 0, 0]);
  assert.deepEqual(audioPreferences(old), old);
  const custom = audioPreferences({ fx: false, ambient: false, sound: false, mix: [0.1, 0.4, 0] });
  assert.deepEqual(custom.mix, [0.1, 0.4, 0]);
  assert.equal(custom.sound, false);
  assert.deepEqual(audioPreferences({ fx: false }).mix, [0, 0.57, 0.72]);
});

test("a corrupt channel never silences unrelated channels", () => {
  assert.deepEqual(audioPreferences({ mix: [-1, NaN, 2], profile: 77 }).mix, [0, 0.57, 1]);
  assert.deepEqual(audioPreferences({ mix: [null, 0] }).mix, [0.86, 0, 0.72]);
  assert.equal(audioPreferences({ profile: "0" }).profile, 0);
});
