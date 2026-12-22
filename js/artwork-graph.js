// Trace the alpha mask once. Rendering reuses the contours and responds to live audio.
const TechnoArtworkGraph = (function () {
  const pairs = [
    [], [[3, 0]], [[0, 1]], [[3, 1]], [[1, 2]], [[3, 0], [1, 2]], [[0, 2]], [[3, 2]],
    [[2, 3]], [[2, 0]], [[0, 1], [2, 3]], [[2, 1]], [[1, 3]], [[1, 0]], [[0, 3]], [],
  ];
  const edgeX = [1, 2, 1, 0];
  const edgeY = [0, 1, 2, 1];
  const turn = Math.PI * 2;

  function fromAlpha(rgba, width, height) {
    const stride = width * 2 + 3;
    const links = new Map();
    function connect(from, to) {
      if (!links.has(from)) links.set(from, []);
      links.get(from).push(to);
    }
    function filled(x, y) {
      return x >= 0 && x < width && y >= 0 && y < height && rgba[(y * width + x) * 4 + 3] >= 105;
    }
    for (let y = -1; y < height; y++) {
      for (let x = -1; x < width; x++) {
        const pattern = Number(filled(x, y)) | Number(filled(x + 1, y)) << 1 |
          Number(filled(x + 1, y + 1)) << 2 | Number(filled(x, y + 1)) << 3;
        for (const [a, b] of pairs[pattern]) {
          const left = (x + 1) * 2;
          const top = (y + 1) * 2;
          const from = (top + edgeY[a]) * stride + left + edgeX[a];
          const to = (top + edgeY[b]) * stride + left + edgeX[b];
          connect(from, to);
          connect(to, from);
        }
      }
    }
    const visited = new Set();
    const loops = [];
    for (const origin of links.keys()) {
      if (visited.has(origin)) continue;
      let at = origin;
      let previous = -1;
      const points = [];
      while (!visited.has(at)) {
        visited.add(at);
        const x = at % stride;
        const y = Math.floor(at / stride);
        points.push([(x - 1) / width - 1, (y - 1) / height - 1]);
        const [a, b] = links.get(at);
        const next = a === previous ? b : a;
        previous = at;
        at = next;
      }
      if (at !== origin || points.length < 10) continue;
      let area = 0;
      points.forEach(([x, y], i) => {
        const [nx, ny] = points[(i + 1) % points.length];
        area += x * ny - nx * y;
      });
      loops.push({ points, area: Math.abs(area) * 0.5 });
    }
    loops.sort((a, b) => b.area - a.area);
    const outer = loops[0];
    if (!outer || outer.area < 0.035) return null;

    // Use the largest enclosed openings. Small lettering and texture stay in the artwork.
    const openings = loops.filter(({ area, points }) => area > outer.area * 0.016 &&
      area < outer.area * 0.26 && inside(points[0], outer.points)).slice(0, 4);
    return {
      outline: resample(outer.points, 128),
      openings: openings.map(loop => resample(loop.points, 38)),
    };
  }

  function inside([x, y], points) {
    let result = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [a, b] = points[i];
      const [c, d] = points[j];
      if ((b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a) result = !result;
    }
    return result;
  }

  function resample(points, count) {
    const length = [0];
    let x = 0;
    let y = 0;
    points.forEach(([a, b], i) => {
      const [c, d] = points[(i + 1) % points.length];
      length.push(length[i] + Math.hypot(c - a, d - b));
      x += a;
      y += b;
    });
    let segment = 0;
    const samples = Array.from({ length: count }, (_, i) => {
      const distance = i * length.at(-1) / count;
      while (length[segment + 1] < distance) segment++;
      const t = (distance - length[segment]) / (length[segment + 1] - length[segment]);
      const [a, b] = points[segment];
      const [c, d] = points[(segment + 1) % points.length];
      return [a + (c - a) * t, b + (d - b) * t];
    });
    const smooth = samples.map(([a, b], i) => {
      const before = samples[(i + count - 1) % count];
      const after = samples[(i + 1) % count];
      return [(before[0] + a * 2 + after[0]) * 0.25, (before[1] + b * 2 + after[1]) * 0.25];
    });
    return { points: smooth, x: x / points.length, y: y / points.length };
  }

  function prepare(source) {
    if (!source.width || !source.height) return null;
    const canvas = document.createElement("canvas");
    const scale = Math.min(128 / Math.max(source.width, source.height), 1);
    const width = canvas.width = Math.max(1, Math.round(source.width * scale));
    const height = canvas.height = Math.max(1, Math.round(source.height * scale));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(source, 0, 0, width, height);
    return fromAlpha(ctx.getImageData(0, 0, width, height).data, width, height);
  }

  function render(graph, audio, phase, style, line) {
    const bands = audio.view || audio.detail || {};
    const bass = Math.max(bands.sub || 0, bands.kickBody || 0, bands.bass || 0);
    const mids = ((bands.lowMid || 0) + (bands.highMid || 0)) * 0.5;
    const treble = Math.max(bands.presence || 0, bands.air || 0, audio.click || 0);
    const kick = audio.kick || 0;
    const low = phase.low || 0;
    const mid = phase.mid || 0;
    const air = phase.air || 0;

    function loop(contour, scale, wave, spin, hue, alpha, width, depth) {
      const points = contour.points.map(([x, y], i) => {
        const spread = scale + Math.sin(i * turn * 4 / contour.points.length - spin) * wave;
        return [contour.x + (x - contour.x) * spread, contour.y + (y - contour.y) * spread];
      });
      points.push(points[0]);
      line(points, hue, alpha, width, depth);
    }

    loop(graph.outline, 1.07 + bass * 0.13, 0.024 + mids * 0.05, mid * 2.8,
      style.lowHue, 0.52 + bass * 0.28, 0.8 + kick * 0.56, 0);
    loop(graph.outline, 1.23 + bass * 0.26, 0.04 + mids * 0.10, -mid * 1.8,
      style.midHue, 0.26 + mids * 0.38, 0.75, 0.08);
    loop(graph.outline, 1.44 + bass * 0.34, 0.065 + mids * 0.12, mid * 1.35,
      style.highHue, 0.13 + bass * 0.25, 0.65, 0.16);

    for (const { age, life } of phase.shocks || []) {
      const p = Math.min(1, age / life);
      loop(graph.outline, 1.07 + p * 1.45 + bass * 0.13, 0.033 + p * 0.05, low * 4,
        style.lowHue + p * 38, (1 - p) * 0.83, 1.12, 0.20 * p);
    }

    if (mids > 0.075) {
      graph.openings.forEach((contour, i) => {
        loop(contour, 0.80 + mids * 0.13, 0.022 + mids * 0.07, mid * 3 + i,
          style.midHue, 0.14 + mids * 0.45, 0.65 + mids * 0.55, 0);
      });
    }
    if (treble < 0.12) return;
    const { points, x, y } = graph.outline;
    const step = Math.floor(air * 5) % 8;
    for (let i = step; i < points.length; i += 8) {
      const [a, b] = points[i];
      const ray = (scale) => [x + (a - x) * scale, y + (b - y) * scale];
      const start = 1.34 + bass * 0.26 + 0.12 * Math.sin(i * 2.1 - air);
      line([ray(start), ray(start + 0.07 + treble * 0.24)], style.highHue, treble * 0.75, 0.78, 0.12);
    }
  }

  return { fromAlpha, prepare, render };
})();
