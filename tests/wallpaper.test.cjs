const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");

function makeWallpaper() {
  const scripts = ["audio", "style", "wallpaper"].map(name =>
    readFileSync(join(__dirname, "../js", name + ".js"), "utf8")
  );
  return vm.runInNewContext(scripts.join("\n") + "\nTechnoWallpaper");
}

test("menu controls apply without an open Studio and preserve manual shapes", () => {
  const wallpaper = makeWallpaper();
  const original = wallpaper.create("ring");
  assert.equal(original.appearance.lowForm, "ring");
  let settings = wallpaper.edit(original, "preset", "industrial");
  assert.equal(settings.baseStyle.id, "industrial");
  settings = wallpaper.edit(settings, "lowForm", "star");
  settings = wallpaper.edit(settings, "low", 3);
  settings = wallpaper.edit(settings, "zoom", 1.5);
  settings = wallpaper.edit(settings, "orbit", null);
  settings = wallpaper.edit(settings, "morphEvery", 4);
  assert.equal(settings.mode, "phrase");
  assert.equal(settings.appearance.selectedFrame, "star");
  assert.equal(settings.appearance.lowForm, "star");
  assert.equal(settings.appearance.sensitivity.low, 3);
  assert.equal(settings.appearance.zoom, 1.5);
  assert.equal(settings.appearance.orbit, false);
  assert.equal(settings.appearance.morphEvery, 4);
  assert.equal(original.appearance.sensitivity.low, 1);
});

test("native microphone runs the shared transition detector and resets when stopped", () => {
  const wallpaper = makeWallpaper();
  const settings = wallpaper.create("ring");
  let frame;
  for (let i = 0; i < 36; i++) frame = wallpaper.step(settings, [0.04, 0.25, 0.13, 0], 1 / 30);
  assert.equal(frame.appearance.lowForm, "ring");
  for (let i = 0; i < 24; i++) frame = wallpaper.step(settings, [0.78, 0.25, 0.13, 0.8], 1 / 30);
  assert.equal(frame.appearance.lowHue, 336);
  assert.equal(frame.appearance.lowForm, "star");
  assert.equal(frame.appearance.selectedFrame, "ring");
  assert.equal(wallpaper.step(settings, null, 1 / 30), null);
  assert.equal(wallpaper.step(settings, [0.04, 0.25, 0.13, 0], 1 / 30).appearance.lowForm, "ring");
});
