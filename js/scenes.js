// Original stage-scale geometries shared by the flat canvas and WebGL view.
const TechnoScenes = (function () {
  const turn = Math.PI * 2;
  const ribSection = Array.from({ length: 57 }, (_, i) => {
    const a = i * turn / 56;
    const x = Math.cos(a);
    const y = Math.sin(a);
    return [x, y, Math.sign(x) * Math.pow(Math.abs(x), 0.49), Math.sign(y) * Math.pow(Math.abs(y), 0.49)];
  });
  const chips = Array.from({ length: 720 }, (_, i) => {
    const noise = (seed) => {
      const number = Math.sin((i + 1) * seed) * 43758.5453;
      return number - Math.floor(number);
    };
    return [noise(12.9898), noise(78.233), noise(41.7123), noise(54.095)];
  });

  function energies(audio) {
    const d = audio.view || audio.detail || {};
    const over = audio.overflow || {};
    const spill = Math.max(over.sub || 0, over.bass || 0, over.kickBody || 0);
    return {
      bass: Math.max(d.sub || 0, d.kickBody || 0, d.bass || 0),
      mids: ((d.lowMid || 0) + (d.highMid || 0)) * 0.5,
      highs: Math.max(d.presence || 0, d.air || 0),
      kick: audio.kick || 0,
      click: audio.click || 0,
      spill: spill / (1 + spill),
      change: 0,
    };
  }

  function pulseAt(pulses, position, width) {
    let strength = 0;
    for (const { age, life } of pulses) {
      const progress = age / life;
      const distance = (position - progress) / width;
      strength = Math.max(strength, Math.exp(-distance * distance) * (1 - progress * 0.78));
    }
    return strength;
  }

  function tunnel(style, e, phase, path) {
    const steps = 18;
    const progress = (phase.low * 0.65) % 1;
    const squared = style.lowForm === "block" || style.lowForm === "die";
    const ribs = Array.from({ length: steps }, (_, i) => {
      const t = (i + progress) / steps;
      const z = 1.55 - t * 8.4;
      const wave = pulseAt(phase.shocks, 1 - t, 0.14);
      const arch = 0.69 + t * 0.16 + e.bass * 0.21 + wave * 0.16 + e.spill * 0.14;
      const bend = Math.sin(t * 5 - phase.mid * 0.38) * (0.13 + e.mids * 0.11);
      const tilt = Math.sin(t * 3.9 + phase.low * 0.21) * (0.18 + e.mids * 0.20);
      const cos = Math.cos(tilt);
      const sin = Math.sin(tilt);
      const glow = Math.max(wave, e.kick * 0.55 * (1 - t));
      const points = ribSection.map(([circleX, circleY, squareX, squareY]) => {
        const x = (squared ? squareX : circleX) * arch * 1.42;
        const y = (squared ? squareY : circleY) * arch * 0.83;
        return [x * cos - y * sin + bend, x * sin + y * cos, z];
      });
      const fade = Math.min(1, (1 - t) * 6, t * 12);
      path(points, i % 4 === 1 ? style.highHue : style.lowHue,
        Math.min(1, fade * (0.25 + glow * 0.69 + e.change * 0.16)), 0.9 + glow * 1.2);
      return points;
    });
    for (const corner of [4, 10, 18, 24, 32, 38, 46, 52]) {
      path(ribs.map(rib => rib[corner]), style.midHue, 0.16 + e.highs * 0.23, 0.72);
    }
  }

  function current(style, e, phase, path) {
    const count = 24;
    const harmonic = { orbit: 2.5, spiro: 5.2, polygon: 4.4, pendulum: 3.1 }[style.midForm] || 3.7;
    for (let row = 0; row < count; row++) {
      const band = row / (count - 1);
      const wave = pulseAt(phase.shocks, Math.abs(band - 0.5) * 2, 0.17);
      const y = (band - 0.5) * (1.55 + e.kick * 0.33 + e.spill * 0.31);
      const z = (band - 0.5) * 1.28;
      const points = [];
      for (let i = 0; i <= 76; i++) {
        const x = (i / 76 - 0.5) * 4.2;
        const envelope = Math.exp(-x * x * 0.92);
        const fold = Math.sin(x * harmonic - phase.mid * 0.70 + band * 5.2) * (0.13 + e.bass * 0.36 + wave * 0.21);
        const texture = Math.sin(x * (8 + e.mids * 8) + phase.air * 0.32 + band * 10) * (0.018 + e.highs * 0.082 + e.click * 0.036);
        points.push([x, y + (fold + texture) * envelope + x * 0.28, z + envelope * Math.cos(band * 6.4 + x) * 0.23]);
      }
      const accent = row % 7 === 3;
      const hue = accent ? style.highHue : style.lowHue + (style.midHue - style.lowHue) * band;
      path(points, hue, Math.min(1, (accent ? 0.53 : 0.26) + wave * 0.40 + e.change * 0.13), accent ? 1.24 : 0.8 + wave * 0.6);
    }
  }

  function field(style, e, phase, path, dots) {
    const layers = [[], [], [], []];
    const count = Math.round(600 * Math.min(1.2, style.density || 1));
    const arms = style.highForm === "shards" ? 5 : style.highForm === "rain" ? 2 : 3;
    const waves = Array.from({ length: 24 }, (_, i) => pulseAt(phase.shocks, i / 23, 0.16));
    for (let i = 0; i < count; i++) {
      const [u, v, w, q] = chips[i];
      const orbit = Math.sqrt(u);
      const coil = (i % arms) * turn / arms;
      const wave = waves[Math.round(orbit * 23)];
      const radius = (0.21 + orbit * 0.91) * (1 + e.bass * 0.28 + e.kick * 0.23 + e.spill * 0.16) + wave * 0.18;
      const angle = coil + orbit * 4.1 + phase.mid * (0.19 + orbit * 0.15) + (v - 0.5) * (0.88 + e.mids * 1.1);
      const plane = Math.sin(angle * 2 + phase.low * 0.38);
      const x = Math.cos(angle) * radius * 1.4;
      const y = Math.sin(angle) * radius * 0.77 + plane * 0.13 + (w - 0.5) * 0.29;
      const z = Math.sin(angle) * radius * 0.48 + (q - 0.5) * (0.48 + e.highs * 0.35 + wave * 0.4);
      layers[i % 4].push([x, y + x * 0.23, z]);
    }
    const hues = [style.lowHue, style.midHue, style.highHue, style.lowHue + 18];
    for (let i = 0; i < layers.length; i++) {
      dots(layers[i], hues[i], 0.27 + i * 0.09 + e.highs * 0.22, i === 2 ? 2.8 + e.click : 1.65 + e.kick * 0.9);
    }
    for (let j = 0; j < 3; j++) {
      const edge = [];
      const wave = pulseAt(phase.shocks, 0.22 + j * 0.26, 0.18);
      for (let i = 0; i <= 32; i++) {
        const angle = i / 32 * 1.9 + phase.low * 0.29 + j * turn / 3;
        const rad = 0.83 + e.bass * 0.22 + wave * 0.19;
        const x = Math.cos(angle) * rad * 1.38;
        edge.push([x, Math.sin(angle) * rad * 0.78 + x * 0.23, Math.sin(angle) * rad * 0.52]);
      }
      path(edge, j === 1 ? style.highHue : style.midHue, 0.17 + e.kick * 0.33 + wave * 0.42, 0.72);
    }
  }

  function rotor(style, e, phase, path) {
    const blades = 12;
    for (let i = 0; i < blades; i++) {
      const origin = i * turn / blades;
      const teeth = [];
      const insides = [];
      const wave = pulseAt(phase.shocks, i / blades, 0.16);
      for (let j = 0; j <= 34; j++) {
        const p = j / 34;
        const angle = origin + p * (1.2 + e.mids * 0.6) - phase.mid * 0.62;
        const radius = 0.28 + p * (0.69 + e.bass * 0.31 + e.spill * 0.27) + wave * 0.16;
        const tilt = Math.sin(p * 5.2 - phase.low) * (0.12 + e.kick * 0.24);
        const x = Math.cos(angle) * radius * 1.09;
        const y = Math.sin(angle) * radius;
        teeth.push([x, y, tilt]);
        insides.push([x * 0.91, y * 0.91, tilt + 0.06 + p * 0.16]);
      }
      const accent = i % 3 === 0;
      path(teeth, accent ? style.highHue : style.lowHue, 0.32 + wave * 0.43 + e.click * 0.18, 1 + wave * 0.9);
      path(insides, style.midHue, 0.16 + e.highs * 0.36, 0.8);
      path([teeth.at(-1), insides.at(-1)], style.highHue, 0.4 + e.highs * 0.45, 1.1);
    }
  }

  function grid(style, e, phase, path) {
    const lines = 22;
    const steps = 36;
    const surface = Array.from({ length: lines }, (_, column) => {
      const x = (column / (lines - 1) - 0.5) * 3.66;
      const strip = [];
      for (let i = 0; i <= steps; i++) {
        const z = 1.12 - i / steps * 5.2;
        const ridge = Math.hypot(x * 0.8, (z + 0.65) * 0.7);
        const wave = pulseAt(phase.shocks, ridge * 0.38, 0.14);
        const height = Math.sin(x * 3.5 + phase.mid * 0.68 + z * 2.6) * (0.08 + e.mids * 0.27)
          + Math.cos(z * 2.3 - phase.air * 0.12) * (0.06 + e.highs * 0.14);
        strip.push([x, -0.39 + height * Math.min(1, ridge) + wave * (0.34 + e.bass * 0.23) + z * 0.15, z]);
      }
      path(strip, column % 6 === 2 ? style.highHue : style.lowHue, 0.25 + e.mids * 0.21 + e.click * 0.13, 0.83);
      return strip;
    });
    for (let i = 0; i <= steps; i += 2) {
      const near = 1 - i / steps;
      path(surface.map(strip => strip[i]), style.midHue + near * 29, 0.20 + near * 0.39 + e.kick * 0.2, 0.65 + near * 0.62);
    }
  }

  function prism(style, e, phase, path) {
    for (let arm = 0; arm < 3; arm++) {
      const axis = arm * turn / 3 + phase.mid * 0.26 + Math.PI / 2;
      let previous = null;
      for (let i = 0; i < 12; i++) {
        const p = i / 11;
        const wave = pulseAt(phase.shocks, p, 0.15);
        const travel = p * (0.95 + e.bass * 0.44 + e.spill * 0.19) + wave * 0.12;
        const width = 0.10 + p * 0.18 + e.kick * 0.13 + e.mids * 0.13;
        const loop = Array.from({ length: 4 }, (_, j) => {
          const angle = axis + (j % 3) * turn / 3 + p * 0.91 + Math.sin(phase.air * 0.18) * 0.21;
          return [Math.cos(axis) * travel + Math.cos(angle) * width,
            Math.sin(axis) * travel + Math.sin(angle) * width,
            Math.sin(angle) * width * 0.7 + Math.cos(p * 3.1 + phase.low) * 0.31];
        });
        const hue = arm === 0 ? style.highHue : arm === 1 ? style.lowHue : style.midHue;
        path(loop, hue, 0.29 + wave * 0.54 + e.highs * 0.12, 0.8 + wave * 1.1);
        if (previous && i % 2 === 0) {
          for (let j = 0; j < 3; j++) path([previous[j], loop[j]], hue, 0.24 + e.click * 0.49, 0.65);
        }
        previous = loop;
      }
    }
  }

  function vault(style, e, phase, path) {
    const count = 16;
    const arch = [[1, -0.68], [1, 0.36], [0.72, 0.92], [0.32, 1.16],
      [-0.32, 1.16], [-0.72, 0.92], [-1, 0.36], [-1, -0.68]];
    const offset = phase.low * 0.98 % 1;
    const reach = Math.max(1.15, phase.aspect * 0.90);
    const ribs = [];
    for (let i = 0; i < count; i++) {
      const depth = (i + offset) / count;
      const z = -8.2 + depth * 10;
      const wave = pulseAt(phase.shocks, depth, 0.11);
      const drift = Math.sin(depth * 4.5 - phase.mid * 0.48) * (0.19 + e.mids * 0.22);
      const span = reach * (0.84 + wave * 0.14 + e.bass * 0.14 + e.spill * 0.13);
      const gate = arch.map(([x, y]) => [drift + x * span, y * (0.83 + e.bass * 0.17 + wave * 0.14), z]);
      ribs.push(gate);
      const fade = Math.min(depth * 8, (1 - depth) * 12, 1);
      path(gate, i % 4 === 0 ? style.highHue : style.lowHue,
        Math.min(1, fade * (0.27 + 0.28 * depth + 0.54 * wave + e.change * 0.10)), 0.80 + wave * 0.88);
      if (i % 2 === 0) {
        path(gate.map(([x, y, z]) => [x * 0.95, y * 0.94, z - 0.055]), style.midHue,
          fade * (0.14 + e.highs * 0.29 + wave * 0.34), 0.65);
      }
    }
    for (let i = 0; i < arch.length; i++) {
      path(ribs.map(rib => rib[i]), i === 0 || i === 7 ? style.highHue : style.midHue, 0.20 + e.highs * 0.31, 0.73);
    }
    // The paired floor lines keep the vanishing point visible between kicks.
    for (const side of [-1, 1]) {
      for (const spread of [0.15, 0.34, 0.61]) {
        path(ribs.map((rib) => [side * reach * spread + (rib[0][0] + rib[7][0]) * 0.5, -0.69, rib[0][2]]),
          style.midHue, 0.20 + e.mids * 0.26, 0.62);
      }
    }
  }

  function aperture(style, e, phase, path) {
    const count = 13;
    const swell = 1 + e.bass * 0.19 + e.spill * 0.16;
    for (let ring = 0; ring < count; ring++) {
      const band = ring / (count - 1);
      const wave = pulseAt(phase.shocks, band, 0.13);
      const radius = (0.33 + band * 0.95) * swell + wave * 0.13;
      const curl = phase.mid * (0.28 - band * 0.13) + band * 3.8;
      const points = [];
      for (let i = 0; i <= 72; i++) {
        const angle = i * turn / 72;
        const ripple = 1 + Math.cos(angle * 6 + curl) * (0.025 + band * 0.065 + wave * 0.055);
        points.push([Math.cos(angle) * radius * ripple, Math.sin(angle) * radius * ripple,
          -0.4 + band * 1.18 + Math.cos(angle * 3 - curl) * (0.075 + e.mids * 0.19)]);
      }
      path(points, ring % 5 === 0 ? style.highHue : style.lowHue + band * 29,
        Math.min(0.96, 0.21 + (1 - band) * 0.30 + wave * 0.52 + e.change * 0.13), 0.84 + wave * 1.05);
    }
    const rays = 96;
    const spread = 1 + Math.max(0, phase.aspect - 1.65) * 0.28;
    for (let i = 0; i < rays; i++) {
      const [u, v, w] = chips[i];
      const angle = i * turn / rays + phase.low * 0.20 + u * 0.08;
      const offset = (v + phase.air * 0.036) % 1;
      const wave = pulseAt(phase.shocks, offset, 0.19);
      const a = (0.57 + offset * 1.38) * swell;
      const b = a + 0.06 + w * 0.24 + wave * 0.36 + e.click * 0.24;
      const shape = (radius, bend, z) => [Math.cos(angle + bend) * radius * spread, Math.sin(angle + bend) * radius, z];
      path([shape(a, 0, -0.13), shape((a + b) / 2, 0.045, -0.06), shape(b, 0.08, 0.02)],
        i % 7 === 0 ? style.highHue : style.midHue, Math.min(1, 0.21 + wave * 0.51 + e.highs * w * 0.31), 0.69);
    }
  }

  function canopy(style, e, phase, path, dots) {
    const span = Math.max(1.3, phase.aspect * 1.24);
    const colours = [style.midHue, style.lowHue, style.highHue];
    for (let layer = 0; layer < colours.length; layer++) {
      const columns = [];
      const grains = [];
      for (let i = 0; i <= 60; i++) {
        const t = i / 60;
        const x = (2 * t - 1) * span;
        const wave = pulseAt(phase.shocks, Math.abs(t - 0.5) * 2, 0.14);
        const s = x * (1.3 + e.mids * 0.45) - phase.mid * 0.94 + layer * 1.05;
        const depth = Math.sin(s * 1.23) * 0.37 - layer * 1.02;
        const crest = 0.35 + layer * 0.15 + Math.sin(s) * (0.23 + e.mids * 0.13) + Math.cos(s * 1.9) * 0.10;
        const fall = 0.47 + 0.13 * Math.sin(s * 1.73) + e.bass * 0.27 + e.spill * 0.25 + wave * 0.34;
        const column = [[x, crest, depth], [x + 0.025, crest - fall * 0.38, depth + 0.09],
          [x + 0.055, crest - fall * 0.74, depth + 0.16], [x + 0.08, crest - fall, depth + 0.21]];
        columns.push(column);
        path(column, colours[layer], 0.10 + wave * 0.25 + e.highs * 0.18, 0.63 + wave * 0.3);
        if (i % 3 === 0) grains.push(column[3]);
      }
      for (let edge = 0; edge < 4; edge++) {
        path(columns.map(column => column[edge]), colours[layer], (0.62 - edge * 0.105) * (1 - layer * 0.11), 0.96 - edge * 0.12);
      }
      if (e.click > 0.12 || e.highs > 0.18) dots(grains, style.highHue, 0.23 + e.click * 0.55, 1.5 + e.highs);
    }
  }

  const immersive = { vault, aperture, canopy };
  const geometries = { tunnel, current, field, rotor, grid, prism, ...immersive };

  function isImmersive(scene) {
    return Object.hasOwn(immersive, scene);
  }

  function compose(style, audio, phase, path, dots, frame) {
    if (!Object.hasOwn(geometries, style.scene)) return;
    const geometry = geometries[style.scene];
    const e = energies(audio);
    e.change = style.drop ? Math.min(1, (audio.dropPulse || 0) * 1.8) : 0;
    const signal = { ...phase, shocks: phase.shocks || [], aspect: phase.aspect || 16 / 9 };
    geometry(style, e, signal, path, dots);
    if (e.click > 0.1 || e.highs > 0.16) {
      const sparks = [];
      for (let i = 0; i < 36; i++) {
        const [u, v, w] = chips[i];
        const angle = u * turn + phase.air * 0.17;
        const radius = 0.38 + v * 1.25 + e.click * w * 0.20;
        sparks.push([Math.cos(angle) * radius, Math.sin(angle) * radius * 0.8, (w - 0.5) * 1.55]);
      }
      dots(sparks, style.highHue, 0.15 + e.click * 0.70 + e.highs * 0.15, 1.6 + e.click * 2.4);
    }
    if (!frame || e.bass < 0.045) return;
    const size = isImmersive(style.scene) ? 0.72 : 1;
    const reach = (0.12 + e.bass * 0.12 + e.kick * 0.13 + e.spill * 0.08) * size;
    const alpha = Math.min(0.90, 0.22 + 0.46 * e.bass + e.kick * 0.2);
    const pair = morphPair(style.lowForm, phase.morphEvery, audio.beatCount || 0, audio.beatPhase || 0);
    if (pair.blend < 1) frame(pair.from, reach, phase.mid * 0.8, style.lowHue, alpha * (1 - pair.blend));
    if (pair.blend > 0) frame(pair.to, reach, phase.mid * 0.8, style.lowHue, alpha * pair.blend);
  }

  function paint(ctx, style, audio, phase, width, height, dpr, zoom = 1) {
    const wide = isImmersive(style.scene);
    const unit = Math.max(1, (wide ? height * 0.50 : Math.min(width, height) * 0.47) * zoom);
    const centreX = width * 0.5;
    const centreY = height * 0.48;
    const saturation = style.sat;
    const project = ([x, y, z]) => {
      const size = unit / (1 - 0.23 * z);
      return [centreX + x * size, centreY - y * size, size / unit];
    };
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const aura = ctx.createRadialGradient(centreX, centreY, height * 0.02, centreX, centreY, width * 0.56);
    aura.addColorStop(0, "hsla(" + style.midHue + "," + saturation + "%,28%,0.17)");
    aura.addColorStop(1, "hsla(" + style.midHue + "," + saturation + "%,8%,0)");
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, width, height);
    function trace(points, hue, alpha, lineWidth) {
      ctx.beginPath();
      points.forEach((point, i) => {
        const [x, y] = project(point);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.lineWidth = (lineWidth + 2.8) * dpr;
      ctx.strokeStyle = "hsla(" + hue + "," + saturation + "%,56%," + alpha * 0.085 + ")";
      ctx.stroke();
      ctx.lineWidth = lineWidth * dpr;
      ctx.strokeStyle = "hsla(" + hue + "," + saturation + "%,73%," + alpha + ")";
      ctx.stroke();
    }
    function scatter(points, hue, alpha, size) {
      ctx.fillStyle = "hsla(" + hue + "," + saturation + "%,76%," + alpha + ")";
      ctx.beginPath();
      for (const point of points) {
        const [x, y, depth] = project(point);
        const radius = size * 0.59 * depth * dpr;
        ctx.moveTo(x + radius, y);
        ctx.arc(x, y, radius, 0, turn);
      }
      ctx.fill();
    }
    function wireframe(id, reach, spin, hue, alpha) {
      ctx.beginPath();
      forEachFrameEdge(id, reach, spin, (a, b) => {
        const [x, y] = project(a);
        const [x1, y1] = project(b);
        ctx.moveTo(x, y);
        ctx.lineTo(x1, y1);
      });
      ctx.lineWidth = dpr;
      ctx.strokeStyle = "hsla(" + hue + "," + saturation + "%,83%," + alpha + ")";
      ctx.stroke();
    }
    compose(style, audio, { ...phase, aspect: width / Math.max(1, height) }, trace, scatter, wireframe);
    ctx.restore();
  }

  function thumbnail(canvas, style) {
    canvas.width = 180;
    canvas.height = 96;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "rgb(" + style.bg.join(",") + ")";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const sample = {
      view: { bass: 0.53, kickBody: 0.68, lowMid: 0.61, highMid: 0.55, air: 0.68 },
      kick: 0.47,
      click: 0.34,
    };
    paint(ctx, style, sample, { low: 1.6, mid: 2.8, air: 2, shocks: [{ age: 0.14, life: 0.4 }] }, 180, 96, 0.75);
  }

  return { compose, paint, thumbnail, isImmersive };
})();
