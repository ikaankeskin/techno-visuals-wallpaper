const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const context = vm.createContext({});
for (const file of ["style.js", "audio.js", "wallpaper.js", "scenes.js", "view3d.js"]) {
  vm.runInContext(readFileSync(join(__dirname, "..", "js", file), "utf8"), context);
}
const { TechnoScenes, TechnoStyle, TechnoWallpaper, TechnoView } = vm.runInContext(
  "({TechnoScenes, TechnoStyle, TechnoWallpaper, TechnoView})", context
);
const immersiveIds = ["vault-run", "black-aperture", "aurora-canopy"];
const ids = [...immersiveIds, "pressure-tunnel", "copper-current", "ion-field", "phase-rotor", "seismic-grid", "prism-relay"];
const phase = { low: 1.7, mid: 2.3, air: 3.4 };

function audio(bass = 0, mid = 0, high = 0, kick = 0) {
  return { view: { bass, lowMid: mid, highMid: mid, air: high }, kick };
}

function geometry(style, sound, motion = phase) {
  const paths = [];
  const particles = [];
  const frames = [];
  TechnoScenes.compose(style, sound, motion, (...values) => paths.push(values), (...values) => particles.push(values), (...values) => frames.push(values));
  return { paths, particles, frames };
}

test("scene geometry survives preset selection, music transitions, and the wallpaper menu", () => {
  const settings = TechnoWallpaper.create("ellipse");
  const names = new Set();
  for (const id of ids) {
    const base = TechnoStyle.preset(id);
    names.add(base.scene);
    assert.equal(TechnoStyle.fromText(base.name).style.scene, base.scene);
    assert.equal(TechnoStyle.phraseOf(base, "motion", "chorus", 2).scene, base.scene);
    assert.equal(TechnoWallpaper.edit(settings, "preset", id).baseStyle.scene, base.scene);
  }
  assert.equal(names.size, ids.length);
});

test("the flat and WebGL scenes generate responsive, bounded geometry", () => {
  for (const id of ids) {
    const style = TechnoStyle.preset(id);
    const quiet = geometry(style, audio());
    const loud = geometry(style, audio(0.9, 0.6, 0.7, 0.94));
    assert.ok(loud.paths.length > 0, id);
    assert.notDeepEqual(quiet.paths[0][0], loud.paths[0][0], id);
    assert.equal(quiet.particles.length > 0, id === "ion-field");
    assert.ok(loud.particles.length > 0, id);
    assert.equal(loud.frames[0][0], style.lowForm, id);
    let vertexCount = 0;
    for (const [vertices, hue, opacity] of [...loud.paths, ...loud.particles]) {
      assert.ok(Number.isFinite(hue) && opacity >= 0 && opacity <= 1, id);
      for (const vertex of vertices) assert.ok(vertex.every(Number.isFinite), id);
      vertexCount += vertices.length;
    }
    assert.ok(vertexCount < 3000, id);
    const built = TechnoView.prototype._build(audio(0.8, 0.6), {
      style, dpr: 2, _detail: (sound) => sound.view, scenePhase: () => phase,
    }, 1 / 60);
    assert.ok(built.lines.length > 0 && built.lines.every(Number.isFinite), id);
    assert.ok(built.centre.length > 0 && built.centre.every(Number.isFinite), id);
  }
});

test("kick waves persist after onset and treble accents are independent of bass", () => {
  for (const id of ids) {
    const style = TechnoStyle.preset(id);
    const bass = audio(0.84);
    const resting = geometry(style, bass);
    const kickTail = geometry(style, bass, { ...phase, shocks: [{ age: 0.18, life: 0.4 }] });
    assert.notDeepEqual(kickTail.paths, resting.paths, id);
    const click = geometry(style, { ...bass, click: 0.8 });
    assert.ok(click.particles.length > resting.particles.length, id);
    assert.deepEqual(click.frames, resting.frames, id);
    const spilled = geometry(style, { ...bass, overflow: { bass: 2.75 } });
    assert.ok(spilled.frames[0][1] > resting.frames[0][1], id);
  }
});

test("immersive scenes keep moving, frame the viewport, and render across wide and tall displays", () => {
  for (const id of immersiveIds) {
    const style = TechnoStyle.preset(id);
    assert.equal(TechnoScenes.isImmersive(style.scene), true);
    const sound = audio(0.7, 0.6, 0.6);
    const start = geometry(style, sound, { ...phase, aspect: 1.78 });
    const later = geometry(style, sound, { low: 2.1, mid: 3.2, air: 5.3, aspect: 1.78 });
    assert.notDeepEqual(start.paths, later.paths, id);

    for (const aspect of [0.65, 1.78, 3.55]) {
      const { paths } = geometry(style, sound, { ...phase, aspect });
      const points = paths.flatMap(([vertices]) => vertices);
      const spread = Math.max(...points.map(([x, , z]) => Math.abs(x / (1 - 0.23 * z))));
      assert.ok(spread >= aspect * 0.7, id + " at aspect " + aspect);
    }
  }
});
