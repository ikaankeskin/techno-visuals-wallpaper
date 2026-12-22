// The same canvases as Studio, hosted separately so the desktop owns its animation.
(function () {
  const stage = document.getElementById("stage");
  const visuals = new TechnoVisuals(stage);
  visuals.showHud = false;
  const view = new TechnoView(document.getElementById("view3d"));
  visuals.attachView(view);
  const audio = new TechnoAudio();
  let applied = null;
  let renderScale = window.devicePixelRatio || 1;
  let renderPixels = null;
  let configuration = 0;
  let styleKey = "";
  let pictureKey = "";
  let pictureIsPhoto = false;
  let last = 0;
  let lastInputAt = -Infinity;
  let input = null;
  let spectrum = null;
  let sourceType = "";
  const micGainDb = 20 * Math.log10(MICROPHONE_ANALYSIS_GAIN);
  const analyser = {
    getFloatFrequencyData(target) {
      for (let i = 0; i < target.length; i++) {
        target[i] = spectrum[i] ? spectrum[i] * 0.5 - 100 + micGainDb : -100;
      }
    },
  };
  const ambientClock = performance.now();

  function resizeFromHost(scale, pixels) {
    const nextScale = pixels ? scale : Math.min(2, Math.max(window.devicePixelRatio || 1, scale || 1));
    if (nextScale === renderScale && pixels?.width === renderPixels?.width && pixels?.height === renderPixels?.height) return;
    renderScale = nextScale;
    renderPixels = pixels;
    visuals.resize(renderScale, renderPixels);
  }

  window.technoConfigureWallpaper = async function (scene, scale, pixels) {
    if (!scene?.settings?.baseStyle || !scene.settings.appearance) return false;
    const requested = ++configuration;
    applied = scene;
    last = 0;
    input = null;
    spectrum = null;
    sourceType = "";
    audio.freqData = null;
    audio._resetAnalysis();
    const { appearance, baseStyle } = scene.settings;
    const use3d = scene.view === "3d" && view.ok;
    view.setEnabled(use3d);
    visuals.use3d = use3d;
    visuals.bandsOn = scene.view === "bands";
    stage.hidden = use3d;
    view.yaw = appearance.yaw;
    view.pitch = appearance.pitch;
    view.setZoom(appearance.zoom);
    view.setAuto(appearance.orbit);
    view.setMorph(appearance.morphEvery);
    for (const channel of ["low", "mid", "high"]) audio.setSensitivity(channel, appearance.sensitivity[channel]);
    visuals.setStyle(scene.activeStyle || baseStyle);
    renderScale = 0;
    resizeFromHost(scale, pixels);
    styleKey = "";
    visuals.drawingSize = scene.drawingSize;
    const source = scene.drawing || "";
    if (pictureKey !== source || pictureIsPhoto !== scene.drawingPhoto) {
      visuals.drawnOn = false;
      visuals.setDrawing(null, false);
      if (source) {
        const image = new Image();
        image.src = source;
        await image.decode();
        if (requested !== configuration) return false;
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        canvas.getContext("2d").drawImage(image, 0, 0);
        visuals.setDrawing(canvas, scene.drawingPhoto, scene.drawingGraph === true);
        visuals.drawnOn = true;
      }
      pictureKey = source;
      pictureIsPhoto = scene.drawingPhoto;
    }
    visuals.drawnGraphOn = scene.drawingGraph === true && !!visuals.drawnGraph;
    last = 0;
    if (!paint(performance.now())) return false;
    const canvas = use3d ? view.canvas : stage;
    return { view: use3d ? "3d" : visuals.bandsOn ? "bands" : "flat", width: canvas.width, height: canvas.height };
  };

  window.technoWallpaperInput = function (packet) {
    const nextSpectrum = packet?.micDb || packet?.spectrum;
    if (nextSpectrum !== (input?.micDb || input?.spectrum)) {
      spectrum = nextSpectrum ? Uint8Array.from(atob(nextSpectrum), char => char.charCodeAt(0)) : null;
    }
    input = packet;
    lastInputAt = performance.now();
    return true;
  };

  function frame(now) {
    requestAnimationFrame(frame);
    paint(now);
  }

  function paint(now) {
    if (!applied) return false;
    if (now - last < 14 && last) return true;
    const dt = last ? Math.min(0.07, (now - last) / 1000) : 1 / 60;
    last = now;
    const fresh = now - lastInputAt < 500 ? input : null;
    const source = fresh?.micDb && spectrum?.length ? "nativeMic" : fresh ? "studio" : "ambient";
    if (source !== sourceType) {
      sourceType = source;
      audio.freqData = null;
      audio._resetAnalysis();
    }
    if (source === "nativeMic") {
      if (audio.freqData?.length !== spectrum.length) {
        audio.freqData = new Uint8Array(spectrum.length);
        audio.spectrum = new Float32Array(spectrum.length);
      }
      audio.analyser = analyser;
      audio.listening = true;
      audio.sampleRate = fresh.sampleRate;
      audio.hzPerBin = fresh.sampleRate / (spectrum.length * 2);
      audio.sample(dt);
      const { baseStyle, mode } = applied.settings;
      const dynamic = mode !== "off" && audio.phraseTick
        ? TechnoStyle.phraseOf(baseStyle, mode, audio.phrase, audio.phraseTick, audio.phraseVariant)
        : null;
      applyStyle(dynamic, "mic:" + audio.phraseTick);
      visuals.frame(audio, dt);
      return true;
    }
    const idle = (now - ambientClock) / 1000;
    const wave = Math.sin(idle * 1.15);
    const bass = fresh?.bands?.[0] ?? 0.28 + wave * 0.07;
    const mid = fresh?.bands?.[1] ?? 0.19 + Math.sin(idle * 0.82) * 0.035;
    const high = fresh?.bands?.[2] ?? 0.15 + Math.sin(idle * 1.65) * 0.035;
    const kick = fresh?.kick || 0;
    const detail = fresh?.detail || {
      sub: bass * 0.75, kickBody: Math.max(bass * 0.73, kick * 0.82),
      bass, lowMid: mid * 0.78, highMid: mid * 0.61, kickClick: (fresh?.click || kick * 0.3),
      presence: high * 0.80, air: high * 0.56,
    };
    Object.assign(audio.detail, detail);
    audio.kick = kick;
    audio.click = fresh?.click || kick * 0.3;
    audio.bpm = fresh?.beat?.bpm ?? 128;
    const ambientBeat = idle * 128 / 60;
    const transportBeat = fresh?.beat
      ? fresh.beat.count + fresh.beat.phase + Math.min(0.3, (fresh.age || 0) + Math.max(0, now - lastInputAt) / 1000) * audio.bpm / 60
      : ambientBeat;
    audio.beatCount = Math.floor(transportBeat);
    audio.beatPhase = transportBeat % 1;
    audio.dropPulse = fresh?.pulse || 0;
    audio.section = fresh?.section || "groove";
    audio.listening = fresh?.mic === true;
    audio.freqData = fresh?.spectrum ? spectrum : null;
    audio.sampleRate = fresh?.sampleRate || 44100;
    audio.hzPerBin = audio.freqData ? audio.sampleRate / (audio.freqData.length * 2) : 5;
    const bands = fresh?.hearing;
    if (audio.freqData) {
      audio._sampleHearing(dt);
    } else {
      for (let i = 0; i < audio.hearing.length; i++) {
        const channel = audio.hearingBands[i].sense;
        const level = channel === "low" ? bass : channel === "mid" ? mid : high;
        const raw = bands?.[i] ?? level * (0.56 + 0.22 * Math.sin(i * 1.4 + idle * 0.7));
        audio.hearing[i] = audio._lift(raw, audio.sensitivity[channel]).level;
      }
    }
    audio._applyView();
    const dynamic = fresh?.style;
    applyStyle(dynamic, dynamic ? JSON.stringify(dynamic) : "base");
    visuals.frame(audio, dt);
    return true;
  }

  function applyStyle(dynamic, nextKey) {
    if (nextKey !== styleKey) {
      styleKey = nextKey;
      visuals.setStyle(dynamic || applied.activeStyle || applied.settings.baseStyle);
    }
  }

  window.technoRenderWallpaper = function (packet, scale, pixels) {
    resizeFromHost(scale, pixels);
    window.technoWallpaperInput(packet);
    return paint(performance.now());
  };

  window.addEventListener("resize", () => visuals.resize(renderScale, renderPixels));
  requestAnimationFrame(frame);
})();
