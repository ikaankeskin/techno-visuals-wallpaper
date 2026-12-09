// Perspective linework for the built-in Draw forms. Draw once and reuse the texture.
const TechnoGeometry = (function () {
  const TAU = Math.PI * 2;
  const forms = {
    torus: { label: "Chrome torus", words: /\b(torus|ring|halo|donut|doughnut)\b/ },
    crystal: { label: "Obsidian crystal", words: /\b(crystal|gem|prism|diamond|shard|obelisk)\b/ },
    tunnel: { label: "Steel tunnel", words: /\b(tunnel|portal|vortex|corridor)\b/ },
    sphere: { label: "Signal sphere", words: /\b(sphere|orb|planet|ball|globe)\b/ },
    flower: { label: "Metal rosette", words: /\b(flower|rose|rosette|petals)\b/ },
  };

  function create(text) {
    const prompt = text.trim().toLowerCase();
    const form = Object.keys(forms).find(key => forms[key].words.test(prompt));
    return {
      label: forms[form || "torus"].label,
      matched: !!form || !prompt,
      canvas: render(form || "torus"),
    };
  }

  function render(form) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 768;
    const ctx = canvas.getContext("2d");
    const center = canvas.width / 2;
    const shapes = [];

    function path(count, sample, weight) {
      shapes.push({ points: Array.from({ length: count }, (_, i) => sample(i / (count - 1))), weight });
    }
    function ring(radius, z, sides, offset, weight) {
      path(sides + 1, t => [radius * Math.cos(t * TAU + offset), radius * Math.sin(t * TAU + offset), z], weight);
    }

    if (form === "torus" || form === "flower") {
      const torus = form === "torus";
      function point(u, v) {
        const petals = torus ? 0 : 0.19 * Math.cos(u * 7);
        const tube = torus ? 0.27 : 0.17;
        const r = 0.73 + petals + tube * Math.cos(v);
        return [r * Math.cos(u), r * Math.sin(u), tube * Math.sin(v) + (torus ? 0 : 0.1 * Math.sin(u * 7))];
      }
      for (let i = 0; i < 9; i++) path(145, t => point(t * TAU, i * TAU / 9), i % 3 === 0 ? 1 : 0.48);
      for (let i = 0; i < (torus ? 42 : 35); i++) {
        path(33, t => point(i * TAU / (torus ? 42 : 35), t * TAU), i % 7 === 0 ? 0.72 : 0.36);
      }
    } else if (form === "sphere") {
      for (let i = 1; i < 15; i++) {
        const lat = i * Math.PI / 15;
        const r = 0.94 * Math.sin(lat);
        path(121, t => [r * Math.cos(t * TAU), 0.94 * Math.cos(lat), r * Math.sin(t * TAU)], i % 3 === 0 ? 0.9 : 0.42);
      }
      for (let i = 0; i < 15; i++) {
        const az = i * Math.PI / 15;
        path(97, t => [0.94 * Math.sin(t * TAU) * Math.cos(az), 0.94 * Math.cos(t * TAU), 0.94 * Math.sin(t * TAU) * Math.sin(az)], i % 3 === 0 ? 0.85 : 0.36);
      }
    } else if (form === "tunnel") {
      const count = 16;
      const offset = Math.PI / 8;
      for (let i = 0; i < count; i++) {
        ring(0.98 - i * 0.045, 0.78 - i * 0.1, 8, offset, i % 3 === 0 ? 0.95 : 0.47);
      }
      for (let i = 0; i < 8; i++) {
        const a = offset + i * TAU / 8;
        path(16, t => {
          const r = 0.98 - t * 0.675;
          return [r * Math.cos(a), r * Math.sin(a), 0.78 - t * 1.5];
        }, 0.88);
      }
    } else {
      const levels = [[0.07, -1.02], [0.48, -0.37], [0.55, 0.44], [0.08, 0.97]];
      const vertex = (j, a) => {
        const [radius, height] = levels[j];
        return [radius * Math.cos(a + j * 0.13), height, radius * Math.sin(a + j * 0.13)];
      };
      for (let j = 0; j < levels.length; j++) {
        path(7, t => vertex(j, t * TAU + Math.PI / 6), j === 1 || j === 2 ? 1 : 0.6);
      }
      for (let i = 0; i < 6; i++) {
        const a = Math.PI / 6 + i * TAU / 6;
        path(4, t => vertex(Math.round(t * 3), a), 1);
        for (let j = 0; j < 3; j++) path(2, t => t ? vertex(j + 1, a + TAU / 6) : vertex(j, a), 0.56);
        const lower = vertex(1, a);
        const upper = vertex(2, a + TAU / 6);
        const next = vertex(2, a);
        for (let j = 1; j < 6; j++) {
          const end = next.map((coordinate, k) => coordinate + (upper[k] - coordinate) * j / 6);
          path(2, t => t ? end : lower, 0.21);
        }
      }
    }

    const pitch = form === "torus" ? 0.79 : form === "flower" ? 0.43 : form === "tunnel" ? 0.19 : -0.25;
    const yaw = form === "tunnel" ? -0.24 : 0.32;
    const roll = form === "torus" ? -0.39 : 0.13;
    const sx = Math.sin(pitch), cx = Math.cos(pitch);
    const sy = Math.sin(yaw), cy = Math.cos(yaw);
    const sz = Math.sin(roll), cz = Math.cos(roll);
    function project([x, y, z]) {
      const yy = y * cx - z * sx;
      const zz = y * sx + z * cx;
      const xx = x * cy + zz * sy;
      const depth = zz * cy - x * sy;
      const scale = 0.88 / (1 - depth * 0.33);
      return [(xx * cz - yy * sz) * scale, (xx * sz + yy * cz) * scale, depth];
    }

    const paths = shapes.map(({ points, weight }) => {
      const projected = points.map(project);
      const depth = projected.reduce((sum, p) => sum + p[2], 0) / projected.length;
      return { points: projected, weight, depth };
    }).sort((a, b) => a.depth - b.depth);
    ctx.translate(center, center);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    for (const { points, weight, depth } of paths) {
      ctx.beginPath();
      for (let i = 0; i < points.length; i++) {
        const x = points[i][0] * center * 0.82;
        const y = points[i][1] * center * 0.82;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      const front = Math.max(0.15, Math.min(1, 0.65 + depth * 0.72));
      ctx.strokeStyle = "rgba(255,255,255," + (front * weight * 0.16) + ")";
      ctx.lineWidth = 5.5 * weight + 1.5;
      ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255," + (front * weight) + ")";
      ctx.lineWidth = 1.25 + weight * 1.55;
      ctx.stroke();
    }
    return canvas;
  }

  return { create };
})();
