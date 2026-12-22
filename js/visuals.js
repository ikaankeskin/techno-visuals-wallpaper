// Three separate layers: heavy low forms, a mid ribbon, and a fine high field.
class TechnoVisuals {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.spec = document.createElement("canvas");
    this.specCtx = this.spec.getContext("2d", { alpha: false });
    this.spec.width = 480;
    this.spec.height = 96;
    this.sparks = [];
    this.shocks = [];
    this.lowPhase = 0;
    this.midSpin = 0;
    this.airSpin = 0;
    this.kickArmed = true;
    this.dpr = 1;
    this.fileName = "";
    this.rain = [];
    this.style = TechnoStyle.preset("warehouse");
    this.use3d = false;
    this.showHud = true;
    this.view = null;
    this.drawnOn = false;
    this.drawnSource = null;
    this.drawnCanvas = null;
    this.drawnPalette = "";
    this.drawingSize = 0.55;
    this.drawnPhoto = false;
    this.drawnGraph = null;
    this.drawnGraphOn = false;
    this.drawnRev = 0;
    this.bandsOn = false;
    this.hearingPhase = 0;
    this.hud = document.createElement("canvas");
    this.hudCtx = this.hud.getContext("2d", { alpha: true });
    this.resize();
  }

  attachView(view) {
    this.view = view;
  }

  setStyle(style) {
    this.style = style;
    const bg = style.bg;
    document.body.style.background = "rgb(" + bg[0] + "," + bg[1] + "," + bg[2] + ")";
  }

  resize(scale = window.devicePixelRatio || 1, pixels) {
    const dpr = pixels ? scale : Math.min(scale, 2);
    this.dpr = dpr;
    this.canvas.width = pixels?.width || Math.floor(window.innerWidth * dpr);
    this.canvas.height = pixels?.height || Math.floor(window.innerHeight * dpr);
    this.canvas.style.width = window.innerWidth + "px";
    this.canvas.style.height = window.innerHeight + "px";
    const bg = this.style.bg;
    this.ctx.fillStyle = "rgb(" + bg[0] + "," + bg[1] + "," + bg[2] + ")";
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    this.specCtx.fillStyle = "rgb(" + bg[0] + "," + bg[1] + "," + bg[2] + ")";
    this.specCtx.fillRect(0, 0, this.spec.width, this.spec.height);
    if (this.view) this.view.resize(dpr, pixels);
  }

  frame(audio, dt) {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const dpr = this.dpr;
    const specH = this.showHud ? Math.round(72 * dpr) : 0;
    const cx = w * 0.5;
    const cy = (h - specH) * 0.46;
    const baseR = Math.min(w, h - specH) * 0.22;
    if (this.use3d && this.view && this.view.ok) {
      this._frame3d(audio, dt, w, h, dpr, specH);
      return;
    }

    const bg = this.style.bg;
    ctx.fillStyle = "rgba(" + bg[0] + "," + bg[1] + "," + bg[2] + "," + this.style.trail + ")";
    ctx.fillRect(0, 0, w, h);
    const graph = this.artworkGraph();
    const pulse = this.style.drop && !graph ? audio.dropPulse || 0 : 0;
    if (pulse > 0.04 && !TechnoScenes.isImmersive(this.style.scene)) {
      ctx.fillStyle = "rgba(255, 255, 255, " + pulse * 0.28 + ")";
      ctx.fillRect(0, 0, w, h);
    }
    if (!graph && this.style.strobe && audio.section === "drop") {
      const flash = Math.sin(performance.now() / 62) > 0.15;
      if (flash) {
        ctx.fillStyle = "rgba(255, 255, 255, 0.16)";
        ctx.fillRect(0, 0, w, h);
      }
    }

    this._drawVignette(ctx, cx, cy, baseR, w, h, specH);
    if (graph) this._advanceMotion(audio, dt);
    if (this.bandsOn) {
      this._drawHearing(ctx, audio, cx, cy, baseR, dt, dpr);
    } else if (!graph && this.style.scene) {
      this._advanceMotion(audio, dt);
      TechnoScenes.paint(ctx, this.style, audio, this.scenePhase(), w, h - specH, dpr, this.view?.zoom || 1);
    } else if (!graph) {
      this._drawCrown(ctx, audio, cx, cy, baseR, dpr);
      this._drawLow(ctx, audio, cx, cy, baseR, dt, dpr);
      this._drawMid(ctx, audio, cx, cy, baseR, dt, dpr);
      this._drawHigh(ctx, audio, cx, cy, baseR, dt, dpr);
    }
    this._drawDrawn(ctx, audio, cx, cy, baseR);
    if (this.showHud) {
      this._drawSpectrogram(ctx, audio, w, h, specH, dpr);
      this._drawMeters(ctx, audio, w, h, specH, dpr);
    }
  }

  // One glyph per slice of 20 Hz–20 kHz. Low slices sit inward, high slices outward.
  // Slices 9–10 are the whistle waves. Slices 11–12 are the clap stars.
  _drawHearing(ctx, audio, cx, cy, baseR, dt, dpr) {
    const levels = audio.hearing;
    if (!levels) return;
    this.hearingPhase += dt * (0.6 + (this.style.motion || 1) * 0.4);
    const sat = this.style.sat;
    const spread = this.style.bandSpread || 1;
    for (let i = 0; i < 16; i++) {
      const level = levels[i] || 0;
      if (level < 0.08) continue;
      const ang = -Math.PI / 2 + (i / 16) * Math.PI * 2 + this.hearingPhase * 0.08;
      const orbit = baseR * (0.62 + (i / 15) * 1.25) * spread;
      const x = cx + Math.cos(ang) * orbit;
      const y = cy + Math.sin(ang) * orbit * (0.78 / spread);
      const size = baseR * (0.075 + level * 0.22);
      const hue = i >= 11 ? this.style.highHue + (i - 11) * 10 : i >= 6 ? this.style.midHue + (i - 6) * 8 : this.style.lowHue + i * 10;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(ang + Math.PI / 2);
      ctx.globalAlpha = Math.min(1, 0.28 + level * 0.72);
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      this._traceHearing(ctx, i, size, level, dpr, hue, sat);
      ctx.restore();
    }
  }

  _traceHearing(ctx, index, size, level, dpr, hue, sat) {
    const ink = this._hsla(hue, Math.min(100, sat + 12), 74, 0.95);
    const fill = this._hsla(hue, sat * 0.55, 86, 0.22 + level * 0.45);
    if (index === 0) {
      ctx.beginPath();
      ctx.arc(0, 0, size * 0.85, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
    } else if (index === 1) {
      ctx.beginPath();
      ctx.ellipse(0, 0, size, size * 0.62, 0, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = (1.5 + level * 2) * dpr;
      ctx.stroke();
    } else if (index === 2) {
      const w = size * 1.3;
      const h = size * 0.9;
      ctx.fillStyle = fill;
      ctx.strokeStyle = ink;
      ctx.lineWidth = (1.6 + level * 2) * dpr;
      ctx.beginPath();
      ctx.rect(-w, -h, w * 2, h * 2);
      ctx.fill();
      ctx.stroke();
    } else if (index === 3) {
      this._poly(ctx, 4, size, Math.PI / 4);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.6 * dpr;
      ctx.stroke();
    } else if (index === 4) {
      ctx.beginPath();
      ctx.arc(0, 0, size, 0, Math.PI * 2);
      ctx.strokeStyle = ink;
      ctx.lineWidth = (3 + level * 7) * dpr;
      ctx.stroke();
    } else if (index === 5) {
      this._poly(ctx, 3, size, -Math.PI / 2);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.7 * dpr;
      ctx.stroke();
    } else if (index === 6) {
      ctx.beginPath();
      for (let i = 0; i <= 80; i++) {
        const a = (i / 80) * Math.PI * 2;
        const r = size * (0.55 + 0.45 * Math.cos(5 * a));
        const x = Math.cos(a) * r;
        const y = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.4 * dpr;
      ctx.stroke();
    } else if (index === 7) {
      this._wave(ctx, size, level, dpr, ink, 2, 2.4 + level * 3);
    } else if (index === 8) {
      this._poly(ctx, 6, size * 0.9, 0);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.5 * dpr;
      ctx.stroke();
    } else if (index === 9 || index === 10) {
      this._wave(ctx, size * 1.15, level, dpr, ink, index === 9 ? 3 : 5, 1.15);
    } else if (index === 11 || index === 12) {
      this._star(ctx, index === 11 ? 5 : 7, size * 1.15);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = this._hsla(hue, Math.min(100, sat + 24), 90, 1);
      ctx.lineWidth = (1.4 + level * 1.6) * dpr;
      ctx.stroke();
    } else if (index === 13) {
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.3 * dpr;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * size * 0.25, Math.sin(a) * size * 0.25);
        ctx.lineTo(Math.cos(a) * size, Math.sin(a) * size);
        ctx.stroke();
      }
    } else if (index === 14) {
      ctx.fillStyle = fill;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.2 * dpr;
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i / 5) * Math.PI * 2;
        const tip = size * (0.7 + (i % 2) * 0.35);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a - 0.18) * size * 0.28, Math.sin(a - 0.18) * size * 0.28);
        ctx.lineTo(Math.cos(a) * tip, Math.sin(a) * tip);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    } else {
      ctx.fillStyle = this._hsla(hue, Math.min(100, sat + 20), 90, 0.9);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const r = size * (0.35 + (i % 3) * 0.22);
        ctx.beginPath();
        ctx.arc(Math.cos(a) * r, Math.sin(a) * r, Math.max(1, 1.1 * dpr), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  _poly(ctx, sides, radius, turn) {
    ctx.beginPath();
    for (let i = 0; i <= sides; i++) {
      const a = turn + (i / sides) * Math.PI * 2;
      const x = Math.cos(a) * radius;
      const y = Math.sin(a) * radius;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
  }

  _star(ctx, points, radius) {
    ctx.beginPath();
    for (let i = 0; i <= points * 2; i++) {
      const a = -Math.PI / 2 + (i / (points * 2)) * Math.PI * 2;
      const r = i % 2 === 0 ? radius : radius * 0.42;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  _wave(ctx, size, level, dpr, ink, cycles, weight) {
    ctx.beginPath();
    const amp = size * 0.32;
    const len = size * (1.2 + level * 0.8);
    const steps = 42;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = (t - 0.5) * len * 2;
      const y = Math.sin(t * Math.PI * 2 * cycles) * amp;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(1, weight * dpr);
    ctx.stroke();
  }

  setDrawing(source, photo, graphOn = photo) {
    this.drawnSource = source;
    this.drawnPhoto = photo;
    this.drawnGraph = source && photo ? TechnoArtworkGraph.prepare(source) : null;
    this.drawnGraphOn = graphOn && !!this.drawnGraph;
    this.drawnPalette = "";
  }

  artworkGraph() {
    return this.drawnOn && this.drawnGraphOn ? this.drawnGraph : null;
  }

  drawingTexture() {
    if (!this.drawnOn || !this.drawnSource) return null;
    const { lowHue, midHue, highHue, sat } = this.style;
    const key = [lowHue, midHue, highHue, sat].join(",");
    if (this.drawnPalette === key) return this.drawnCanvas;
    const sprite = this.drawnCanvas || document.createElement("canvas");
    const source = this.drawnSource;
    sprite.width = source.width;
    sprite.height = source.height;
    const ctx = sprite.getContext("2d");
    ctx.drawImage(source, 0, 0);
    ctx.globalCompositeOperation = this.drawnPhoto ? "source-atop" : "source-in";
    ctx.globalAlpha = this.drawnPhoto ? 0.24 : 1;
    const color = ctx.createLinearGradient(0, sprite.height, sprite.width, 0);
    color.addColorStop(0, this._hsla(lowHue, sat, 42, 0.86));
    color.addColorStop(0.47, this._hsla(midHue, sat * 0.86, 66, 0.96));
    color.addColorStop(1, this._hsla(highHue, sat * 0.72, 88, 1));
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, sprite.width, sprite.height);
    this.drawnCanvas = sprite;
    this.drawnPalette = key;
    this.drawnRev++;
    return sprite;
  }

  drawingScale(audio) {
    const detail = this._detail(audio);
    return this.drawingSize * (1 + (detail.sub || 0) * 0.09 + (detail.bass || 0) * 0.06 + (audio.kick || 0) * 0.04);
  }

  _drawDrawn(ctx, audio, cx, cy, baseR) {
    const sprite = this.drawingTexture();
    if (!sprite) return;
    const size = baseR * 1.66 * this.drawingScale(audio);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.sin(this.lowPhase) * 0.05);
    const graph = this.artworkGraph();
    if (graph) {
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      TechnoArtworkGraph.render(graph, audio, this.scenePhase(), this.style, (path, hue, opacity, width) => {
        ctx.beginPath();
        path.forEach(([x, y], i) => {
          if (i === 0) ctx.moveTo(x * size, y * size);
          else ctx.lineTo(x * size, y * size);
        });
        ctx.lineWidth = width * this.dpr;
        ctx.strokeStyle = this._hsla(hue, Math.min(100, this.style.sat + 14), 77, opacity);
        ctx.stroke();
      });
    } else {
      ctx.globalCompositeOperation = "screen";
    }
    ctx.drawImage(sprite, -size, -size, size * 2, size * 2);
    ctx.restore();
  }

  // The flat drawings stay on the page canvas. In 3D the same formulas are
  // rebuilt as volumes, and only the meters stay as a screen overlay.
  _frame3d(audio, dt, w, h, dpr, specH) {
    this._advanceMotion(audio, dt);
    if (this.showHud) {
      if (this.hud.width !== w || this.hud.height !== h) {
        this.hud.width = w;
        this.hud.height = h;
      }
      const hud = this.hudCtx;
      hud.setTransform(1, 0, 0, 1, 0, 0);
      hud.globalAlpha = 1;
      hud.globalCompositeOperation = "source-over";
      hud.clearRect(0, 0, w, h);
      this._drawSpectrogram(hud, audio, w, h, specH, dpr);
      this._drawMeters(hud, audio, w, h, specH, dpr);
    }
    this.view.drawScene(audio, this, this.showHud ? this.hud : null, dt);
  }

  scenePhase() {
    return { low: this.lowPhase, mid: this.midSpin, air: this.airSpin, shocks: this.shocks, morphEvery: this.view?.morphEvery || 0 };
  }

  _advanceMotion(audio, dt) {
    const style = this.style;
    const detail = this._detail(audio);
    const sub = detail.sub || 0;
    const low = detail.lowMid || 0;
    const high = detail.highMid || 0;
    const sum = low + high;
    const tilt = sum > 0.02 ? high / sum : 0.5;
    const energy = Math.min(1, sum);
    this.lowPhase += dt * (0.28 + sub * 0.2) * style.motion;
    this.midSpin += dt * (0.25 + energy * 0.9 + tilt * 0.7) * style.motion;
    this.airSpin += dt * (1.4 + (detail.air || 0) * 7 + (detail.presence || 0) * 1.5) * style.motion;
    if (style.scene) {
      const kick = audio.kick || 0;
      const click = audio.click || 0;
      this.lowPhase += dt * (1.9 * kick + 0.55 * (detail.kickBody || 0)) * style.motion;
      this.midSpin += dt * (1.7 * energy + 0.68 * kick) * style.motion;
      this.airSpin += dt * (2.1 * click) * style.motion;
    }
    const kick = audio.kick || 0;
    const graph = this.artworkGraph();
    if ((style.shock || graph) && kick > 0.7 && this.kickArmed) {
      this.shocks.push({ age: 0, life: graph || TechnoScenes.isImmersive(style.scene) ? 0.65 : 0.4 });
      this.kickArmed = false;
    }
    if (kick < 0.22) this.kickArmed = true;
    for (let i = this.shocks.length - 1; i >= 0; i--) {
      this.shocks[i].age += dt;
      if (this.shocks[i].age >= this.shocks[i].life) this.shocks.splice(i, 1);
    }
  }

  _detail(audio) {
    return audio.view || audio.detail || {
      sub: 0,
      kickBody: 0,
      kickClick: 0,
      bass: 0,
      lowMid: 0,
      highMid: 0,
      presence: 0,
      air: 0,
    };
  }

  // Large, slow mass. Kick shockwaves are separate from the sustained bass ring.
  _drawLow(ctx, audio, cx, cy, baseR, dt, dpr) {
    const style = this.style;
    const detail = this._detail(audio);
    const sub = detail.sub;
    const bass = detail.bass;
    const kickBody = detail.kickBody || 0;
    const kick = audio.kick || 0;
    const click = audio.click || 0;
    const body = Math.max(sub, bass, kickBody);
    const flower = Math.max(sub, bass);
    const overLow = Math.max(this._bandOver(audio, "sub"), this._bandOver(audio, "bass"), this._bandOver(audio, "kickBody"));
    this.lowPhase += dt * (0.28 + sub * 0.2) * style.motion;
    const hue = style.lowHue;
    const sat = style.sat;

    if (body > 0.045) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.sin(this.lowPhase) * 0.06 * style.motion);
    ctx.globalAlpha = Math.min(1, body);
    if (style.lowForm === "block") {
      const size = baseR * (0.34 + sub * 0.42);
      ctx.fillStyle = this._hsla(hue, sat * 0.4, 78, 0.18 + sub * 0.55);
      ctx.fillRect(-size, -size * 0.7, size * 2, size * 1.4);
      ctx.strokeStyle = this._hsla(hue, sat, 46 + bass * 24, 0.25 + bass * 0.7);
      ctx.lineWidth = (3 + bass * 18) * dpr;
      const outer = baseR * (0.72 + bass * 0.28);
      ctx.strokeRect(-outer, -outer * 0.62, outer * 2, outer * 1.24);
    } else if (style.lowForm === "ring") {
      const radius = baseR * (0.62 + bass * 0.4 + sub * 0.12);
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.strokeStyle = this._hsla(hue, sat, 62, 0.2 + sub * 0.6);
      ctx.lineWidth = (2 + sub * 16) * dpr;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, radius * (0.72 + bass * 0.08), 0, Math.PI * 2);
      ctx.strokeStyle = this._hsla(hue, sat * 0.6, 80, 0.15 + bass * 0.5);
      ctx.lineWidth = (1 + bass * 6) * dpr;
      ctx.stroke();
    } else if (style.lowForm === "star") {
      const radius = baseR * (0.5 + sub * 0.4);
      ctx.beginPath();
      for (let i = 0; i <= 10; i++) {
        const ang = -Math.PI / 2 + (i / 10) * Math.PI * 2;
        const r = i % 2 === 0 ? radius : radius * 0.4;
        const x = Math.cos(ang) * r;
        const y = Math.sin(ang) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle = this._hsla(hue, sat, 70, 0.35 + sub * 0.55);
      ctx.lineWidth = (2.5 + bass * 8) * dpr;
      ctx.stroke();
    } else if (style.lowForm === "die") {
      const radius = baseR * (0.42 + sub * 0.32);
      ctx.strokeStyle = this._hsla(hue, sat, 72, 0.3 + sub * 0.5);
      ctx.lineWidth = (2 + bass * 6) * dpr;
      ctx.beginPath();
      for (let i = 0; i <= 6; i++) {
        const ang = -Math.PI / 2 + (i / 6) * Math.PI * 2;
        const x = Math.cos(ang) * radius;
        const y = Math.sin(ang) * radius;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.strokeStyle = this._hsla(hue, sat, 84, 0.4 + bass * 0.4);
      ctx.lineWidth = (1.4 + bass * 3) * dpr;
      ctx.beginPath();
      for (let i = 0; i <= 3; i++) {
        const ang = this.lowPhase * 0.2 + (i / 3) * Math.PI * 2;
        const x = Math.cos(ang) * radius * 0.62;
        const y = Math.sin(ang) * radius * 0.62;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    } else if (style.lowForm !== "flower") {
      const rx = baseR * (0.46 + sub * 0.62);
      const ry = rx * (0.58 + bass * 0.06);
      const mass = ctx.createRadialGradient(0, 0, rx * 0.08, 0, 0, Math.max(rx, 1));
      mass.addColorStop(0, this._hsla(hue, sat * 0.35, 94, 0.92));
      mass.addColorStop(0.42, this._hsla(hue, sat, 36, 0.28 + sub * 0.5));
      mass.addColorStop(1, this._hsla(hue, sat, 12, 0));
      ctx.fillStyle = mass;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      const ringRx = baseR * (0.86 + bass * 0.34);
      const ringRy = ringRx * (0.72 + sub * 0.05);
      ctx.beginPath();
      ctx.ellipse(0, 0, ringRx, ringRy, this.lowPhase * 0.12, 0, Math.PI * 2);
      ctx.strokeStyle = this._hsla(hue, sat, 32 + bass * 28, 0.12 + bass * 0.78);
      ctx.lineWidth = (5 + bass * 26) * dpr;
      ctx.stroke();
    }
    // Johan Gielis's superformula (2003). It is only drawn while sub or bass
    // is actually present. Past full, it grows extra petals.
    const quietForm = style.lowForm === "star" || style.lowForm === "die";
    const floralOn = style.lowForm === "flower" ? body > 0.045 : (!quietForm && flower > 0.05);
    if (floralOn) {
    ctx.globalAlpha = Math.min(1, style.lowForm === "flower" ? body : flower);
    const lobes = 4 + Math.round(bass * 6 + Math.min(6, overLow) * 2);
    const floral = style.lowForm === "flower" ? 0.82 : 0.55;
    const reach = baseR * (floral + sub * 0.42);
    const bloom = ctx.createRadialGradient(0, 0, reach * 0.05, 0, 0, reach * 1.15);
    bloom.addColorStop(0, this._hsla(hue, sat * 0.3, 98, 0.55 + sub * 0.35));
    bloom.addColorStop(0.45, this._hsla(hue, sat, 52, 0.16 + bass * 0.35));
    bloom.addColorStop(1, this._hsla(hue, sat, 40, 0));
    this._traceSuperformula(ctx, reach, lobes, 0.35 + sub * 1.1, 1.1 + bass * 2.4, 1.05 + sub);
    ctx.fillStyle = bloom;
    ctx.fill();
    ctx.save();
    ctx.shadowColor = this._hsla(hue + 12, Math.min(100, sat + 20), 70, 0.9);
    ctx.shadowBlur = (14 + bass * 28) * dpr;
    ctx.strokeStyle = this._hsla(hue, sat, 74, 0.2 + sub * 0.35);
    ctx.lineWidth = (4 + bass * 10) * dpr;
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = this._hsla(hue + 18, Math.min(100, sat + 36), 92, 0.55 + bass * 0.4);
    ctx.lineWidth = 1.35 * dpr;
    ctx.stroke();
    ctx.rotate(-this.lowPhase * 0.55);
    this._traceSuperformula(ctx, reach * 0.58, lobes + 1, 0.5 + bass, 1.4 + sub * 2, 1.3);
    ctx.strokeStyle = this._hsla(hue + 40, Math.min(100, sat + 24), 86, 0.28 + sub * 0.4);
    ctx.lineWidth = Math.max(1, 1.2 * dpr);
    ctx.stroke();
    if (overLow >= 1) {
      ctx.rotate(this.lowPhase * 0.7);
      this._traceSuperformula(
        ctx,
        reach * (1.18 + Math.min(0.7, overLow - 1) * 0.22),
        lobes + 2,
        0.45 + bass,
        1.3 + sub,
        1.2
      );
      ctx.globalAlpha = Math.min(0.85, (overLow - 0.7) * 0.45);
      ctx.strokeStyle = this._hsla(hue + 55, Math.min(100, sat + 20), 90, 1);
      ctx.lineWidth = Math.max(1, 1.4 * dpr);
      ctx.stroke();
    }
    }
    ctx.restore();
    }

    this._spill(ctx, cx, cy, baseR * 0.9, overLow, hue, sat, this.lowPhase, dpr);

    if (style.shock && kick > 0.7 && this.kickArmed) {
      this.shocks.push({ age: 0, life: 0.4 });
      this.kickArmed = false;
    }
    if (kick < 0.22) this.kickArmed = true;

    for (let i = this.shocks.length - 1; i >= 0; i--) {
      const shock = this.shocks[i];
      shock.age += dt;
      if (shock.age >= shock.life) {
        this.shocks.splice(i, 1);
        continue;
      }
      const p = shock.age / shock.life;
      const fade = (1 - p) * 0.9;
      for (let ring = 0; ring < 3; ring++) {
        ctx.beginPath();
        ctx.arc(cx, cy, baseR * (0.22 + p * (1.15 + ring * 0.18)), 0, Math.PI * 2);
        ctx.strokeStyle = this._hsla(hue + ring * 28, ring === 0 ? 0 : sat, 96 - ring * 18, fade * (1 - ring * 0.22));
        ctx.lineWidth = (3.4 * (1 - p) + 0.4) * dpr;
        ctx.stroke();
      }
    }

    if (click > 0.15) {
      const len = baseR * (0.1 + click * 0.16);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.PI / 4);
      ctx.strokeStyle = "hsla(42, 40%, 96%, " + click * 0.9 + ")";
      ctx.lineWidth = 1.4 * dpr;
      ctx.beginPath();
      ctx.moveTo(-len, 0);
      ctx.lineTo(len, 0);
      ctx.moveTo(0, -len);
      ctx.lineTo(0, len);
      ctx.stroke();
      ctx.restore();
    }
  }

  // A ribbon whose lobe count and color follow low-mid versus high-mid.
  _drawMid(ctx, audio, cx, cy, baseR, dt, dpr) {
    const style = this.style;
    const detail = this._detail(audio);
    const low = detail.lowMid;
    const high = detail.highMid;
    const sum = low + high;
    const tilt = sum > 0.02 ? high / sum : 0.5;
    const energy = Math.min(1, sum);
    this.midSpin += dt * (0.25 + energy * 0.9 + tilt * 0.7) * style.motion;
    const hue = style.midHue + tilt * style.midSpread;
    const sat = style.sat;
    const overMid = Math.max(this._bandOver(audio, "lowMid"), this._bandOver(audio, "highMid"));
    const midForm = style.midForm || "ribbon";
    const classicMid = midForm === "ribbon" || midForm === "polygon" || midForm === "orbit";
    if ((low > 0.05 || high > 0.05) && (midForm === "pendulum" || classicMid)) {
      this._drawHarmonograph(ctx, cx, cy, baseR, low, high, hue, sat, energy, overMid, dpr);
    }
    if (energy > 0.1 && (midForm === "spiro" || classicMid)) {
      this._drawSpiro(ctx, cx, cy, baseR, low, high, hue, sat, energy, overMid, dpr);
    }
    this._spill(ctx, cx, cy, baseR * 1.28, overMid, hue, sat, this.midSpin, dpr);
    if (midForm === "spiro" || midForm === "pendulum") return;
    if (energy < (midForm === "ribbon" ? 0.28 : 0.16)) return;
    ctx.save();
    ctx.globalAlpha = Math.min(1, energy);
    if (style.midForm === "polygon") {
      const sides = 3 + Math.round(tilt * 5);
      const radius = baseR * (0.9 + energy * 0.32);
      ctx.beginPath();
      for (let s = 0; s <= sides; s++) {
        const ang = this.midSpin + (s / sides) * Math.PI * 2;
        const x = cx + Math.cos(ang) * radius;
        const y = cy + Math.sin(ang) * radius;
        if (s === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle = this._hsla(hue, sat, 70, 0.35 + energy * 0.55);
      ctx.lineWidth = (1.5 + (1 - tilt) * 3) * dpr;
      ctx.stroke();
      ctx.restore();
      return;
    }
    if (style.midForm === "orbit") {
      const count = Math.max(3, Math.round((3 + tilt * 5) * style.density));
      for (let i = 0; i < count; i++) {
        const ang = this.midSpin * (0.7 + i * 0.12) + (i / count) * Math.PI * 2;
        const radius = baseR * (0.78 + energy * 0.4 + (i % 2) * 0.12);
        const x = cx + Math.cos(ang) * radius;
        const y = cy + Math.sin(ang) * radius;
        ctx.beginPath();
        ctx.arc(x, y, (2 + energy * 7) * dpr, 0, Math.PI * 2);
        ctx.fillStyle = this._hsla(hue, sat, 72, 0.35 + energy * 0.55);
        ctx.fill();
      }
      ctx.restore();
      return;
    }

    const lobes = 2.2 + tilt * 4.4;
    const radius = baseR * (1.05 + energy * 0.18);
    const amp = baseR * (0.05 + energy * 0.16);
    const points = 180;
    ctx.beginPath();
    for (let i = 0; i <= points; i++) {
      const t = i / points;
      const ang = this.midSpin + t * Math.PI * 2;
      const wave = Math.sin(lobes * ang * 2);
      const r = radius + amp * wave;
      const x = cx + Math.cos(ang) * r;
      const y = cy + Math.sin(ang) * r * (0.86 + (1 - tilt) * 0.1);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = this._hsla(hue, Math.min(100, sat + 20), 62, 0.12 + energy * 0.28);
    ctx.lineWidth = (7 - tilt * 4.5) * dpr;
    ctx.lineJoin = "round";
    ctx.stroke();
    ctx.strokeStyle = this._hsla(hue, Math.min(100, sat + 30), 78, 0.35 + energy * 0.55);
    ctx.lineWidth = Math.max(1, (2.2 - tilt * 1.2) * dpr);
    ctx.stroke();
    ctx.restore();
  }

  // Fine outer ticks and fast sparks. Presence lengthens ticks; air throws sparks.
  _drawHigh(ctx, audio, cx, cy, baseR, dt, dpr) {
    const style = this.style;
    const detail = this._detail(audio);
    const presence = detail.presence;
    const air = detail.air;
    this.airSpin += dt * (1.4 + air * 7 + presence * 1.5) * style.motion;
    const field = baseR * 1.55;
    const ticks = Math.max(24, Math.round(160 * style.density));
    const highHue = style.highHue;
    const overHigh = Math.max(
      this._bandOver(audio, "presence"),
      this._bandOver(audio, "air"),
      this._bandOver(audio, "kickClick")
    );
    const highThere = presence > 0.04 || air > 0.04;
    const highForm = style.highForm || "ticks";
    this._spill(ctx, cx, cy, baseR * 1.62, overHigh, highHue, style.highSat, this.airSpin, dpr);
    if (highThere) {
      this._drawPhyllotaxis(ctx, cx, cy, baseR, presence, air, highHue, style, overHigh, dpr);
    }
    if (highForm === "sunflower") return;

    if (highForm === "rain") {
      this._drawRain(ctx, cx, cy, baseR, presence, air, highHue, style, dt, dpr);
      return;
    }
    if (highForm === "shards") {
      if (highThere) this._drawShards(ctx, cx, cy, field, presence, air, highHue, style, dpr);
      return;
    }

    if (highThere) {
      ctx.lineWidth = Math.max(1, 0.8 * dpr);
      for (let i = 0; i < ticks; i++) {
        const t = i / ticks;
        const ang = this.airSpin + t * Math.PI * 2;
        const gate = 0.5 + 0.5 * Math.sin(t * Math.PI * 18 + this.airSpin * 2);
        const amp = presence * (1 - t % 0.08) + air * gate;
        if (amp < 0.08) continue;
        const len = (3 + presence * 10 + air * 6) * dpr * amp;
        const r0 = field + (i % 3) * 2 * dpr;
        ctx.strokeStyle = this._hsla(highHue + air * 24, style.highSat, 86, 0.2 + amp * 0.7);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
        ctx.lineTo(cx + Math.cos(ang) * (r0 + len), cy + Math.sin(ang) * (r0 + len));
        ctx.stroke();
      }
    }

    const spawn = air > 0.12 ? Math.floor(air * 8 * style.density) : 0;
    for (let i = 0; i < spawn; i++) {
      const ang = Math.random() * Math.PI * 2;
      const speed = (80 + Math.random() * 220) * dpr;
      this.sparks.push({
        x: cx + Math.cos(ang) * field,
        y: cy + Math.sin(ang) * field,
        vx: -Math.sin(ang) * speed,
        vy: Math.cos(ang) * speed,
        life: 0.12 + Math.random() * 0.22,
        age: 0,
      });
    }
    if (this.sparks.length > 180) this.sparks.splice(0, this.sparks.length - 180);

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const spark = this.sparks[i];
      spark.age += dt;
      if (spark.age >= spark.life) {
        this.sparks.splice(i, 1);
        continue;
      }
      spark.x += spark.vx * dt;
      spark.y += spark.vy * dt;
      const fade = 1 - spark.age / spark.life;
      ctx.fillStyle = this._hsla(highHue, style.highSat, 96, fade);
      ctx.fillRect(spark.x, spark.y, dpr, dpr);
    }
  }

  _drawRain(ctx, cx, cy, baseR, presence, air, hue, style, dt, dpr) {
    const spawn = Math.floor((presence + air) * 10 * style.density);
    for (let i = 0; i < spawn; i++) {
      this.rain.push({
        x: cx + (Math.random() - 0.5) * baseR * 3.2,
        y: cy - baseR * 1.6,
        len: (8 + presence * 28) * dpr,
        vy: (80 + air * 260) * dpr * style.motion,
        life: 0.45,
        age: 0,
      });
    }
    if (this.rain.length > 220) this.rain.splice(0, this.rain.length - 220);
    for (let i = this.rain.length - 1; i >= 0; i--) {
      const drop = this.rain[i];
      drop.age += dt;
      drop.y += drop.vy * dt;
      if (drop.age >= drop.life) {
        this.rain.splice(i, 1);
        continue;
      }
      const fade = 1 - drop.age / drop.life;
      ctx.strokeStyle = this._hsla(hue, style.highSat + 20, 82, fade * 0.85);
      ctx.lineWidth = Math.max(1, dpr);
      ctx.beginPath();
      ctx.moveTo(drop.x, drop.y);
      ctx.lineTo(drop.x, drop.y + drop.len);
      ctx.stroke();
    }
  }

  _drawShards(ctx, cx, cy, field, presence, air, hue, style, dpr) {
    const count = Math.round((10 + presence * 24) * style.density);
    ctx.lineWidth = Math.max(1, 1.2 * dpr);
    for (let i = 0; i < count; i++) {
      const ang = this.airSpin * 0.2 + i * 2.399;
      const len = (6 + presence * 22 + air * 10) * dpr;
      const r0 = field * (0.85 + (i % 5) * 0.03);
      ctx.strokeStyle = this._hsla(hue + i * 3, style.highSat + 10, 78, 0.25 + air * 0.6);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
      ctx.lineTo(cx + Math.cos(ang + 0.4) * (r0 + len), cy + Math.sin(ang - 0.2) * (r0 + len));
      ctx.stroke();
    }
  }

  // A ring of the whole spectrum. Each ray is lifted by the sensitivity of
  // the channel it belongs to, so a quiet high bin can still reach outward.
  _drawCrown(ctx, audio, cx, cy, baseR, dpr) {
    const data = audio.freqData;
    if (!data || !data.length) return;
    const hzPerBin = audio.hzPerBin || 5;
    const nyquist = (audio.sampleRate || 44100) / 2;
    const minHz = 30;
    const maxHz = Math.max(minHz * 2, nyquist);
    const bins = 168;
    const sense = audio.sensitivity || { low: 1, mid: 1, high: 1 };
    const floor = audio.listening ? 10 : 36;
    const style = this.style;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.airSpin * 0.08);
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    for (let i = 0; i < bins; i++) {
      const t = i / (bins - 1);
      const hz = minHz * Math.pow(maxHz / minHz, t);
      const bin = Math.min(data.length - 1, Math.max(1, Math.round(hz / hzPerBin)));
      const norm = Math.max(0, (data[bin] - floor) / (255 - floor));
      let gain = sense.mid;
      if (hz < 250) gain = sense.low;
      else if (hz >= 2500) gain = sense.high;
      const g = gain > 0 ? gain : 1;
      const amp = Math.min(1, Math.pow(norm, 1 / g));
      if (amp < 0.045) continue;
      const over = Math.max(0, norm * g - 0.72);
      const ang = (i / bins) * Math.PI * 2 - Math.PI / 2;
      const inner = baseR * 1.22;
      const len = baseR * (0.06 + Math.pow(amp, 0.85) * 0.85);
      const hue = style.lowHue + t * ((style.highHue - style.lowHue + 360) % 360);
      ctx.strokeStyle = this._hsla(hue, Math.min(100, style.sat + 34), 70, 0.12 + amp * 0.8);
      ctx.lineWidth = Math.max(1, (1.1 + amp * 2.4) * dpr);
      const x0 = Math.cos(ang) * inner;
      const y0 = Math.sin(ang) * inner;
      const tip = inner + len;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(Math.cos(ang) * tip, Math.sin(ang) * tip);
      ctx.stroke();
      if (over > 0.08) {
        const sweep = Math.min(Math.PI * 2, over * Math.PI * 1.4);
        ctx.beginPath();
        ctx.arc(Math.cos(ang) * tip, Math.sin(ang) * tip, (3.5 + Math.min(1.2, over) * 7) * dpr, ang - sweep / 2, ang + sweep / 2);
        ctx.strokeStyle = this._hsla(hue + 24, Math.min(100, style.sat + 20), 88, Math.min(0.9, 0.25 + over));
        ctx.lineWidth = Math.max(1, 1.2 * dpr);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // A two-pendulum harmonograph. The two frequencies follow the mid bands,
  // so a chord draws a different figure from a single note.
  _drawHarmonograph(ctx, cx, cy, baseR, low, high, hue, sat, energy, over, dpr) {
    const f1 = 2 + low * 3;
    const f2 = 3 + high * 4;
    const damp = 0.12 + (1 - Math.min(1, energy)) * 0.28;
    const scale = baseR * (0.38 + Math.min(1, energy) * 0.34);
    const phase = this.midSpin;
    const cycles = 6 + Math.min(8, over || 0) * 2.2;
    const steps = Math.round(480 + Math.min(4, over || 0) * 80);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = Math.min(1, Math.max(low, high));
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * Math.PI * cycles;
      const env = Math.exp(-damp * (i / steps) * 4);
      const x = (Math.sin(f1 * t + phase) + Math.sin((f1 + 1) * t) * (0.35 + high)) * env * scale;
      const y = (Math.sin(f2 * t) + Math.sin((f2 * 0.5 + 1) * t + 0.8) * (0.35 + low)) * env * scale;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.shadowColor = this._hsla(hue + 30, Math.min(100, sat + 10), 68, 0.95);
    ctx.shadowBlur = 18 * dpr;
    ctx.strokeStyle = this._hsla(hue + 36, Math.min(100, sat + 18), 74, 0.28 + energy * 0.5);
    ctx.lineWidth = Math.max(1, 1.35 * dpr);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = this._hsla(hue, Math.min(100, sat + 40), 94, 0.45 + energy * 0.45);
    ctx.lineWidth = Math.max(1, 0.7 * dpr);
    ctx.stroke();
    ctx.restore();
  }

  // r(φ) = (|cos(mφ/4)|^n2 + |sin(mφ/4)|^n3) ^ (-1/n1)
  _traceSuperformula(ctx, radius, m, n1, n2, n3) {
    const steps = 220;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const phi = (i / steps) * Math.PI * 2;
      const c = Math.pow(Math.abs(Math.cos((m * phi) / 4)), n2);
      const s = Math.pow(Math.abs(Math.sin((m * phi) / 4)), n3);
      let r = Math.pow(c + s, -1 / Math.max(0.15, n1));
      if (!isFinite(r)) r = 0;
      r = Math.max(0, Math.min(r, 2.2));
      const x = Math.cos(phi) * r * radius;
      const y = Math.sin(phi) * r * radius;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  // Hypotrochoid: the curve a pen draws in a wheel rolling inside another.
  _drawSpiro(ctx, cx, cy, baseR, low, high, hue, sat, energy, over, dpr) {
    const R = 7;
    const r = 2 + Math.round(high * 3);
    const d = 2.2 + low * 4.5;
    const scale = (baseR * 0.105 * (0.85 + energy * 0.3)) / R;
    const turns = R / r + Math.min(6, over || 0) * 1.6;
    const steps = Math.round(480 + turns * 40);
    ctx.save();
    ctx.globalAlpha = Math.min(1, energy);
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * Math.PI * 2 * turns;
      const k = (R - r) / r;
      const x = cx + scale * ((R - r) * Math.cos(t) + d * Math.cos(k * t));
      const y = cy + scale * ((R - r) * Math.sin(t) - d * Math.sin(k * t));
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = this._hsla(hue + 24, Math.min(100, sat + 28), 78, 0.16 + energy * 0.28);
    ctx.lineWidth = (3.5 + low * 2) * dpr;
    ctx.stroke();
    ctx.strokeStyle = this._hsla(hue, Math.min(100, sat + 40), 92, 0.45 + energy * 0.45);
    ctx.lineWidth = Math.max(1, 1.1 * dpr);
    ctx.stroke();
    ctx.restore();
  }

  // Helmut Vogel's sunflower: seed i sits at angle i × the golden angle.
  _drawPhyllotaxis(ctx, cx, cy, baseR, presence, air, hue, style, over, dpr) {
    const golden = Math.PI * (3 - Math.sqrt(5));
    const diverge = golden + (air - presence) * 0.12;
    const count = Math.max(18, Math.round((36 + (air + presence) * 160) * style.density));
    const glow = ctx.createRadialGradient(cx, cy, baseR * 0.05, cx, cy, baseR * 1.15);
    glow.addColorStop(0, this._hsla(hue, 40, 90, 0.05 + air * 0.12));
    glow.addColorStop(1, this._hsla(hue, 40, 70, 0));
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, baseR * 1.15, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < count; i++) {
      const ang = i * diverge + this.airSpin * 0.2;
      const rad = Math.sqrt(i) * baseR * 0.085 * (0.55 + presence * 0.7);
      const glitter = 0.2 + air * 0.75;
      ctx.fillStyle = this._hsla(hue + (i % 5) * 6, Math.min(100, style.highSat + 40), 88, glitter);
      ctx.beginPath();
      ctx.arc(
        cx + Math.cos(ang) * rad,
        cy + Math.sin(ang) * rad,
        Math.max(0.7, (0.6 + (i % 3) * 0.45) * dpr * (0.35 + air)),
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
    if (over > 0.12) {
      const ringR = baseR * (1.05 + Math.min(0.45, over) * 0.2);
      const dots = Math.min(48, 8 + Math.round(over * 10));
      const sweep = Math.min(1, over);
      for (let i = 0; i < dots; i++) {
        const ang = this.airSpin + (i / dots) * Math.PI * 2 * sweep;
        ctx.fillStyle = this._hsla(hue + 20, Math.min(100, style.highSat + 20), 92, 0.35 + sweep * 0.5);
        ctx.beginPath();
        ctx.arc(cx + Math.cos(ang) * ringR, cy + Math.sin(ang) * ringR, Math.max(1, 1.6 * dpr), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  _bandOver(audio, key) {
    const over = audio.overflow;
    return over && over[key] ? over[key] : 0;
  }

  // What does not fit in the shape becomes a closing circle, then a rose.
  _spill(ctx, cx, cy, radius, amount, hue, sat, phase, dpr) {
    if (amount < 0.06) return;
    const count = Math.min(5, Math.ceil(amount));
    ctx.save();
    ctx.translate(cx, cy);
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    for (let i = 0; i < count; i++) {
      const frac = Math.min(1, amount - i);
      if (frac < 0.04) continue;
      const ring = radius * (1 + i * 0.16);
      const sweep = Math.PI * 2 * frac;
      ctx.beginPath();
      ctx.arc(0, 0, ring, phase - Math.PI / 2, phase - Math.PI / 2 + sweep);
      ctx.strokeStyle = this._hsla(hue + i * 18, Math.min(100, sat + 12), 84, 0.2 + frac * 0.62);
      ctx.lineWidth = Math.max(1, (2.3 - i * 0.28) * dpr);
      ctx.stroke();
    }
    if (amount >= 1) {
      const petals = 3 + Math.min(4, Math.floor(amount));
      const rose = radius * (0.62 + Math.min(0.35, (amount - 1) * 0.1));
      const steps = 280;
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const theta = (i / steps) * Math.PI * (petals % 2 === 0 ? 2 : 1);
        const r = Math.abs(Math.cos(petals * theta)) * rose;
        const x = Math.cos(theta + phase) * r;
        const y = Math.sin(theta + phase) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = this._hsla(hue + 36, Math.min(100, sat + 24), 90, Math.min(0.85, 0.25 + (amount - 1) * 0.3));
      ctx.lineWidth = Math.max(1, 1.25 * dpr);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawVignette(ctx, cx, cy, baseR, w, h, specH) {
    const vg = ctx.createRadialGradient(cx, cy, baseR * 0.3, cx, cy, Math.max(w, h) * 0.62);
    vg.addColorStop(0, "rgba(0, 0, 0, 0)");
    vg.addColorStop(1, "rgba(0, 0, 0, 0.45)");
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, w, h - specH);
  }

  _drawSpectrogram(ctx, audio, w, h, specH, dpr) {
    const sw = this.spec.width;
    const sh = this.spec.height;
    const sctx = this.specCtx;
    if (audio.fileName !== this.fileName) {
      this.fileName = audio.fileName || "";
      const bg = this.style.bg;
      sctx.fillStyle = "rgb(" + bg[0] + "," + bg[1] + "," + bg[2] + ")";
      sctx.fillRect(0, 0, sw, sh);
    }

    const minHz = 20;
    const nyquist = (audio.sampleRate || 44100) / 2;
    const maxHz = Math.max(minHz * 2, nyquist);
    const hzPerBin = audio.hzPerBin || nyquist / 512;

    if (audio.playing || audio.listening) {
      const image = sctx.getImageData(1, 0, sw - 1, sh);
      sctx.putImageData(image, 0, 0);
      const data = audio.freqData;
      for (let y = 0; y < sh; y++) {
        const t = 1 - y / (sh - 1);
        const hz = minHz * Math.pow(maxHz / minHz, t);
        let v = 0;
        if (data) {
          const bin = Math.min(data.length - 1, Math.max(1, Math.round(hz / hzPerBin)));
          v = data[bin] / 255;
        }
        const light = v < 0.03 ? 4 : 20 + Math.pow(v, 0.55) * 68;
        sctx.fillStyle = this._hsla(this.style.lowHue + t * this.style.midSpread, Math.min(100, this.style.sat + 20), light, 1);
        sctx.fillRect(sw - 1, y, 1, 1);
      }
    }

    const bg = this.style.bg;
    ctx.fillStyle = "rgb(" + bg[0] + "," + bg[1] + "," + bg[2] + ")";
    ctx.fillRect(0, h - specH, w, specH);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.spec, 0, h - specH, w, specH);
    ctx.strokeStyle = "rgba(160, 235, 240, 0.28)";
    ctx.lineWidth = 1 * dpr;
    ctx.beginPath();
    ctx.moveTo(0, h - specH);
    ctx.lineTo(w, h - specH);
    ctx.stroke();

    ctx.font = 10 * dpr + "px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(214, 246, 248, 0.72)";
    const marks = [50, 100, 1000, 10000, 20000];
    for (let i = 0; i < marks.length; i++) {
      const hz = marks[i];
      if (hz < minHz || hz > maxHz) continue;
      const t = Math.log(hz / minHz) / Math.log(maxHz / minHz);
      const y = h - specH + (1 - t) * specH;
      const label = hz >= 1000 ? hz / 1000 + "k" : String(hz);
      ctx.fillText(label, w - 8 * dpr, y);
    }
  }

  _drawMeters(ctx, audio, w, h, specH, dpr) {
    const levels = audio.levels || { sub: 0, kick: 0, bass: 0, mid: 0, high: 0 };
    const rows = [
      ["SUB", levels.sub, this._bandOver(audio, "sub")],
      ["KICK", Math.max(levels.kick, audio.kick || 0), this._bandOver(audio, "kickBody")],
      ["BASS", levels.bass, this._bandOver(audio, "bass")],
      ["MID", levels.mid, Math.max(this._bandOver(audio, "lowMid"), this._bandOver(audio, "highMid"))],
      ["HIGH", levels.high, Math.max(this._bandOver(audio, "presence"), this._bandOver(audio, "air"))],
    ];
    const panelW = 168 * dpr;
    const rowH = 16 * dpr;
    const panelH = 8 * dpr + rows.length * rowH;
    const x = 16 * dpr;
    const y = h - specH - panelH - 12 * dpr;

    ctx.fillStyle = "rgba(7, 8, 13, 0.78)";
    ctx.fillRect(x - 10 * dpr, y - 8 * dpr, panelW + 16 * dpr, panelH + 8 * dpr);

    ctx.font = 10 * dpr + "px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textBaseline = "middle";
    for (let i = 0; i < rows.length; i++) {
      const label = rows[i][0];
      const value = rows[i][1];
      const rowY = y + i * rowH + rowH * 0.5;
      ctx.textAlign = "left";
      ctx.fillStyle = "rgba(214, 246, 248, 0.8)";
      ctx.fillText(label, x, rowY);
      const barX = x + 46 * dpr;
      const barW = 108 * dpr;
      const barH = 4 * dpr;
      ctx.fillStyle = "rgba(214, 246, 248, 0.14)";
      ctx.fillRect(barX, rowY - barH / 2, barW, barH);
      ctx.fillStyle = this._hsla(this.style.midHue, Math.min(100, this.style.sat + 20), 64, 0.9);
      ctx.fillRect(barX, rowY - barH / 2, barW * Math.max(0, Math.min(1, value)), barH);
      const over = rows[i][2];
      if (over > 0.08) {
        ctx.fillStyle = this._hsla(this.style.highHue, 40, 92, Math.min(1, over));
        ctx.fillRect(barX + barW - 3 * dpr, rowY - barH, Math.min(barW, over * 10 * dpr), barH * 2);
      }
    }
  }

  _hsla(h, s, l, a) {
    const hue = ((h % 360) + 360) % 360;
    return "hsla(" + hue + "," + s + "%," + l + "%," + a + ")";
  }
}
