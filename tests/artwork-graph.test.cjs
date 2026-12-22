const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../js/artwork-graph.js"), "utf8");
const graph = vm.runInNewContext(source + "\nTechnoArtworkGraph");

function alphaMask(size, heightScale, cutouts) {
  const pixels = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size - 0.5;
      const v = y / size - 0.5;
      const inside = Math.hypot(u / 0.31, v / heightScale) < 1;
      const hole = cutouts.some(([hx, hy, rx, ry]) => Math.hypot((u - hx) / rx, (v - hy) / ry) < 1);
      pixels[(y * size + x) * 4 + 3] = inside && !hole ? 255 : 0;
    }
  }
  return pixels;
}

test("artwork contours follow the source shape and keep only large openings", () => {
  const size = 128;
  const openings = [[-0.12, 0, 0.082, 0.051], [0.12, 0, 0.082, 0.051], [0, -0.16, 0.022, 0.018]];
  const mask = graph.fromAlpha(alphaMask(size, 0.36, openings), size, size);
  const short = graph.fromAlpha(alphaMask(size, 0.22, []), size, size);
  assert.equal(mask.openings.length, 2);
  assert.equal(short.openings.length, 0);
  const bottom = contour => Math.max(...contour.outline.points.map(([, y]) => y));
  assert.ok(bottom(mask) > bottom(short) + 0.23);
  assert.equal(graph.fromAlpha(new Uint8ClampedArray(8 * 8 * 4), 8, 8), null);
});

test("bass, midrange, and treble each drive geometry around the same source", () => {
  const size = 128;
  const mask = graph.fromAlpha(alphaMask(size, 0.36, [[-0.12, 0, 0.08, 0.06]]), size, size);
  const style = { lowHue: 130, midHue: 170, highHue: 230 };
  const draw = (audio, shocks = []) => {
    const paths = [];
    graph.render(mask, audio, { shocks }, style, (...args) => paths.push(args));
    return paths;
  };
  const quiet = draw({});
  const bass = draw({ view: { bass: 0.9 } }, [{ age: 0.15, life: 0.65 }]);
  const mids = draw({ view: { lowMid: 0.8, highMid: 0.5 } });
  const treble = draw({ view: { air: 0.9 } });

  assert.equal(quiet.length, 3);
  assert.equal(bass.length, 4);
  assert.notDeepEqual(bass[0][0], quiet[0][0]);
  assert.equal(mids.length, 4);
  assert.ok(treble.length > mids.length);
  assert.deepEqual(treble[0][0], quiet[0][0]);
  assert.ok(treble.slice(3).every(([vertices]) => vertices.length === 2));
});
