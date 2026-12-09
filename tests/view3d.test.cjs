const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");

const source = readFileSync(join(__dirname, "../js/view3d.js"), "utf8");
const { TechnoView, CENTRE_FRAMES, morphPair } = vm.runInNewContext(
  source + "\n({ TechnoView, CENTRE_FRAMES, morphPair })"
);

function build(form, audio = {}) {
  const view = Object.assign(Object.create(TechnoView.prototype), { morphEvery: audio.every || 0 });
  return view._build(audio, {
    style: { lowForm: form, lowHue: 196, sat: 75, highForm: "sunflower" },
    lowPhase: 0.28,
    shocks: [],
    _detail: () => ({ bass: 0.8, sub: 0.4 }),
    _bandOver: () => 0,
  }, 1 / 60);
}

test("all six bass forms use open lines within the fitting bounds", () => {
  for (const [form, segments] of Object.entries(CENTRE_FRAMES)) {
    const scene = build(form);
    assert.equal(scene.meshes.length, 0, form);
    assert.equal(scene.centre.length, segments.length * 14, form);
    for (let i = 0; i < scene.centre.length; i += 7) {
      const [x, y, z] = scene.centre.slice(i, i + 3);
      assert.ok(Math.hypot(x, y, z) <= 0.901, form);
      assert.ok(scene.centre[i + 6] > 0 && scene.centre[i + 6] <= 1, form);
    }
  }
  assert.equal(CENTRE_FRAMES.die.length, 30);
});

test("beat morph crossfades the outgoing and incoming frame", () => {
  const { from, to, blend } = morphPair("block", 2, 1, 0.5);
  assert.equal(from, "block");
  assert.equal(to, "ring");
  assert.equal(blend, 0.5);
  const scene = build("block", { every: 2, beatCount: 1, beatPhase: 0.5 });
  assert.equal(scene.centre.length, (CENTRE_FRAMES.block.length + CENTRE_FRAMES.ring.length) * 14);
  assert.ok(scene.centre[6] < build("block").centre[6]);
  assert.equal(build("block", { every: 2, beatCount: 2 }).centre.length, build("ring").centre.length);
});
