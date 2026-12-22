// Spatial versions of the flat formulas. Drag orbits the camera.
// Orbit turns it once every 16 beats.
class TechnoView {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext("webgl", {
      alpha: false,
      antialias: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    });
    this.ok = false;
    this.enabled = false;
    this.auto = false;
    this.yaw = 0.9;
    this.pitch = 0.34;
    this.baseRadius = 3.15;
    this.zoom = 1;
    this.radius = 3.15;
    this.onZoom = null;
    this.morphEvery = 0;
    this.dragging = false;
    this.lastX = 0;
    this.lastY = 0;
    this.drops = [];
    this.sparks = [];
    this.canvas.hidden = true;
    if (!this.gl) return;
    this.ok = this._boot();
    if (this.ok) {
      this._bindPointer();
      this.resize();
    }
  }

  setEnabled(on) {
    if (on && !this.ok) return false;
    this.enabled = !!on;
    this.canvas.hidden = !this.enabled;
    if (this.enabled) this.resize();
    return this.enabled;
  }

  setAuto(on) {
    this.auto = !!on;
  }

  setMorph(every) {
    const steps = [0, 1, 2, 4, 8, 16];
    this.morphEvery = steps.indexOf(every) >= 0 ? every : 0;
  }

  setZoom(zoom) {
    const next = Math.min(3.2, Math.max(0.45, zoom));
    this.zoom = next;
    this.radius = this.baseRadius / next;
    if (this.onZoom) this.onZoom(next);
  }

  resize(scale = window.devicePixelRatio || 1, pixels) {
    if (!this.gl) return;
    const dpr = Math.min(scale, 2);
    const w = pixels?.width || Math.floor(window.innerWidth * dpr);
    const h = pixels?.height || Math.floor(window.innerHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.canvas.style.width = window.innerWidth + "px";
    this.canvas.style.height = window.innerHeight + "px";
    this.gl.viewport(0, 0, w, h);
  }

  drawScene(audio, visuals, hud, dt) {
    const gl = this.gl;
    if (!gl || !this.enabled) return;
    if (this.auto && !this.dragging) {
      const tempo = audio.bpm > 40 ? audio.bpm : 128;
      this.yaw += dt * (tempo / 60) * (Math.PI * 2 / 16);
    }
    const immersive = TechnoScenes.isImmersive(visuals.style.scene);
    const forward = immersive || visuals.style.scene === "tunnel";
    const pitch = Math.max(-1.05, Math.min(1.05, this.pitch)) * (forward ? 0.22 : 1);
    const yaw = forward ? Math.sin(this.yaw) * (immersive ? 0.18 : 0.29) : this.yaw;
    const radius = immersive ? 1.7 + this.radius * 0.45 : this.radius;
    const cp = Math.cos(pitch);
    const eye = [
      radius * Math.sin(yaw) * cp,
      radius * Math.sin(pitch),
      radius * Math.cos(yaw) * cp,
    ];
    this._eye = eye;
    const aspect = this.canvas.width / Math.max(1, this.canvas.height);
    perspective(this._proj, 0.7, aspect, 0.06, 30);
    lookAt(this._view, eye[0], eye[1], eye[2]);
    multiply(this._mvp, this._proj, this._view);

    const bg = visuals.style.bg;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(bg[0] / 255, bg[1] / 255, bg[2] / 255, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);

    const graph = visuals.artworkGraph();
    const built = graph ? null : this._build(audio, visuals, dt);
    if (built) {
      for (const mesh of built.meshes) this._paintMesh(mesh);
    }

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    if (built) {
      this._paintLines(built.lines);
      this._paintLines(built.centre, true);
      this._paintPoints(built.points);
    }
    gl.depthMask(true);
    gl.disable(gl.DEPTH_TEST);
    const sprite = visuals.drawingTexture();
    if (sprite) {
      const point = this._drawingPlane(visuals.drawingScale(audio));
      if (graph) {
        const lines = [];
        TechnoArtworkGraph.render(graph, audio, visuals.scenePhase(), visuals.style, (path, hue, alpha, width, depth) => {
          const color = rgbOf(hue, Math.min(100, visuals.style.sat + 14), 77, alpha);
          for (let i = 1; i < path.length; i++) {
            pushLine(lines, point(...path[i - 1], depth), point(...path[i], depth), color);
          }
        });
        this._paintLines(lines);
      }
      this._paintDrawn(sprite, visuals.drawnRev, point);
    }
    this._paintHud(hud, visuals.style.drop && !graph ? audio.dropPulse || 0 : 0);
  }

  _build(audio, visuals, dt) {
    const style = visuals.style;
    const detail = visuals._detail(audio);
    const meshes = [];
    const lines = [];
    const centre = [];
    const points = [];
    if (style.scene) {
      const phase = visuals.scenePhase();
      if (this.canvas) phase.aspect = this.canvas.width / Math.max(1, this.canvas.height);
      TechnoScenes.compose(style, audio, phase, (path, hue, alpha) => {
        const color = rgbOf(hue, style.sat, 78, alpha);
        for (let i = 1; i < path.length; i++) pushLine(lines, path[i - 1], path[i], color);
      }, (path, hue, alpha, size) => {
        points.push({ verts: path.flat(), color: rgbOf(hue, style.sat, 79, alpha), size: size * visuals.dpr });
      }, (id, reach, spin, hue, opacity) => {
        paintFrame(centre, id, reach, spin, rgbOf(hue, style.sat, 86, opacity), 1);
      });
      return { meshes, lines, centre, points };
    }
    const space = { r: 0, core: 0 };
    this._low(centre, lines, style, detail, visuals, audio, space);
    this._mid(meshes, lines, points, style, detail, visuals, audio, space);
    this._high(meshes, lines, points, style, detail, visuals, audio, dt, space);
    this._crown(lines, audio, visuals, space);
    this._shocks(lines, visuals, style, space);
    const built = { meshes, lines, centre, points };
    fitScene(built, space.r);
    return built;
  }

  _low(centre, lines, style, detail, visuals, audio, space) {
    const sub = detail.sub || 0;
    const bass = detail.bass || 0;
    const kickBody = detail.kickBody || 0;
    const body = Math.max(sub, bass, kickBody);
    const hue = style.lowHue;
    const sat = style.sat;
    const spin = visuals.lowPhase;
    const form = style.lowForm || "ellipse";
    if (body > 0.045) {
      const reach = 0.25 + sub * 0.15 + bass * 0.08 + (audio.kick || 0) * 0.03;
      const colour = rgbOf(hue, Math.min(90, sat + 10), 87, Math.min(1, 0.66 + body * 0.34));
      const pair = morphPair(form, this.morphEvery, audio.beatCount || 0, audio.beatPhase || 0);
      const blend = pair.blend;
      if (blend < 1) paintFrame(centre, pair.from, reach * (1 - blend * 0.10), spin, colour, 1 - blend);
      if (blend > 0) paintFrame(centre, pair.to, reach * (0.90 + blend * 0.10), spin, colour, blend);
      space.r = reach;
    }
    const over = Math.max(visuals._bandOver(audio, "sub"), visuals._bandOver(audio, "bass"), visuals._bandOver(audio, "kickBody"));
    if (body > 0.045 && over >= 1) {
      const lobes = 5 + Math.round(bass * 4);
      const amp = 0.03 + Math.min(0.045, over * 0.015);
      const base = space.r + SHELL_GAP;
      space.r = superLoop(lines, lobes, 0.5 + bass, 1.4 + sub, 1.3, base, amp, -spin * 0.55,
        rgbOf(hue + 26, Math.min(100, sat + 14), 72, 0.32));
    }
    space.core = space.r;
    if ((audio.click || 0) > 0.15) {
      const len = 0.05 + audio.click * 0.08;
      const color = [0.95, 0.94, 0.9, audio.click];
      const a0 = space.r;
      const a1 = a0 + len;
      pushLine(lines, [-a1, 0, 0], [-a0, 0, 0], color);
      pushLine(lines, [a0, 0, 0], [a1, 0, 0], color);
      pushLine(lines, [0, -a1, 0], [0, -a0, 0], color);
      pushLine(lines, [0, a0, 0], [0, a1, 0], color);
      pushLine(lines, [0, 0, -a1], [0, 0, -a0], color);
      pushLine(lines, [0, 0, a0], [0, 0, a1], color);
      space.r = a1;
    }
  }

  _mid(meshes, lines, points, style, detail, visuals, audio, space) {
    const low = detail.lowMid || 0;
    const high = detail.highMid || 0;
    const sum = low + high;
    const tilt = sum > 0.02 ? high / sum : 0.5;
    const energy = Math.min(1, sum);
    const overMid = Math.max(visuals._bandOver(audio, "lowMid"), visuals._bandOver(audio, "highMid"));
    const hue = style.midHue + tilt * style.midSpread;
    const sat = style.sat;
    const spin = visuals.midSpin;
    const form = style.midForm || "ribbon";
    const tube = 0.003 + energy * 0.002;
    if ((low > 0.05 || high > 0.05) && form === "pendulum") {
      const band = 0.03 + energy * 0.025;
      const inner = space.r + SHELL_GAP + tube;
      const cord = shellPoints(harmonographPoints(low, high, energy, overMid, spin), inner, band);
      const pos = [];
      const nor = [];
      addShellTube(pos, nor, cord, tube, space.r + SHELL_GAP * 0.5);
      meshes.push({ pos: pos, nor: nor, color: rgbOf(hue + 20, Math.min(100, sat + 18), 72, 1) });
      space.r = inner + band + tube;
    }
    if (energy > 0.1 && form === "spiro") {
      const band = 0.028 + low * 0.02;
      const inner = space.r + SHELL_GAP + tube;
      const cord = shellPoints(spiroPoints(low, high, energy, overMid, spin), inner, band);
      const pos = [];
      const nor = [];
      addShellTube(pos, nor, cord, tube, space.r + SHELL_GAP * 0.5);
      meshes.push({ pos: pos, nor: nor, color: rgbOf(hue, Math.min(100, sat + 24), 78, 1) });
      space.r = inner + band + tube;
    }
    if (overMid > 0.06) {
      const count = Math.min(3, Math.ceil(overMid));
      const color = rgbOf(hue, sat, 80, 0.45);
      for (let i = 0; i < count; i++) {
        const radius = space.r + SHELL_GAP + i * 0.045;
        addLoop(lines, radius, color, "xz", spin * 0.2 + i * 0.35);
        space.r = radius;
      }
    }
    if (form === "spiro" || form === "pendulum") return;
    if (energy < (form === "ribbon" ? 0.16 : 0.1)) return;
    if (form === "polygon") {
      const sides = 3 + Math.round(tilt * 5);
      const height = 0.03 + energy * 0.045;
      const radius = space.r + SHELL_GAP + height;
      edgePrism(lines, sides, radius, height, spin, rgbOf(hue, sat, 72, 0.9));
      space.r = Math.hypot(radius, height);
      return;
    }
    if (form === "orbit") {
      const count = Math.max(3, Math.round((3 + tilt * 5) * style.density));
      const color = rgbOf(hue, sat, 74, 0.85);
      const dots = [];
      let outer = space.r;
      for (let i = 0; i < count; i++) {
        const incline = (i / count) * Math.PI * (0.35 + tilt * 0.5);
        const radius = space.r + SHELL_GAP + i * (0.045 + energy * 0.012);
        const ang = spin * (0.7 + i * 0.12);
        addLoop(lines, radius, rgbOf(hue, sat * 0.6, 70, 0.4), "xz", incline);
        const p = rotX([Math.cos(ang) * radius, 0, Math.sin(ang) * radius], incline);
        dots.push(p[0], p[1], p[2]);
        outer = radius;
      }
      points.push({ verts: dots, color: color, size: 7 });
      space.r = outer;
      return;
    }
    const amp = 0.028 + energy * 0.05;
    const width = 0.003 + (1 - tilt) * 0.003;
    const radius = space.r + SHELL_GAP + amp + width;
    const pos = [];
    const nor = [];
    addRibbon(pos, nor, ribbonPoints(tilt, energy, spin, radius), width);
    meshes.push({ pos: pos, nor: nor, color: rgbOf(hue, Math.min(100, sat + 16), 68, 1) });
    space.r = Math.hypot(radius + amp, amp * 0.8) + width;
  }

  _high(meshes, lines, points, style, detail, visuals, audio, dt, space) {
    const presence = detail.presence || 0;
    const air = detail.air || 0;
    const highThere = presence > 0.04 || air > 0.04;
    const form = style.highForm || "ticks";
    const hue = style.highHue;
    const over = Math.max(visuals._bandOver(audio, "presence"), visuals._bandOver(audio, "air"), visuals._bandOver(audio, "kickClick"));
    if (highThere && form !== "sunflower") {
      const placed = phyllotaxisPoints(presence, air, style, visuals.airSpin, over, false, space.r + SHELL_GAP);
      points.push({ verts: placed.verts, color: rgbOf(hue, Math.min(100, style.highSat + 30), 86, 0.9), size: 2.5 + air * 1.2 });
      space.r = placed.outer;
    }
    if (form === "sunflower") {
      if (highThere) {
        const placed = phyllotaxisPoints(presence, air, style, visuals.airSpin, over, true, space.r + SHELL_GAP);
        points.push({ verts: placed.verts, color: rgbOf(hue, Math.min(100, style.highSat + 36), 88, 1), size: 3 + air * 1.5 });
        space.r = placed.outer;
      }
      return;
    }
    if (form === "rain") {
      const inner = space.r + SHELL_GAP;
      this._rain(lines, presence, air, hue, style, dt, inner);
      space.r = Math.hypot(inner + 0.28 + presence * 0.1, 0.42);
      return;
    }
    if (form === "shards") {
      if (highThere) space.r = this._shards(meshes, presence, air, hue, style, visuals.airSpin, space.r + SHELL_GAP);
      return;
    }
    if (!highThere) return;
    const ticks = Math.max(18, Math.round(64 * style.density));
    const color = rgbOf(hue, style.highSat, 86, 0.75);
    const r0 = space.r + SHELL_GAP;
    let far = r0;
    for (let i = 0; i < ticks; i++) {
      const t = i / ticks;
      const az = visuals.airSpin + t * Math.PI * 2;
      const el = ((i % 9) / 8 - 0.5) * 0.9;
      const gate = 0.5 + 0.5 * Math.sin(t * Math.PI * 18 + visuals.airSpin * 2);
      const amp = presence * (1 - t % 0.08) + air * gate;
      if (amp < 0.08) continue;
      const dir = sphereDir(az, el);
      const len = (0.025 + presence * 0.09 + air * 0.05) * amp;
      pushLine(lines, scale3(dir, r0), scale3(dir, r0 + len), color);
      if (r0 + len > far) far = r0 + len;
    }
    space.r = far;
    this._sparks(points, air, hue, style, dt, far);
  }

  _shards(meshes, presence, air, hue, style, spin, r0) {
    const count = Math.round((8 + presence * 12) * style.density);
    const pos = [];
    const nor = [];
    const len = 0.05 + presence * 0.14 + air * 0.06;
    for (let i = 0; i < count; i++) {
      const az = spin * 0.2 + i * 2.399;
      const el = ((i % 7) - 3) * 0.14;
      const dir = sphereDir(az, el);
      const side = sphereDir(az + 0.35, el + 0.12);
      const a = scale3(dir, r0);
      const b = scale3(dir, r0 + len);
      const c = scale3(side, r0 + len * 0.62);
      tri(pos, nor, a, b, c);
      tri(pos, nor, a, c, b);
    }
    meshes.push({ pos: pos, nor: nor, color: rgbOf(hue, style.highSat + 8, 74, 1) });
    return r0 + len;
  }

  _rain(lines, presence, air, hue, style, dt, inner) {
    const band = 0.2 + presence * 0.1;
    const spawn = Math.floor((presence + air) * 5 * style.density);
    for (let i = 0; i < spawn; i++) {
      this.drops.push({
        ang: Math.random() * Math.PI * 2,
        u: Math.random(),
        y: 0.28 + Math.random() * 0.16,
        len: 0.035 + presence * 0.07,
        vy: (0.4 + air * 1.1) * style.motion,
        life: 0.55,
        age: 0,
      });
    }
    if (this.drops.length > 180) this.drops.splice(0, this.drops.length - 180);
    const color = rgbOf(hue, style.highSat + 16, 82, 0.75);
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const drop = this.drops[i];
      drop.age += dt;
      drop.y -= drop.vy * dt;
      if (drop.age >= drop.life || drop.y < -0.45) {
        this.drops.splice(i, 1);
        continue;
      }
      const rad = inner + drop.u * band;
      const x = Math.cos(drop.ang) * rad;
      const z = Math.sin(drop.ang) * rad;
      const fade = 1 - drop.age / drop.life;
      pushLine(lines, [x, drop.y, z], [x, drop.y - drop.len, z], [color[0], color[1], color[2], color[3] * fade]);
    }
  }

  _sparks(points, air, hue, style, dt, clearance) {
    const spawn = air > 0.12 ? Math.floor(air * 4 * style.density) : 0;
    for (let i = 0; i < spawn; i++) {
      const az = Math.random() * Math.PI * 2;
      const el = (Math.random() - 0.5) * 0.9;
      const dir = sphereDir(az, el);
      const speed = 0.15 + Math.random() * 0.35;
      this.sparks.push({
        x: dir[0] * clearance,
        y: dir[1] * clearance,
        z: dir[2] * clearance,
        vx: dir[0] * speed,
        vy: dir[1] * speed,
        vz: dir[2] * speed,
        life: 0.16 + Math.random() * 0.16,
        age: 0,
      });
    }
    if (this.sparks.length > 120) this.sparks.splice(0, this.sparks.length - 120);
    const verts = [];
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const spark = this.sparks[i];
      spark.age += dt;
      if (spark.age >= spark.life) {
        this.sparks.splice(i, 1);
        continue;
      }
      spark.x += spark.vx * dt;
      spark.y += spark.vy * dt;
      spark.z += spark.vz * dt;
      const r = Math.hypot(spark.x, spark.y, spark.z);
      if (r < clearance && r > 1e-4) {
        const s = clearance / r;
        spark.x *= s;
        spark.y *= s;
        spark.z *= s;
      }
      verts.push(spark.x, spark.y, spark.z);
    }
    if (verts.length) points.push({ verts: verts, color: rgbOf(hue, style.highSat, 94, 0.9), size: 3 });
  }

  _crown(lines, audio, visuals, space) {
    const data = audio.freqData;
    if (!data || !data.length) return;
    const hzPerBin = audio.hzPerBin || 5;
    const nyquist = (audio.sampleRate || 44100) / 2;
    const minHz = 30;
    const maxHz = Math.max(minHz * 2, nyquist);
    const bins = 144;
    const sense = audio.sensitivity || { low: 1, mid: 1, high: 1 };
    const floor = audio.listening ? 10 : 36;
    const style = visuals.style;
    const inner = space.r + SHELL_GAP;
    let far = space.r;
    for (let i = 0; i < bins; i++) {
      const t = i / (bins - 1);
      const hz = minHz * Math.pow(maxHz / minHz, t);
      const binIndex = Math.min(data.length - 1, Math.max(1, Math.round(hz / hzPerBin)));
      const norm = Math.max(0, (data[binIndex] - floor) / (255 - floor));
      let gain = sense.mid;
      if (hz < 250) gain = sense.low;
      else if (hz >= 2500) gain = sense.high;
      const g = gain > 0 ? gain : 1;
      const amp = Math.min(1, Math.pow(norm, 1 / g));
      if (amp < 0.045) continue;
      const az = (i / bins) * Math.PI * 2 + visuals.airSpin * 0.08;
      const el = Math.sin(az * 2) * 0.22;
      const dir = sphereDir(az, el);
      const len = 0.03 + Math.pow(amp, 0.85) * 0.16;
      const hue = style.lowHue + t * ((style.highHue - style.lowHue + 360) % 360);
      pushLine(lines, scale3(dir, inner), scale3(dir, inner + len), rgbOf(hue, Math.min(100, style.sat + 30), 70, 0.15 + amp * 0.5));
      if (inner + len > far) far = inner + len;
    }
    space.r = far;
  }

  _shocks(lines, visuals, style, space) {
    const from = Math.max(space.core, 0.04);
    const reach = Math.max(space.r, from + 0.16);
    for (let i = 0; i < visuals.shocks.length; i++) {
      const shock = visuals.shocks[i];
      const p = shock.age / shock.life;
      const radius = from + p * (reach - from);
      const fade = (1 - p) * 0.7;
      const color = rgbOf(style.lowHue, style.sat, 92, fade);
      addLoop(lines, radius, color, "xy", 0);
      addLoop(lines, Math.max(from, radius - SHELL_GAP * 0.6), rgbOf(style.lowHue + 24, style.sat, 80, fade * 0.65), "xz", 0);
      addLoop(lines, Math.max(from, radius - SHELL_GAP), rgbOf(style.lowHue + 48, style.sat, 74, fade * 0.5), "yz", 0);
    }
  }

  _paintMesh(mesh) {
    if (!mesh.pos.length) return;
    const gl = this.gl;
    this._quiet();
    gl.useProgram(this.meshProgram);
    gl.uniformMatrix4fv(this.meshMvp, false, this._mvp);
    gl.uniform4f(this.meshColor, mesh.color[0], mesh.color[1], mesh.color[2], mesh.color[3]);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.meshPos);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh.pos), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(this.meshPosAt);
    gl.vertexAttribPointer(this.meshPosAt, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.meshNor);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh.nor), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(this.meshNorAt);
    gl.vertexAttribPointer(this.meshNorAt, 3, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.pos.length / 3);
  }

  _paintLines(lines, centre = false) {
    if (lines.length < 14) return;
    const gl = this.gl;
    this._quiet();
    gl.useProgram(this.lineProgram);
    gl.uniformMatrix4fv(this.lineMvp, false, this._mvp);
    gl.uniform1f(this.lineDepthFade, centre ? 1 : 0);
    if (centre) {
      const [x, y, z] = this._eye;
      const length = Math.hypot(x, y, z);
      gl.uniform3f(this.lineEyeDir, x / length, y / length, z / length);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(lines), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(this.linePosAt);
    gl.vertexAttribPointer(this.linePosAt, 3, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(this.lineColorAt);
    gl.vertexAttribPointer(this.lineColorAt, 4, gl.FLOAT, false, 28, 12);
    gl.drawArrays(gl.LINES, 0, lines.length / 7);
  }

  _paintPoints(batches) {
    const gl = this.gl;
    if (!batches.length) return;
    this._quiet();
    gl.useProgram(this.pointProgram);
    gl.uniformMatrix4fv(this.pointMvp, false, this._mvp);
    for (let i = 0; i < batches.length; i++) {
      const batch = batches[i];
      if (!batch.verts.length) continue;
      gl.uniform4f(this.pointColor, batch.color[0], batch.color[1], batch.color[2], batch.color[3]);
      gl.uniform1f(this.pointSize, batch.size);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.pointBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(batch.verts), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(this.pointPosAt);
      gl.vertexAttribPointer(this.pointPosAt, 3, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.POINTS, 0, batch.verts.length / 3);
    }
  }

  _drawingPlane(scale) {
    const eye = this._eye;
    const distance = Math.hypot(...eye) || 1;
    const [fx, fy, fz] = eye.map(value => value / distance);
    const [rx, ux, , , ry, uy, , , rz, uz] = this._view;
    const place = distance * 0.5;
    const size = (distance - place) * 0.28 * scale;
    // Shape the graph in layers behind the front-facing artwork.
    return (x, y, depth = 0) => {
      const z = place - depth * size;
      return [
        fx * z + (rx * x - ux * y) * size,
        fy * z + (ry * x - uy * y) * size,
        fz * z + (rz * x - uz * y) * size,
      ];
    };
  }

  _paintDrawn(source, rev, point) {
    const gl = this.gl;
    if (!this.plateProgram) return;
    this._quiet();
    gl.useProgram(this.plateProgram);
    if (!this.plateTexture) {
      this.plateTexture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.plateTexture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    gl.bindTexture(gl.TEXTURE_2D, this.plateTexture);
    if (this.plateRev !== rev) {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      this.plateRev = rev;
    }
    const a = point(-1, -1);
    const b = point(1, -1);
    const c = point(-1, 1);
    const d = point(1, 1);
    const verts = [
      a[0], a[1], a[2], 0, 1,
      b[0], b[1], b[2], 1, 1,
      c[0], c[1], c[2], 0, 0,
      d[0], d[1], d[2], 1, 0,
    ];
    gl.uniformMatrix4fv(this.plateMvp, false, this._mvp);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.plateBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(this.platePosAt);
    gl.vertexAttribPointer(this.platePosAt, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(this.plateUvAt);
    gl.vertexAttribPointer(this.plateUvAt, 2, gl.FLOAT, false, 20, 12);
    gl.uniform1i(this.plateTex, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  _paintHud(source, pulse) {
    if (!source && pulse <= 0.04) return;
    const gl = this.gl;
    this._quiet();
    gl.useProgram(this.hudProgram);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.hudBuf);
    gl.enableVertexAttribArray(this.hudPosAt);
    gl.vertexAttribPointer(this.hudPosAt, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(this.hudUvAt);
    gl.vertexAttribPointer(this.hudUvAt, 2, gl.FLOAT, false, 16, 8);
    gl.uniformMatrix4fv(this.hudMvp, false, this._hud);
    gl.uniform1i(this.hudTex, 0);
    if (source) {
      gl.uniform1f(this.hudUseTex, 1);
      gl.bindTexture(gl.TEXTURE_2D, this.hudTexture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    if (pulse > 0.04) {
      gl.uniform1f(this.hudUseTex, 0);
      gl.uniform4f(this.hudColor, 1, 1, 1, pulse * 0.28);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  _quiet() {
    const gl = this.gl;
    const slots = [
      this.meshPosAt, this.meshNorAt, this.linePosAt, this.lineColorAt,
      this.pointPosAt, this.hudPosAt, this.hudUvAt,
      this.platePosAt, this.plateUvAt,
    ];
    for (let i = 0; i < slots.length; i++) {
      if (slots[i] >= 0) gl.disableVertexAttribArray(slots[i]);
    }
  }

  _boot() {
    const gl = this.gl;
    this.meshProgram = link(gl, [
      "attribute vec3 aPos;",
      "attribute vec3 aNormal;",
      "uniform mat4 uMvp;",
      "varying vec3 vNormal;",
      "void main() {",
      "  vNormal = aNormal;",
      "  gl_Position = uMvp * vec4(aPos, 1.0);",
      "}",
    ].join("\n"), [
      "precision mediump float;",
      "varying vec3 vNormal;",
      "uniform vec4 uColor;",
      "void main() {",
      "  vec3 n = normalize(vNormal);",
      "  if (!gl_FrontFacing) n = -n;",
      "  vec3 light = normalize(vec3(0.32, 0.86, 0.42));",
      "  float shade = 0.2 + 0.8 * max(0.0, dot(n, light));",
      "  float spec = pow(max(0.0, dot(n, light)), 30.0);",
      "  gl_FragColor = vec4(uColor.rgb * shade + vec3(spec * 0.35), uColor.a);",
      "}",
    ].join("\n"));
    this.lineProgram = link(gl, [
      "attribute vec3 aPos;",
      "attribute vec4 aColor;",
      "uniform mat4 uMvp;",
      "uniform vec3 uEyeDir;",
      "uniform float uDepthFade;",
      "varying vec4 vColor;",
      "void main() {",
      "  float front = smoothstep(-0.24, 0.24, dot(aPos, uEyeDir));",
      "  vColor = vec4(aColor.rgb, aColor.a * mix(1.0, mix(0.32, 1.0, front), uDepthFade));",
      "  gl_Position = uMvp * vec4(aPos, 1.0);",
      "}",
    ].join("\n"), [
      "precision mediump float;",
      "varying vec4 vColor;",
      "void main() { gl_FragColor = vColor; }",
    ].join("\n"));
    this.pointProgram = link(gl, [
      "attribute vec3 aPos;",
      "uniform mat4 uMvp;",
      "uniform float uSize;",
      "void main() {",
      "  gl_Position = uMvp * vec4(aPos, 1.0);",
      "  gl_PointSize = uSize;",
      "}",
    ].join("\n"), [
      "precision mediump float;",
      "uniform vec4 uColor;",
      "void main() {",
      "  if (length(gl_PointCoord - vec2(0.5)) > 0.5) discard;",
      "  gl_FragColor = uColor;",
      "}",
    ].join("\n"));
    this.hudProgram = link(gl, [
      "attribute vec2 aPos;",
      "attribute vec2 aUv;",
      "uniform mat4 uMvp;",
      "varying vec2 vUv;",
      "void main() {",
      "  vUv = aUv;",
      "  gl_Position = uMvp * vec4(aPos, 0.0, 1.0);",
      "}",
    ].join("\n"), [
      "precision mediump float;",
      "varying vec2 vUv;",
      "uniform sampler2D uTex;",
      "uniform vec4 uColor;",
      "uniform float uUseTex;",
      "void main() {",
      "  vec4 color = uUseTex > 0.5 ? texture2D(uTex, vUv) : uColor;",
      "  if (color.a < 0.02) discard;",
      "  gl_FragColor = color;",
      "}",
    ].join("\n"));
    if (!this.meshProgram || !this.lineProgram || !this.pointProgram || !this.hudProgram) return false;
    this.meshPosAt = gl.getAttribLocation(this.meshProgram, "aPos");
    this.meshNorAt = gl.getAttribLocation(this.meshProgram, "aNormal");
    this.meshMvp = gl.getUniformLocation(this.meshProgram, "uMvp");
    this.meshColor = gl.getUniformLocation(this.meshProgram, "uColor");
    this.linePosAt = gl.getAttribLocation(this.lineProgram, "aPos");
    this.lineColorAt = gl.getAttribLocation(this.lineProgram, "aColor");
    this.lineMvp = gl.getUniformLocation(this.lineProgram, "uMvp");
    this.lineDepthFade = gl.getUniformLocation(this.lineProgram, "uDepthFade");
    this.lineEyeDir = gl.getUniformLocation(this.lineProgram, "uEyeDir");
    this.pointPosAt = gl.getAttribLocation(this.pointProgram, "aPos");
    this.pointMvp = gl.getUniformLocation(this.pointProgram, "uMvp");
    this.pointColor = gl.getUniformLocation(this.pointProgram, "uColor");
    this.pointSize = gl.getUniformLocation(this.pointProgram, "uSize");
    this.hudPosAt = gl.getAttribLocation(this.hudProgram, "aPos");
    this.hudUvAt = gl.getAttribLocation(this.hudProgram, "aUv");
    this.hudMvp = gl.getUniformLocation(this.hudProgram, "uMvp");
    this.hudTex = gl.getUniformLocation(this.hudProgram, "uTex");
    this.hudColor = gl.getUniformLocation(this.hudProgram, "uColor");
    this.hudUseTex = gl.getUniformLocation(this.hudProgram, "uUseTex");
    this.meshPos = gl.createBuffer();
    this.meshNor = gl.createBuffer();
    this.lineBuf = gl.createBuffer();
    this.pointBuf = gl.createBuffer();
    this.hudBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.hudBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      -0.5, -0.5, 0, 0,
      0.5, -0.5, 1, 0,
      -0.5, 0.5, 0, 1,
      0.5, 0.5, 1, 1,
    ]), gl.STATIC_DRAW);
    this.plateProgram = link(gl, [
      "attribute vec3 aPos;",
      "attribute vec2 aUv;",
      "uniform mat4 uMvp;",
      "varying vec2 vUv;",
      "void main() {",
      "  vUv = aUv;",
      "  gl_Position = uMvp * vec4(aPos, 1.0);",
      "}",
    ].join("\n"), [
      "precision mediump float;",
      "varying vec2 vUv;",
      "uniform sampler2D uTex;",
      "void main() {",
      "  vec4 color = texture2D(uTex, vUv);",
      "  if (color.a < 0.05) discard;",
      "  gl_FragColor = color;",
      "}",
    ].join("\n"));
    if (this.plateProgram) {
      this.platePosAt = gl.getAttribLocation(this.plateProgram, "aPos");
      this.plateUvAt = gl.getAttribLocation(this.plateProgram, "aUv");
      this.plateMvp = gl.getUniformLocation(this.plateProgram, "uMvp");
      this.plateTex = gl.getUniformLocation(this.plateProgram, "uTex");
      this.plateBuf = gl.createBuffer();
    }
    this.hudTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.hudTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this._proj = new Float32Array(16);
    this._view = new Float32Array(16);
    this._mvp = new Float32Array(16);
    this._hud = new Float32Array([
      2, 0, 0, 0,
      0, 2, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]);
    return true;
  }

  _bindPointer() {
    const canvas = this.canvas;
    const self = this;
    canvas.addEventListener("pointerdown", function (event) {
      if (!self.enabled || event.button !== 0) return;
      self.dragging = true;
      self.lastX = event.clientX;
      self.lastY = event.clientY;
      try { canvas.setPointerCapture(event.pointerId); } catch (error) {}
    });
    canvas.addEventListener("pointermove", function (event) {
      if (!self.dragging) return;
      const dx = event.clientX - self.lastX;
      const dy = event.clientY - self.lastY;
      self.lastX = event.clientX;
      self.lastY = event.clientY;
      self.yaw -= dx * 0.005;
      self.pitch = Math.max(-1.05, Math.min(1.05, self.pitch - dy * 0.004));
    });
    function end() { self.dragging = false; }
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
    canvas.addEventListener("wheel", function (event) {
      if (!self.enabled) return;
      event.preventDefault();
      let delta = event.deltaY;
      if (event.deltaMode === 1) delta *= 32;
      else if (event.deltaMode === 2) delta *= 240;
      self.setZoom(self.zoom * Math.exp(-delta * 0.0016));
    }, { passive: false });
    let pinchZoom = 1;
    canvas.addEventListener("gesturestart", function (event) {
      if (!self.enabled) return;
      event.preventDefault();
      pinchZoom = self.zoom;
    });
    canvas.addEventListener("gesturechange", function (event) {
      if (!self.enabled) return;
      event.preventDefault();
      self.setZoom(pinchZoom * event.scale);
    });
  }
}

function link(gl, vsSource, fsSource) {
  const vs = compile(gl, gl.VERTEX_SHADER, vsSource);
  const fs = compile(gl, gl.FRAGMENT_SHADER, fsSource);
  if (!vs || !fs) return null;
  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  return program;
}

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return null;
  return shader;
}

const SHELL_GAP = 0.1;
const SCENE_FIT = 0.9;

function fitScene(built, outer) {
  if (!(outer > 0.02)) return;
  const s = SCENE_FIT / outer;
  const meshes = built.meshes;
  for (let i = 0; i < meshes.length; i++) {
    const pos = meshes[i].pos;
    for (let k = 0; k < pos.length; k++) pos[k] *= s;
  }
  for (const lines of [built.lines, built.centre]) {
    for (let k = 0; k < lines.length; k += 7) {
      lines[k] *= s;
      lines[k + 1] *= s;
      lines[k + 2] *= s;
    }
  }
  const batches = built.points;
  for (let i = 0; i < batches.length; i++) {
    const verts = batches[i].verts;
    for (let k = 0; k < verts.length; k++) verts[k] *= s;
  }
}

function shellPoints(points, inner, band) {
  let maxR = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const r = Math.hypot(p[0], p[1], p[2]);
    if (r > maxR) maxR = r;
  }
  if (maxR < 1e-4) maxR = 1;
  const out = [];
  let lx = 0;
  let ly = 1;
  let lz = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const r = Math.hypot(p[0], p[1], p[2]);
    if (r > 1e-4) {
      lx = p[0] / r;
      ly = p[1] / r;
      lz = p[2] / r;
    }
    const nr = inner + (r / maxR) * band;
    out.push([lx * nr, ly * nr, lz * nr]);
  }
  return out;
}

function addShellTube(pos, nor, points, radius, limit) {
  let run = [];
  function flush() {
    if (run.length > 1) addTube(pos, nor, run, radius);
    run = [];
  }
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (run.length) {
      const a = run[run.length - 1];
      const mid = Math.hypot((a[0] + p[0]) * 0.5, (a[1] + p[1]) * 0.5, (a[2] + p[2]) * 0.5);
      if (mid < limit) flush();
    }
    run.push(p);
  }
  flush();
}

function superLoop(lines, m, n1, n2, n3, base, amp, spin, color) {
  const steps = 160;
  let peak = 0.001;
  const rs = new Array(steps + 1);
  for (let i = 0; i <= steps; i++) {
    const r = superR((i / steps) * Math.PI * 2, m, n1, n2, n3);
    rs[i] = r;
    if (r > peak) peak = r;
  }
  let prev = null;
  for (let i = 0; i <= steps; i++) {
    const phi = (i / steps) * Math.PI * 2;
    const rad = base + (rs[i] / peak) * amp;
    const y = Math.sin(phi * Math.max(1, m) * 0.5) * amp * 0.12;
    const p = spinY(Math.cos(phi) * rad, y, Math.sin(phi) * rad, spin);
    if (prev) pushLine(lines, prev, p, color);
    prev = p;
  }
  return Math.hypot(base + amp, amp * 0.12);
}

function rgbOf(h, s, l, a) {
  h = ((h % 360) + 360) % 360 / 360;
  s = Math.max(0, Math.min(100, s)) / 100;
  l = Math.max(0, Math.min(100, l)) / 100;
  if (s === 0) return [l, l, l, a];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  function ch(t) {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 0.5) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  }
  return [ch(h + 1 / 3), ch(h), ch(h - 1 / 3), a];
}

function superR(phi, m, n1, n2, n3) {
  const c = Math.pow(Math.abs(Math.cos((m * phi) / 4)), n2);
  const s = Math.pow(Math.abs(Math.sin((m * phi) / 4)), n3);
  let r = Math.pow(c + s, -1 / Math.max(0.15, n1));
  if (!isFinite(r)) r = 0;
  return Math.max(0, Math.min(r, 2.2));
}

function spinY(x, y, z, a) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [x * c + z * s, y, -x * s + z * c];
}

function rotX(p, a) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c];
}

function sphereDir(az, el) {
  const c = Math.cos(el);
  return [Math.cos(az) * c, Math.sin(el), Math.sin(az) * c];
}

function scale3(v, s) {
  return [v[0] * s, v[1] * s, v[2] * s];
}

function norm3(x, y, z) {
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

function sideDir(tx, ty, tz) {
  let x = -tz;
  let y = 0;
  let z = tx;
  let len = Math.hypot(x, y, z);
  if (len < 1e-4) return norm3(ty, -tx, 0);
  return [x / len, y / len, z / len];
}

function tri(pos, nor, a, b, c) {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz);
  if (len < 1e-6) return;
  nx /= len; ny /= len; nz /= len;
  pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  nor.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
}

function surface(nu, nv, sample, pos, nor) {
  const cols = nu + 1;
  const grid = new Array((nu + 1) * (nv + 1));
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) grid[j * cols + i] = sample(i / nu, j / nv);
  }
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = grid[j * cols + i];
      const b = grid[j * cols + i + 1];
      const c = grid[(j + 1) * cols + i];
      const d = grid[(j + 1) * cols + i + 1];
      tri(pos, nor, a, c, b);
      tri(pos, nor, b, c, d);
    }
  }
}

function addEllipsoid(pos, nor, rx, ry, rz, spin) {
  surface(36, 20, function (u, v) {
    const th = u * Math.PI * 2;
    const ph = (v - 0.5) * Math.PI;
    const c = Math.cos(ph);
    return spinY(Math.cos(th) * c * rx, Math.sin(ph) * ry, Math.sin(th) * c * rz, spin);
  }, pos, nor);
}

const FRAME_IDS = ["ellipse", "block", "ring", "flower", "star", "die"];
const CENTRE_FRAMES = Object.fromEntries(FRAME_IDS.map(id => [id, buildFrame(id)]));

function morphEase(count, phase, every) {
  const pos = (count % every) + phase;
  const span = every === 1 ? 0.72 : Math.min(every * 0.5, 2);
  const start = every - span;
  if (pos <= start) return 0;
  const t = Math.min(1, (pos - start) / span);
  return t * t * (3 - 2 * t);
}

function morphPair(form, every, count, phase) {
  const start = Math.max(0, FRAME_IDS.indexOf(form));
  if (!every) return { from: FRAME_IDS[start], to: FRAME_IDS[start], blend: 0 };
  const slot = Math.floor(count / every);
  return {
    from: FRAME_IDS[(start + slot) % FRAME_IDS.length],
    to: FRAME_IDS[(start + slot + 1) % FRAME_IDS.length],
    blend: morphEase(count, phase, every),
  };
}

function buildFrame(id) {
  const segments = [];
  const tau = Math.PI * 2;
  function outline(count, point, opacity = 1) {
    let a = point(0);
    for (let i = 1; i <= count; i++) {
      const b = point(i % count / count);
      segments.push([a, b, opacity]);
      a = b;
    }
  }

  if (id === "ellipse") {
    // A few structural curves keep the ellipsoid legible from any angle.
    for (const height of [-0.36, 0, 0.36]) {
      const width = Math.sqrt(1 - Math.pow(height / 0.76, 2));
      outline(56, t => [width * Math.cos(tau * t), height, width * 0.85 * Math.sin(tau * t)], height ? 0.50 : 1);
    }
    for (let i = 0; i < 2; i++) {
      const axis = i * Math.PI / 2;
      outline(56, t => [Math.cos(axis) * Math.cos(tau * t), 0.76 * Math.sin(tau * t), Math.sin(axis) * 0.85 * Math.cos(tau * t)], 0.82);
    }
  } else if (id === "block") {
    const corner = [[1, 0.69], [0.69, 1], [-0.69, 1], [-1, 0.69], [-1, -0.69], [-0.69, -1], [0.69, -1], [1, -0.69]];
    const rim = (t, y) => {
      const [x, z] = corner[Math.round(t * 8) % 8];
      return [x * 0.62, y, z * 0.62];
    };
    outline(8, t => rim(t, -0.62));
    outline(8, t => rim(t, 0.62));
    for (let i = 0; i < 8; i++) segments.push([rim(i / 8, -0.62), rim(i / 8, 0.62), i % 2 ? 0.65 : 0.92]);
  } else if (id === "ring") {
    const tube = (a, b) => [
      (0.76 + 0.19 * Math.cos(b)) * Math.cos(a),
      0.19 * Math.sin(b),
      (0.76 + 0.19 * Math.cos(b)) * Math.sin(a),
    ];
    for (let i = 0; i < 4; i++) outline(64, t => tube(tau * t, i * tau / 4), i % 2 ? 0.60 : 1);
    for (let i = 0; i < 6; i++) outline(18, t => tube(i * tau / 6, tau * t), 0.63);
  } else if (id === "flower" || id === "star") {
    const flower = id === "flower";
    const petal = (t, y) => {
      const a = t * tau;
      const r = flower ? 0.69 + Math.cos(a * 5) * 0.25 : Math.round(t * 10) % 2 ? 0.45 : 0.96;
      return [Math.cos(a) * r, y, Math.sin(a) * r];
    };
    const height = flower ? 0.16 : 0.23;
    outline(flower ? 100 : 10, t => petal(t, height));
    outline(flower ? 100 : 10, t => petal(t, -height), 0.7);
    for (let i = 0; i < 5; i++) segments.push([petal(i / 5, -height), petal(i / 5, height), 0.86]);
  } else {
    // An icosahedron has 30 edges. Each is drawn once without face diagonals.
    const phi = (1 + Math.sqrt(5)) / 2;
    const verts = [
      [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
      [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
      [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
    ];
    const radius = Math.hypot(1, phi);
    for (let i = 0; i < verts.length; i++) {
      for (let j = i + 1; j < verts.length; j++) {
        const a = verts[i], b = verts[j];
        if (Math.abs(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) - 2) < 1e-6) {
          segments.push([scale3(a, 1 / radius), scale3(b, 1 / radius), 0.9]);
        }
      }
    }
  }
  return segments;
}

function forEachFrameEdge(id, reach, spin, emit) {
  const slice = id === "ring" || id === "flower" || id === "star";
  const yaw = Math.cos(spin);
  const yawSin = Math.sin(spin);
  const pitch = slice ? 0.58 : 0.12;
  const tilt = Math.cos(pitch);
  const tiltSin = Math.sin(pitch);
  function vertex([x, y, z]) {
    const px = x * yaw - z * yawSin;
    const pz = x * yawSin + z * yaw;
    return [px * reach, (y * tilt - pz * tiltSin) * reach, (y * tiltSin + pz * tilt) * reach];
  }
  for (const [a, b, opacity] of CENTRE_FRAMES[id]) {
    emit(vertex(a), vertex(b), opacity);
  }
}

function paintFrame(lines, id, reach, spin, colour, fade) {
  forEachFrameEdge(id, reach, spin, (a, b, opacity) => {
    pushLine(lines, a, b, [colour[0], colour[1], colour[2], colour[3] * fade * opacity]);
  });
}

function superPeak(m, n1, n2, n3) {
  let max = 0.001;
  const steps = 36;
  for (let j = 0; j <= steps; j++) {
    const phi = (j / steps - 0.5) * Math.PI;
    const r2 = superR(phi, m, n1, n2, n3);
    const sp = Math.sin(phi);
    const cp = Math.cos(phi);
    for (let i = 0; i < steps; i++) {
      const theta = (i / steps) * Math.PI * 2;
      const r1 = superR(theta, m, n1, n2, n3);
      const r = Math.hypot(r1 * Math.cos(theta) * r2 * cp, r2 * sp, r1 * Math.sin(theta) * r2 * cp);
      if (r > max) max = r;
    }
  }
  return max;
}

function addSuperformula(pos, nor, m, n1, n2, n3, reach, spin) {
  const scale = reach / superPeak(m, n1, n2, n3);
  surface(48, 24, function (u, v) {
    const theta = u * Math.PI * 2;
    const phi = (v - 0.5) * Math.PI;
    const r1 = superR(theta, m, n1, n2, n3);
    const r2 = superR(phi, m, n1, n2, n3);
    const cp = Math.cos(phi);
    return spinY(
      r1 * Math.cos(theta) * r2 * cp * scale,
      r2 * Math.sin(phi) * scale,
      r1 * Math.sin(theta) * r2 * cp * scale,
      spin
    );
  }, pos, nor);
}

function addBox(pos, nor, sx, sy, sz, spin) {
  const p = [
    [-sx, -sy, -sz], [sx, -sy, -sz], [sx, sy, -sz], [-sx, sy, -sz],
    [-sx, -sy, sz], [sx, -sy, sz], [sx, sy, sz], [-sx, sy, sz],
  ].map(function (v) { return spinY(v[0], v[1], v[2], spin); });
  const faces = [
    [0, 1, 2, 3], [5, 4, 7, 6], [0, 4, 5, 1],
    [3, 2, 6, 7], [0, 3, 7, 4], [1, 5, 6, 2],
  ];
  for (let i = 0; i < faces.length; i++) {
    const f = faces[i];
    tri(pos, nor, p[f[0]], p[f[1]], p[f[2]]);
    tri(pos, nor, p[f[0]], p[f[2]], p[f[3]]);
  }
}

function edgePrism(lines, sides, radius, height, spin, color) {
  const top = [];
  const bot = [];
  for (let i = 0; i < sides; i++) {
    const a = spin + (i / sides) * Math.PI * 2;
    top.push([Math.cos(a) * radius, height, Math.sin(a) * radius]);
    bot.push([Math.cos(a) * radius, -height, Math.sin(a) * radius]);
  }
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    pushLine(lines, top[i], top[j], color);
    pushLine(lines, bot[i], bot[j], color);
    pushLine(lines, top[i], bot[i], color);
  }
}

function edgeBox(lines, sx, sy, sz, spin, color) {
  const p = [
    [-sx, -sy, -sz], [sx, -sy, -sz], [sx, sy, -sz], [-sx, sy, -sz],
    [-sx, -sy, sz], [sx, -sy, sz], [sx, sy, sz], [-sx, sy, sz],
  ].map(function (v) { return spinY(v[0], v[1], v[2], spin); });
  const edges = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let i = 0; i < edges.length; i++) pushLine(lines, p[edges[i][0]], p[edges[i][1]], color);
}

function addPrism(pos, nor, sides, radius, height, spin) {
  const top = [];
  const bot = [];
  for (let i = 0; i < sides; i++) {
    const a = spin + (i / sides) * Math.PI * 2;
    top.push([Math.cos(a) * radius, height, Math.sin(a) * radius]);
    bot.push([Math.cos(a) * radius, -height, Math.sin(a) * radius]);
  }
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    tri(pos, nor, [0, height, 0], top[i], top[j]);
    tri(pos, nor, [0, -height, 0], bot[j], bot[i]);
    tri(pos, nor, bot[i], bot[j], top[i]);
    tri(pos, nor, top[i], bot[j], top[j]);
  }
}

function addTube(pos, nor, points, radius) {
  const n = points.length;
  if (n < 2) return;
  const frames = [];
  for (let i = 0; i < n; i++) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(n - 1, i + 1)];
    const side = sideDir(next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]);
    const up = norm3(
      (next[1] - prev[1]) * side[2] - (next[2] - prev[2]) * side[1],
      (next[2] - prev[2]) * side[0] - (next[0] - prev[0]) * side[2],
      (next[0] - prev[0]) * side[1] - (next[1] - prev[1]) * side[0]
    );
    frames.push({ p: points[i], s: side, u: up });
  }
  for (let i = 0; i < n - 1; i++) {
    const a = rail(frames[i], radius);
    const b = rail(frames[i + 1], radius);
    for (let k = 0; k < 4; k++) {
      const k2 = (k + 1) % 4;
      tri(pos, nor, a[k], a[k2], b[k]);
      tri(pos, nor, b[k], a[k2], b[k2]);
    }
  }
}

function rail(frame, radius) {
  const p = frame.p;
  const s = frame.s;
  const u = frame.u;
  return [
    [p[0] + s[0] * radius, p[1] + s[1] * radius, p[2] + s[2] * radius],
    [p[0] + u[0] * radius, p[1] + u[1] * radius, p[2] + u[2] * radius],
    [p[0] - s[0] * radius, p[1] - s[1] * radius, p[2] - s[2] * radius],
    [p[0] - u[0] * radius, p[1] - u[1] * radius, p[2] - u[2] * radius],
  ];
}

function addRibbon(pos, nor, points, width) {
  const n = points.length;
  if (n < 2) return;
  const left = [];
  const right = [];
  for (let i = 0; i < n; i++) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(n - 1, i + 1)];
    const side = sideDir(next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]);
    const p = points[i];
    left.push([p[0] + side[0] * width, p[1] + side[1] * width, p[2] + side[2] * width]);
    right.push([p[0] - side[0] * width, p[1] - side[1] * width, p[2] - side[2] * width]);
  }
  for (let i = 0; i < n - 1; i++) {
    tri(pos, nor, left[i], right[i], left[i + 1]);
    tri(pos, nor, right[i], right[i + 1], left[i + 1]);
  }
}

function ribbonPoints(tilt, energy, spin, radius) {
  const lobes = 2.2 + tilt * 4.4;
  const amp = 0.028 + energy * 0.05;
  const points = [];
  const steps = 96;
  for (let i = 0; i <= steps; i++) {
    const ang = spin + (i / steps) * Math.PI * 2;
    const wave = Math.sin(lobes * ang * 2);
    const r = radius + amp * wave;
    points.push([Math.cos(ang) * r, amp * Math.cos(lobes * ang * 2) * 0.8, Math.sin(ang) * r]);
  }
  return points;
}

function harmonographPoints(low, high, energy, over, phase) {
  const f1 = 2 + low * 3;
  const f2 = 3 + high * 4;
  const f3 = 2.4 + (low + high) * 2.2;
  const damp = 0.12 + (1 - Math.min(1, energy)) * 0.28;
  const scale = 0.32 + Math.min(1, energy) * 0.3;
  const cycles = 6 + Math.min(8, over || 0) * 2.2;
  const steps = Math.round(280 + Math.min(4, over || 0) * 40);
  const points = [];
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * cycles;
    const env = Math.exp(-damp * (i / steps) * 4);
    const x = (Math.sin(f1 * t + phase) + Math.sin((f1 + 1) * t) * (0.35 + high)) * env * scale;
    const z = (Math.sin(f2 * t) + Math.sin((f2 * 0.5 + 1) * t + 0.8) * (0.35 + low)) * env * scale;
    const y = (Math.sin(f3 * t + phase * 0.6) + Math.sin((f3 + 0.5) * t) * 0.28) * env * scale;
    points.push([x, y, z]);
  }
  return points;
}

function spiroPoints(low, high, energy, over, spin) {
  const R = 7;
  const r = 2 + Math.round(high * 3);
  const d = 2.2 + low * 4.5;
  const scale = 0.078 * (0.85 + energy * 0.35);
  const turns = R / r + Math.min(6, over || 0) * 1.6;
  const steps = Math.min(520, Math.round(240 + turns * 24));
  const k = (R - r) / r;
  const points = [];
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2 * turns + spin * 0.15;
    points.push([
      scale * ((R - r) * Math.cos(t) + d * Math.cos(k * t)),
      scale * d * Math.sin(k * t) * 0.62,
      scale * ((R - r) * Math.sin(t) - d * Math.sin(k * t)),
    ]);
  }
  return points;
}

function phyllotaxisPoints(presence, air, style, spin, over, sphere, inner) {
  const golden = Math.PI * (3 - Math.sqrt(5));
  const diverge = golden + (air - presence) * 0.08;
  const count = Math.max(16, Math.round((28 + (air + presence) * 70) * style.density));
  const verts = [];
  const floor = inner;
  if (sphere) {
    const reach = floor + 0.02;
    for (let i = 0; i < count; i++) {
      const y = count < 2 ? 0 : 1 - (i / (count - 1)) * 2;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const ang = i * diverge + spin * 0.2;
      verts.push(Math.cos(ang) * r * reach, y * reach, Math.sin(ang) * r * reach);
    }
    return { verts: verts, outer: reach };
  }
  const band = 0.08 + presence * 0.12;
  let outer = floor;
  for (let i = 0; i < count; i++) {
    const ang = i * diverge + spin * 0.2;
    const rad = floor + Math.sqrt(i / count) * band;
    const y = (rad - floor) * 0.16;
    verts.push(Math.cos(ang) * rad, y, Math.sin(ang) * rad);
    if (rad > outer) outer = rad;
  }
  if (over > 0.12) {
    const dots = Math.min(24, 6 + Math.round(over * 6));
    const ring = outer + SHELL_GAP * 0.65;
    for (let i = 0; i < dots; i++) {
      const ang = spin + (i / dots) * Math.PI * 2;
      verts.push(Math.cos(ang) * ring, 0.02, Math.sin(ang) * ring);
    }
    outer = ring;
  }
  return { verts: verts, outer: outer };
}

function pushLine(lines, a, b, color) {
  lines.push(a[0], a[1], a[2], color[0], color[1], color[2], color[3]);
  lines.push(b[0], b[1], b[2], color[0], color[1], color[2], color[3]);
}

function addLoop(lines, radius, color, axis, tilt) {
  const steps = 64;
  for (let i = 0; i < steps; i++) {
    const a0 = (i / steps) * Math.PI * 2;
    const a1 = ((i + 1) / steps) * Math.PI * 2;
    let p0 = ringPoint(radius, a0, axis);
    let p1 = ringPoint(radius, a1, axis);
    if (tilt) {
      p0 = rotX(p0, tilt);
      p1 = rotX(p1, tilt);
    }
    pushLine(lines, p0, p1, color);
  }
}

function ringPoint(radius, angle, axis) {
  const c = Math.cos(angle) * radius;
  const s = Math.sin(angle) * radius;
  if (axis === "xz") return [c, 0, s];
  if (axis === "yz") return [0, c, s];
  return [c, s, 0];
}

function perspective(out, fov, aspect, near, far) {
  const f = 1 / Math.tan(fov / 2);
  out[0] = f / aspect; out[1] = 0; out[2] = 0; out[3] = 0;
  out[4] = 0; out[5] = f; out[6] = 0; out[7] = 0;
  out[8] = 0; out[9] = 0; out[10] = (far + near) / (near - far); out[11] = -1;
  out[12] = 0; out[13] = 0; out[14] = (2 * far * near) / (near - far); out[15] = 0;
  return out;
}

function lookAt(out, ex, ey, ez) {
  let fx = -ex;
  let fy = -ey;
  let fz = -ez;
  let fl = Math.hypot(fx, fy, fz) || 1;
  fx /= fl; fy /= fl; fz /= fl;
  let sx = -fz;
  let sy = 0;
  let sz = fx;
  const sl = Math.hypot(sx, sy, sz) || 1;
  sx /= sl; sy /= sl; sz /= sl;
  const ux = sy * fz - sz * fy;
  const uy = sz * fx - sx * fz;
  const uz = sx * fy - sy * fx;
  out[0] = sx; out[4] = sy; out[8] = sz; out[12] = -(sx * ex + sy * ey + sz * ez);
  out[1] = ux; out[5] = uy; out[9] = uz; out[13] = -(ux * ex + uy * ey + uz * ez);
  out[2] = -fx; out[6] = -fy; out[10] = -fz; out[14] = fx * ex + fy * ey + fz * ez;
  out[3] = 0; out[7] = 0; out[11] = 0; out[15] = 1;
  return out;
}

function multiply(out, a, b) {
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[k * 4 + row] * b[col * 4 + k];
      out[col * 4 + row] = sum;
    }
  }
  return out;
}
