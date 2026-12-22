(function () {
  const audio = new TechnoAudio();
  const canvas = document.getElementById("stage");
  const viewCanvas = document.getElementById("view3d");
  const visuals = new TechnoVisuals(canvas);
  const view = new TechnoView(viewCanvas);
  visuals.attachView(view);
  const viewBtn = document.getElementById("view-3d");
  const orbitBtn = document.getElementById("view-orbit");
  const viewNote = document.getElementById("view-note");
  const zoomEl = document.getElementById("view-zoom");
  const zoomOut = document.getElementById("view-zoom-out");
  let viewNoteText = "Flat";
  const overlay = document.getElementById("overlay");
  const hud = document.getElementById("hud");
  const playBtn = document.getElementById("play");
  const openBtn = document.getElementById("open");
  const fileInput = document.getElementById("file");
  const fileHud = document.getElementById("file-hud");
  const trackName = document.getElementById("track-name");
  const timeEl = document.getElementById("time");
  const durationEl = document.getElementById("duration");
  const timeline = document.getElementById("timeline");
  const seekEl = document.getElementById("seek");
  const errorEl = document.getElementById("error");
  const styleForm = document.getElementById("style-form");
  const styleInput = document.getElementById("style-text");
  const styleNote = document.getElementById("style-note");
  const presetBox = document.getElementById("presets");
  const dropBox = document.getElementById("drop-modes");
  const dropNote = document.getElementById("drop-note");
  let baseStyle = TechnoStyle.preset("warehouse");
  let dropMode = "motion";
  let appliedKey = "";
  let dropNoteText = "";
  const senseChannels = ["low", "mid", "high"];
  const micBtn = document.getElementById("mic");
  const micReadout = document.getElementById("mic-readout");
  const micLevel = document.getElementById("mic-level");
  const micStatus = document.getElementById("mic-status");
  const learnBtn = document.getElementById("room-learn");
  const clearBtn = document.getElementById("room-clear");
  const roomStatus = document.getElementById("room-status");
  const roomProfile = document.getElementById("room-profile");
  let displayedFloor = null;
  const recordBtn = document.getElementById("record");
  const recordStatus = document.getElementById("record-status");
  const recordDiscard = document.getElementById("record-discard");
  const recordingExport = window.webkit?.messageHandlers?.recordingExport;
  let pendingTake = null;
  let recordSaving = false;
  let recordStarting = false;
  const VIDEO_BPS = 2000000;
  const AUDIO_BPS = 64000;
  let recorder = null;
  let recordChunks = [];
  let recordStarted = 0;
  let recordPicture = null;
  let micQuietFor = 0;
  let dragDepth = 0;
  let shownTime = "";
  let scrubbing = false;
  let editingTime = false;

  function formatTime(sec) {
    sec = Math.max(0, sec || 0);
    const hours = Math.floor(sec / 3600);
    const minutes = Math.floor((sec % 3600) / 60);
    const seconds = sec % 60;
    const whole = Math.floor(seconds);
    const frac = Math.floor((seconds - whole) * 100);
    const clock =
      (whole < 10 ? "0" : "") + whole + "." + (frac < 10 ? "0" : "") + frac;
    if (hours > 0) {
      return hours + ":" + (minutes < 10 ? "0" : "") + minutes + ":" + clock;
    }
    return minutes + ":" + clock;
  }

  function parseTime(text) {
    const raw = String(text || "").trim();
    if (!raw) return null;
    if (/^\d+(\.\d+)?$/.test(raw)) return parseFloat(raw);
    const parts = raw.split(":");
    if (parts.length < 2 || parts.length > 3) return null;
    let seconds = 0;
    for (let i = 0; i < parts.length; i++) {
      if (!/^\d+(\.\d+)?$/.test(parts[i])) return null;
      seconds = seconds * 60 + parseFloat(parts[i]);
    }
    return seconds;
  }

  function paintClock(sec) {
    if (editingTime || scrubbing) return;
    const label = formatTime(sec);
    if (label !== shownTime) {
      shownTime = label;
      timeEl.value = label;
    }
    if (!scrubbing && audio.buffer) {
      seekEl.max = String(audio.buffer.duration);
      seekEl.value = String(Math.min(sec, audio.buffer.duration));
    }
  }

  function syncRoomControls() {
    const learning = !!audio.roomLearning;
    const floor = audio.roomFloor;
    learnBtn.disabled = learning;
    learnBtn.textContent = floor ? "Relearn room noise" : "Learn room noise";
    clearBtn.hidden = !learning && !floor;
    clearBtn.textContent = learning ? "Cancel" : "Clear";
    roomStatus.textContent = learning ? "Listening for three seconds. Keep the music off."
      : floor ? "Room filter active. Bars show learned noise from bass to treble."
      : "Pause the music, then learn three seconds of room sound.";
    roomProfile.hidden = !floor;
    if (floor === displayedFloor) return;
    displayedFloor = floor;
    roomProfile.replaceChildren();
    if (!floor) return;
    const labels = [];
    for (const band of audio.hearingBands) {
      const first = Math.ceil(band.min / audio.hzPerBin);
      const last = Math.min(floor.length - 1, Math.floor(band.max / audio.hzPerBin));
      let peak = 0;
      for (let bin = first; bin <= last; bin++) peak = Math.max(peak, floor[bin]);
      const bar = document.createElement("span");
      const percent = Math.min(100, Math.round(peak / 255 * 100));
      const label = Math.round(band.min) + "–" + Math.round(band.max) + " Hz, " + percent + "%";
      bar.style.height = Math.max(3, percent) + "%";
      bar.title = label;
      labels.push(label);
      roomProfile.appendChild(bar);
    }
    roomProfile.setAttribute("aria-label", "Room noise profile. " + labels.join(". "));
  }

  learnBtn.addEventListener("click", () => audio.learnRoomNoise());
  clearBtn.addEventListener("click", function () {
    if (audio.roomLearning) {
      audio.cancelRoomLearning();
    } else {
      audio.clearRoomNoise();
    }
  });

  function syncUi() {
    const loaded = !!audio.buffer;
    const live = loaded || audio.listening;
    overlay.classList.toggle("hidden", live);
    hud.classList.toggle("hidden", !live);
    timeline.classList.toggle("hidden", !loaded);
    playBtn.hidden = !loaded;
    playBtn.textContent = audio.playing ? "Pause" : "Play";
    micBtn.textContent = audio.listening ? "Stop mic" : "Microphone";
    micBtn.setAttribute("aria-pressed", audio.listening ? "true" : "false");
    micReadout.hidden = !audio.listening;
    syncRoomControls();
    if (!audio.listening) micQuietFor = 0;
    timeEl.disabled = !loaded;
    seekEl.disabled = !loaded;
    if (!loaded) {
      trackName.textContent = audio.listening ? "Microphone" : "";
      durationEl.textContent = "";
      if (!editingTime) timeEl.value = "";
    } else {
      trackName.textContent = audio.listening ? "Microphone · " + audio.fileName : audio.fileName;
      durationEl.textContent = "/ " + formatTime(audio.buffer.duration);
      seekEl.max = String(audio.buffer.duration);
      paintClock(audio.getTime());
    }
    applyChrome();
  }

  const panes = {
    overlay: { el: overlay, tab: document.getElementById("tab-overlay") },
    hud: { el: hud, tab: document.getElementById("tab-hud") },
    timeline: { el: timeline, tab: document.getElementById("tab-timeline") },
    studio: { el: document.getElementById("studio"), tab: document.getElementById("tab-studio") },
  };
  const openPane = { overlay: true, hud: true, timeline: true, studio: true };
  const hideAllBtn = document.getElementById("hide-all");
  const curtainHint = document.getElementById("curtain-hint");
  let curtain = false;
  let hintTimer = 0;

  function applyChrome() {
    document.body.classList.toggle("curtain", curtain);
    const names = Object.keys(panes);
    for (let i = 0; i < names.length; i++) {
      const name = names[i];
      const pane = panes[name];
      const available = !pane.el.classList.contains("hidden");
      pane.el.classList.toggle("folded", !openPane[name]);
      pane.tab.hidden = curtain || openPane[name] || !available;
    }
    if (!curtain) curtainHint.hidden = true;
  }

  function setCurtain(on) {
    curtain = on;
    visuals.showHud = !on;
    applyChrome();
    if (!on) return;
    curtainHint.hidden = false;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(function () {
      curtainHint.hidden = true;
    }, 2200);
  }

  document.body.addEventListener("click", function (e) {
    const control = e.target.closest("[data-pane]");
    if (!control) return;
    const name = control.getAttribute("data-pane");
    if (!panes[name]) return;
    openPane[name] = control.classList.contains("chrome-tab");
    applyChrome();
  });

  hideAllBtn.addEventListener("click", function () {
    setCurtain(true);
  });

  const bandsBtn = document.getElementById("view-bands");

  function paintView() {
    let text = "Flat";
    const forward = TechnoScenes.isImmersive(baseStyle.scene) || baseStyle.scene === "tunnel";
    if (view.enabled && view.auto && forward) text = "Camera drifts with the beat";
    else if (view.enabled && view.auto) text = "Orbit · " + (audio.bpm || 128) + " BPM · 16 beats a turn";
    else if (view.enabled) text = "Drag to look around";
    else if (visuals.bandsOn) text = "Bands · a clap lights the stars, a whistle draws the waves";
    if (text === viewNoteText) return;
    viewNoteText = text;
    viewNote.textContent = text;
  }

  function leave3d() {
    view.setEnabled(false);
    visuals.use3d = false;
    canvas.hidden = false;
    viewBtn.setAttribute("aria-pressed", "false");
    orbitBtn.disabled = true;
    zoomEl.disabled = true;
  }

  viewBtn.addEventListener("click", function () {
    if (!view.ok) {
      viewNoteText = "This browser cannot draw in 3D";
      viewNote.textContent = viewNoteText;
      return;
    }
    const on = !view.enabled;
    view.setEnabled(on);
    visuals.use3d = view.enabled;
    canvas.hidden = view.enabled;
    viewBtn.setAttribute("aria-pressed", view.enabled ? "true" : "false");
    orbitBtn.disabled = !view.enabled;
    zoomEl.disabled = !view.enabled;
    if (on) {
      visuals.bandsOn = false;
      bandsBtn.setAttribute("aria-pressed", "false");
    }
    paintView();
  });

  bandsBtn.addEventListener("click", function () {
    const on = !visuals.bandsOn;
    visuals.bandsOn = on;
    bandsBtn.setAttribute("aria-pressed", on ? "true" : "false");
    if (on) leave3d();
    paintView();
  });

  function paintZoom(zoom) {
    zoomOut.textContent = (zoom < 1 ? zoom.toFixed(2) : zoom.toFixed(1)) + "×";
    if (document.activeElement !== zoomEl) zoomEl.value = String(zoom);
  }

  view.onZoom = paintZoom;
  zoomEl.addEventListener("input", function () {
    view.setZoom(Number(zoomEl.value));
  });

  const drawModeBtn = document.getElementById("draw-mode");
  const drawGraphBtn = document.getElementById("draw-graph");
  const drawForm = document.getElementById("draw-form");
  const drawAi = document.getElementById("draw-ai");
  const drawText = document.getElementById("draw-text");
  const drawNote = document.getElementById("draw-note");
  const drawSize = document.getElementById("draw-size");
  const drawSizeOut = document.getElementById("draw-size-out");
  drawSize.addEventListener("input", function () {
    visuals.drawingSize = Number(drawSize.value) / 100;
    drawSizeOut.textContent = drawSize.value + "%";
  });
  let drawToken = 0;
  const localFlux = window.webkit?.messageHandlers?.localFlux;
  const fluxConsole = document.getElementById("flux-console");
  const fluxLog = document.getElementById("flux-log");
  const fluxCancel = document.getElementById("draw-ai-cancel");
  let fluxDrawing = false;
  let fluxCancelling = false;
  let fluxTimer;
  let studioFluxMessage = "";

  function paintFluxLog(log) {
    const follow = fluxLog.scrollHeight - fluxLog.scrollTop - fluxLog.clientHeight < 20;
    const content = [log, studioFluxMessage].filter(Boolean).join("\n")
      || "FLUX output will appear here when a local job starts.";
    if (fluxLog.textContent === content) return;
    fluxLog.textContent = content;
    if (follow) fluxLog.scrollTop = fluxLog.scrollHeight;
  }

  async function refreshFluxConsole() {
    if (!localFlux) return;
    try {
      const { log, action, seconds } = await localFlux.postMessage({ action: "console" });
      paintFluxLog(log);
      if (!fluxDrawing || fluxCancelling || action !== "draw") return;
      const steps = [...log.matchAll(/\b([0-4])\s*\/\s*4\s*\[/g)];
      const step = steps.at(-1)?.[1];
      const phase = log.includes("handing the PNG to Studio") ? "Preparing the image"
        : step === "4" ? "Decoding the final image"
        : step != null ? "Denoising · " + step + " of 4 steps complete"
        : "Loading weights and encoding the prompt";
      drawNote.textContent = phase + " · " + seconds + "s";
    } catch (error) {
      paintFluxLog(error.message);
    }
  }

  if (localFlux) {
    fluxConsole.hidden = false;
    fluxConsole.addEventListener("toggle", () => {
      if (fluxConsole.open) void refreshFluxConsole();
    });
    fluxCancel.addEventListener("click", async () => {
      fluxCancelling = true;
      fluxCancel.disabled = true;
      drawNote.textContent = "Stopping FLUX…";
      try {
        await localFlux.postMessage({ action: "cancel" });
      } catch (error) {
        drawNote.textContent = error.message;
        fluxCancelling = false;
        fluxCancel.disabled = false;
      }
    });
  }


  function showDrawing(canvas, photo = false) {
    visuals.setDrawing(canvas, photo);
    drawModeBtn.disabled = false;
    drawGraphBtn.hidden = !visuals.drawnGraph;
    drawGraphBtn.setAttribute("aria-pressed", String(visuals.drawnGraphOn));
    setDrawingVisible(true);
    if (!audio.buffer && !audio.listening) {
      openPane.overlay = false;
      applyChrome();
    }
  }

  function setDrawingVisible(visible) {
    visuals.drawnOn = visible;
    drawModeBtn.setAttribute("aria-pressed", String(visible));
    drawModeBtn.textContent = visible ? "Hide drawing" : "Show drawing";
    drawGraphBtn.disabled = !visible;
  }

  drawGraphBtn.addEventListener("click", () => {
    visuals.drawnGraphOn = !visuals.drawnGraphOn;
    drawGraphBtn.setAttribute("aria-pressed", String(visuals.drawnGraphOn));
    drawNote.textContent = visuals.drawnGraphOn ? "Geometry follows the FLUX image." : "Preset geometry is visible.";
  });

  drawModeBtn.addEventListener("click", function () {
    if (visuals.drawnOn) drawToken++;
    setDrawingVisible(!visuals.drawnOn);
    drawNote.textContent = visuals.drawnOn ? "Drawing visible." : "Drawing hidden.";
  });

  function drawFormGeometry(text, prefix) {
    const result = TechnoGeometry.create(text);
    showDrawing(result.canvas);
    drawNote.textContent = prefix + (result.matched ? result.label + "." : result.label + " shown. Try crystal, tunnel, sphere or rosette for a different built-in form.");
  }

  drawForm.addEventListener("submit", function (event) {
    event.preventDefault();
    drawToken++;
    drawFormGeometry(drawText.value, "");
  });

  drawAi.addEventListener("click", async function () {
    const token = ++drawToken;
    drawAi.disabled = true;
    fluxDrawing = true;
    fluxCancelling = false;
    studioFluxMessage = "";
    if (localFlux) {
      fluxCancel.hidden = false;
      fluxCancel.disabled = false;
      fluxTimer = setInterval(() => {
        if (token === drawToken) void refreshFluxConsole();
      }, 750);
    }
    try {
      const result = await TechnoDraw.generate(drawText.value, function (status) {
        if (token === drawToken) drawNote.textContent = status;
      });
      if (token !== drawToken) return;
      if (result) showDrawing(result.canvas, true);
      studioFluxMessage = result ? (result.soft ? "FLUX drawing visible with softened edges." : "FLUX drawing visible.") : "FLUX drawing cancelled.";
      if (result && visuals.drawnGraphOn) studioFluxMessage += " Image geometry is on.";
      drawNote.textContent = studioFluxMessage;
    } catch (error) {
      if (token !== drawToken) return;
      studioFluxMessage = error.message;
      drawNote.textContent = error.message;
      if (localFlux) fluxConsole.open = true;
    } finally {
      clearInterval(fluxTimer);
      fluxDrawing = false;
      fluxCancel.hidden = true;
      drawAi.disabled = false;
      if (localFlux) void refreshFluxConsole();
    }
  });

  if (localFlux) {
    const setup = document.getElementById("draw-ai-setup");
    drawAi.disabled = true;
    let settingUp = false;
    let attemptedSetup = false;
    let statusTimer;

    function paintFluxStatus({ ready, busy, resumeOnOpen, detail }) {
      drawAi.disabled = !ready;
      setup.hidden = ready;
      setup.disabled = settingUp || busy;
      setup.textContent = busy ? "FLUX setup running" : "Resume FLUX setup";
      if (detail) drawNote.textContent = detail;
      if (fluxConsole.open) void refreshFluxConsole();
      if (busy) statusTimer = setTimeout(refreshFluxStatus, 2000);
      else if (resumeOnOpen && !attemptedSetup) setup.click();
    }

    async function refreshFluxStatus() {
      clearTimeout(statusTimer);
      try {
        paintFluxStatus(await localFlux.postMessage({ action: "status" }));
      } catch (error) {
        setup.hidden = false;
        setup.disabled = settingUp;
        drawNote.textContent = error.message;
      }
    }

    refreshFluxStatus();
    setup.addEventListener("click", async function () {
      attemptedSetup = true;
      settingUp = true;
      setup.disabled = true;
      drawNote.textContent = "Preparing the FLUX download…";
      statusTimer = setTimeout(refreshFluxStatus, 500);
      try {
        await localFlux.postMessage({ action: "setup" });
        paintFluxStatus({ ready: true, busy: false, detail: "FLUX is ready. Drawing uses the saved model on this Mac." });
      } catch (error) {
        setup.textContent = "Resume FLUX setup";
        drawNote.textContent = error.message;
      } finally {
        clearTimeout(statusTimer);
        settingUp = false;
        setup.disabled = false;
      }
    });
  }

  orbitBtn.addEventListener("click", function () {
    if (!view.enabled) return;
    view.setAuto(!view.auto);
    orbitBtn.setAttribute("aria-pressed", view.auto ? "true" : "false");
    paintView();
  });

  function paintDrop() {
    const tick = audio.phraseTick;
    const phrase = audio.phrase;
    const responsive = dropMode !== "off" && tick > 0;
    const key = dropMode + "|" + tick + "|" + phrase;
    if (key !== appliedKey) {
      appliedKey = key;
      visuals.setStyle(responsive ? TechnoStyle.phraseOf(baseStyle, dropMode, phrase, tick, audio.phraseVariant) : baseStyle);
    }
    let note = "Listening for changes in bass and brightness.";
    if (dropMode === "off") note = "Off";
    if (responsive) note = audio.phraseMove + " · " + visuals.style.phraseLabel + " · Change " + tick;
    if (note !== dropNoteText) {
      dropNoteText = note;
      dropNote.textContent = note;
    }
  }

  function selectTransitionMode(mode) {
    dropMode = mode;
    const buttons = dropBox.querySelectorAll("button");
    for (const button of buttons) {
      button.setAttribute("aria-pressed", String(button.dataset.id === dropMode));
    }
    appliedKey = "";
    paintDrop();
  }

  function applyStyle(result) {
    baseStyle = result.style;
    if (visuals.bandsOn && TechnoScenes.isImmersive(baseStyle.scene)) {
      visuals.bandsOn = false;
      bandsBtn.setAttribute("aria-pressed", "false");
    }
    if (result.style.id === "custom") selectTransitionMode("off");
    appliedKey = "";
    syncShapeKnobs();
    paintDrop();
    paintView();
    styleNote.textContent = result.note;
    styleInput.value = result.style.id === "custom" ? styleInput.value : result.style.name;
    const buttons = presetBox.querySelectorAll("button");
    for (let i = 0; i < buttons.length; i++) {
      buttons[i].setAttribute("aria-pressed", buttons[i].dataset.id === result.style.id ? "true" : "false");
    }
  }

  const immersiveGallery = document.getElementById("immersive-gallery");
  const sceneGallery = document.getElementById("scene-gallery");
  for (let i = 0; i < TechnoStyle.presets.length; i++) {
    const preset = TechnoStyle.presets[i];
    const button = document.createElement("button");
    button.type = "button";
    if (preset.scene) {
      button.className = "scene-preset";
      const thumbnail = document.createElement("canvas");
      thumbnail.setAttribute("aria-hidden", "true");
      TechnoScenes.thumbnail(thumbnail, preset);
      const label = document.createElement("span");
      label.textContent = preset.name;
      button.append(thumbnail, label);
    } else {
      button.textContent = preset.name;
    }
    button.dataset.id = preset.id;
    button.setAttribute("aria-pressed", preset.id === "warehouse" ? "true" : "false");
    button.addEventListener("click", function () {
      styleInput.value = preset.name;
      applyStyle(TechnoStyle.fromText(preset.name));
    });
    const gallery = TechnoScenes.isImmersive(preset.scene) ? immersiveGallery : sceneGallery;
    gallery.appendChild(button);
  }

  for (let i = 0; i < TechnoStyle.dropModes.length; i++) {
    const mode = TechnoStyle.dropModes[i];
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = mode.name;
    button.dataset.id = mode.id;
    button.setAttribute("aria-pressed", mode.id === dropMode ? "true" : "false");
    button.addEventListener("click", () => selectTransitionMode(mode.id));
    dropBox.appendChild(button);
  }

  let promptToken = 0;
  styleForm.addEventListener("submit", function (event) {
    event.preventDefault();
    const token = ++promptToken;
    const button = styleForm.querySelector("button");
    button.disabled = true;
    styleNote.textContent = "Reading the prompt…";
    TechnoPrompt.compose(styleInput.value, function (status) {
      if (token === promptToken) styleNote.textContent = status;
    }).then(function (result) {
      if (token !== promptToken) return;
      if (result.style.id === "custom") result.note += " · Drop off";
      applyStyle(result);
    }).finally(function () {
      if (token === promptToken) button.disabled = false;
    });
  });

  for (let i = 0; i < senseChannels.length; i++) {
    const channel = senseChannels[i];
    const slider = document.getElementById("sense-" + channel);
    const readout = document.getElementById("sense-" + channel + "-out");
    slider.addEventListener("input", function () {
      const value = Number(slider.value);
      audio.setSensitivity(channel, value);
      readout.textContent = formatGain(value);
    });
  }

  function formatGain(value) {
    if (value < 1) return value.toFixed(2) + "×";
    return value.toFixed(1) + "×";
  }

  const shapeKnobs = {};

  function shapeIndex(layer, id) {
    const list = TechnoStyle.shapes[layer];
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === id) return i;
    }
    return 0;
  }

  function paintKnob(layer) {
    const knob = shapeKnobs[layer];
    const list = TechnoStyle.shapes[layer];
    const index = Math.max(0, Math.min(list.length - 1, knob.index));
    knob.index = index;
    const item = list[index];
    const sweep = list.length < 2 ? 0 : index / (list.length - 1);
    knob.mark.style.transform = "rotate(" + (-135 + sweep * 270) + "deg)";
    knob.value.textContent = item.name;
    knob.dial.setAttribute("aria-valuenow", String(index));
    knob.dial.setAttribute("aria-valuemax", String(list.length - 1));
    knob.dial.setAttribute("aria-valuetext", item.name);
  }

  function setShape(layer, index) {
    const list = TechnoStyle.shapes[layer];
    const next = Math.max(0, Math.min(list.length - 1, index));
    shapeKnobs[layer].index = next;
    paintKnob(layer);
    const key = layer + "Form";
    baseStyle[key] = list[next].id;
    if (dropMode === "motion") {
      selectTransitionMode("phrase");
      return;
    }
    appliedKey = "";
    paintDrop();
  }

  function syncShapeKnobs() {
    const layers = ["low", "mid", "high"];
    for (let i = 0; i < layers.length; i++) {
      const layer = layers[i];
      if (!shapeKnobs[layer]) continue;
      shapeKnobs[layer].index = shapeIndex(layer, baseStyle[layer + "Form"]);
      paintKnob(layer);
    }
  }

  function buildKnobs() {
    const box = document.getElementById("shape-knobs");
    const layers = [
      ["low", "Low"],
      ["mid", "Mid"],
      ["high", "High"],
    ];
    for (let i = 0; i < layers.length; i++) {
      const layer = layers[i][0];
      const label = layers[i][1];
      const wrap = document.createElement("div");
      wrap.className = "knob";
      const name = document.createElement("span");
      name.className = "knob-name";
      name.textContent = label;
      const dial = document.createElement("button");
      dial.type = "button";
      dial.className = "knob-dial";
      dial.setAttribute("role", "slider");
      dial.setAttribute("aria-label", label + " shape");
      dial.setAttribute("aria-valuemin", "0");
      const mark = document.createElement("span");
      mark.className = "knob-mark";
      dial.appendChild(mark);
      const value = document.createElement("span");
      value.className = "knob-value";
      wrap.appendChild(name);
      wrap.appendChild(dial);
      wrap.appendChild(value);
      box.appendChild(wrap);
      shapeKnobs[layer] = { index: shapeIndex(layer, baseStyle[layer + "Form"]), dial: dial, mark: mark, value: value };
      paintKnob(layer);
      dial.addEventListener("keydown", function (event) {
        if (event.key === "ArrowRight" || event.key === "ArrowUp") {
          event.preventDefault();
          setShape(layer, shapeKnobs[layer].index + 1);
        } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
          event.preventDefault();
          setShape(layer, shapeKnobs[layer].index - 1);
        }
      });
      dial.addEventListener("pointerdown", function (event) {
        dial.setPointerCapture(event.pointerId);
        dial.dataset.y = String(event.clientY);
        dial.dataset.start = String(shapeKnobs[layer].index);
      });
      dial.addEventListener("pointermove", function (event) {
        if (!dial.hasPointerCapture(event.pointerId)) return;
        const moved = Number(dial.dataset.y) - event.clientY;
        const steps = Math.round(moved / 28);
        setShape(layer, Number(dial.dataset.start) + steps);
      });
    }
  }

  buildKnobs();

  const morphSteps = [
    { every: 0, name: "Off" },
    { every: 1, name: "1 beat" },
    { every: 2, name: "2 beats" },
    { every: 4, name: "4 beats" },
    { every: 8, name: "8 beats" },
    { every: 16, name: "16 beats" },
  ];
  let morphIndex = 0;
  const morphKnob = {};

  function paintMorph() {
    const item = morphSteps[morphIndex];
    const sweep = morphIndex / (morphSteps.length - 1);
    morphKnob.mark.style.transform = "rotate(" + (-135 + sweep * 270) + "deg)";
    morphKnob.value.textContent = item.name;
    morphKnob.dial.setAttribute("aria-valuenow", String(morphIndex));
    morphKnob.dial.setAttribute("aria-valuemax", String(morphSteps.length - 1));
    morphKnob.dial.setAttribute("aria-valuetext", item.name);
    view.setMorph(item.every);
  }

  function setMorphStep(index) {
    morphIndex = Math.max(0, Math.min(morphSteps.length - 1, index));
    paintMorph();
  }

  function buildMorphKnob() {
    const box = document.getElementById("morph-knob");
    const wrap = document.createElement("div");
    wrap.className = "knob";
    const name = document.createElement("span");
    name.className = "knob-name";
    name.textContent = "Morph";
    const dial = document.createElement("button");
    dial.type = "button";
    dial.className = "knob-dial";
    dial.id = "morph-dial";
    dial.setAttribute("role", "slider");
    dial.setAttribute("aria-label", "Morph every");
    dial.setAttribute("aria-valuemin", "0");
    const mark = document.createElement("span");
    mark.className = "knob-mark";
    dial.appendChild(mark);
    const value = document.createElement("span");
    value.className = "knob-value";
    wrap.appendChild(name);
    wrap.appendChild(dial);
    wrap.appendChild(value);
    box.appendChild(wrap);
    morphKnob.dial = dial;
    morphKnob.mark = mark;
    morphKnob.value = value;
    paintMorph();
    dial.addEventListener("keydown", function (event) {
      if (event.key === "ArrowRight" || event.key === "ArrowUp") {
        event.preventDefault();
        setMorphStep(morphIndex + 1);
      } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
        event.preventDefault();
        setMorphStep(morphIndex - 1);
      }
    });
    dial.addEventListener("pointerdown", function (event) {
      try { dial.setPointerCapture(event.pointerId); } catch (e) { /* synthetic clicks have no capture */ }
      dial.dataset.y = String(event.clientY);
      dial.dataset.start = String(morphIndex);
    });
    dial.addEventListener("pointermove", function (event) {
      if (!(event.buttons & 1) || dial.dataset.y == null) return;
      const moved = Number(dial.dataset.y) - event.clientY;
      const steps = Math.round(moved / 28);
      setMorphStep(Number(dial.dataset.start) + steps);
    });
    dial.addEventListener("pointerup", function () {
      delete dial.dataset.y;
    });
    dial.addEventListener("pointercancel", function () {
      delete dial.dataset.y;
    });
  }

  buildMorphKnob();

  function micError(error) {
    if (location.protocol === "file:") {
      return "The microphone is blocked when the page is opened from disk. In this folder run python3 -m http.server, then open the localhost address.";
    }
    if (error && (error.name === "NotAllowedError" || error.name === "SecurityError")) {
      return "Microphone permission was denied. Allow the microphone for this page, then click it again.";
    }
    if (error && error.name === "NotFoundError") {
      return "No microphone was found.";
    }
    return "Could not open the microphone.";
  }

  micBtn.addEventListener("click", function () {
    errorEl.textContent = "";
    if (audio.listening) {
      audio.stopMic();
      syncUi();
      return;
    }
    audio.startMic().then(syncUi).catch(function (error) {
      errorEl.textContent = micError(error);
      syncUi();
    });
  });

  audio.onstate = syncUi;

  function formatBytes(bytes) {
    if (bytes < 1024) return Math.round(bytes) + " B";
    if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + " KB";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }

  function recordingMime() {
    if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return "";
    const webm = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
    const types = recordingExport ? ["video/mp4", ...webm] : [...webm, "video/mp4"];
    for (let i = 0; i < types.length; i++) {
      if (MediaRecorder.isTypeSupported(types[i])) return types[i];
    }
    return "";
  }

  function recordingName(blob) {
    const stamp = new Date();
    function pad(n) {
      return (n < 10 ? "0" : "") + n;
    }
    const ext = blob.type.indexOf("mp4") >= 0 ? "mp4" : "webm";
    return "techno-visuals-" +
      stamp.getFullYear() +
      pad(stamp.getMonth() + 1) +
      pad(stamp.getDate()) +
      "-" +
      pad(stamp.getHours()) +
      pad(stamp.getMinutes()) +
      pad(stamp.getSeconds()) +
      "." +
      ext;
  }

  function saveBrowserRecording(blob, name) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 4000);
  }

  function recordingStatus(message) {
    recordStatus.textContent = message;
    recordStatus.hidden = !message;
  }

  function readRecordingChunk(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const url = reader.result;
        const separator = url.lastIndexOf(",");
        if (separator < 0 || separator === url.length - 1) {
          reject(new Error("A section of the recording could not be encoded."));
          return;
        }
        resolve(url.slice(separator + 1));
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  async function exportRecording() {
    if (!pendingTake || recordSaving) return;
    const { blob, name } = pendingTake;
    recordSaving = true;
    paintRecording();
    recordingStatus("Choose where to save this recording.");
    let opened = false;
    try {
      const result = await recordingExport.postMessage({ action: "begin", name, size: blob.size });
      if (result.cancelled) {
        recordingStatus("Save cancelled. The recording is still available.");
        return;
      }
      opened = true;
      recordingStatus("Saving " + formatBytes(blob.size) + "…");
      const chunkSize = 384 * 1024;
      for (let offset = 0; offset < blob.size; offset += chunkSize) {
        // An untyped slice keeps the recording's codec list out of the data URL.
        const data = await readRecordingChunk(blob.slice(offset, offset + chunkSize));
        await recordingExport.postMessage({ action: "append", data });
      }
      const { path } = await recordingExport.postMessage({ action: "finish" });
      pendingTake = null;
      recordingStatus("Saved to " + path);
    } catch (error) {
      if (opened) await recordingExport.postMessage({ action: "abort" }).catch(() => {});
      recordingStatus("Could not save. " + error.message + " The recording is still available.");
    } finally {
      recordSaving = false;
      paintRecording();
    }
  }

  recordDiscard.addEventListener("click", () => {
    pendingTake = null;
    recordingStatus("");
    paintRecording();
  });

  function paintRecording() {
    const on = recorder?.state === "recording";
    recordBtn.textContent = on ? "Stop and save" : recordSaving ? "Saving…" : pendingTake ? "Save recording" : "Record";
    recordBtn.disabled = recordStarting || recordSaving || (!!recorder && !on);
    recordBtn.setAttribute("aria-pressed", String(on));
    recordDiscard.hidden = !pendingTake || recordSaving;
    if (!on) return;
    const seconds = (performance.now() - recordStarted) / 1000;
    const cap = (seconds * (VIDEO_BPS + AUDIO_BPS)) / 8;
    recordingStatus("Recording " + formatTime(seconds) + " · up to " + formatBytes(cap));
  }

  function finishRecording() {
    const chunks = recordChunks;
    const mime = chunks.find(chunk => chunk.type)?.type || recorder?.mimeType || "video/webm";
    recordChunks = [];
    recorder = null;
    if (recordPicture) {
      const tracks = recordPicture.getTracks();
      for (let i = 0; i < tracks.length; i++) tracks[i].stop();
      recordPicture = null;
    }
    audio.closeCapture();
    paintRecording();
    if (!chunks.length) {
      recordingStatus("The recording was empty.");
      return;
    }
    const blob = new Blob(chunks, { type: mime });
    const name = recordingName(blob);
    if (recordingExport) {
      pendingTake = { blob, name };
      void exportRecording();
    } else {
      saveBrowserRecording(blob, name);
      recordingStatus("");
    }
  }

  function startRecording() {
    if (!window.MediaRecorder || !canvas.captureStream) {
      recordingStatus("This browser cannot save a recording.");
      return Promise.resolve();
    }
    return audio.ensureContext().then(function () {
      const sound = audio.openCapture();
      const picture = (visuals.use3d ? viewCanvas : canvas).captureStream(30);
      recordPicture = picture;
      const tracks = picture.getVideoTracks().slice();
      const heard = sound.getAudioTracks();
      for (let i = 0; i < heard.length; i++) tracks.push(heard[i]);
      const stream = new MediaStream(tracks);
      const mime = recordingMime();
      const options = { videoBitsPerSecond: VIDEO_BPS, audioBitsPerSecond: AUDIO_BPS };
      if (mime) options.mimeType = mime;
      let rec;
      try {
        rec = new MediaRecorder(stream, options);
      } catch (e) {
        rec = new MediaRecorder(stream);
      }
      recordChunks = [];
      rec.ondataavailable = function (event) {
        if (event.data && event.data.size) recordChunks.push(event.data);
      };
      rec.onstop = finishRecording;
      rec.onerror = function () {
        errorEl.textContent = "The recording stopped unexpectedly.";
      };
      recorder = rec;
      recordStarted = performance.now();
      rec.start(1000);
      paintRecording();
    });
  }

  recordBtn.addEventListener("click", async function () {
    errorEl.textContent = "";
    if (recorder?.state === "recording") {
      recorder.stop();
      paintRecording();
      return;
    }
    if (recorder || recordStarting || recordSaving) return;
    if (pendingTake) {
      await exportRecording();
      return;
    }
    recordStarting = true;
    recordingStatus("");
    paintRecording();
    try {
      await startRecording();
    } catch {
      if (recordPicture) {
        for (const track of recordPicture.getTracks()) track.stop();
        recordPicture = null;
      }
      audio.closeCapture();
      recorder = null;
      recordingStatus("The recording could not start.");
    } finally {
      recordStarting = false;
      paintRecording();
    }
  });

  function loadFile(file) {
    if (!file) return;
    errorEl.textContent = "";
    audio
      .loadFile(file)
      .then(syncUi)
      .catch(function () {
        errorEl.textContent = "Could not read that file. Use MP3, WAV, FLAC, OGG, or M4A.";
      });
  }

  fileInput.addEventListener("change", function () {
    if (fileInput.files[0]) loadFile(fileInput.files[0]);
  });

  fileHud.addEventListener("change", function () {
    if (fileHud.files[0]) loadFile(fileHud.files[0]);
  });

  openBtn.addEventListener("click", function () {
    fileHud.click();
  });

  playBtn.addEventListener("click", function () {
    audio.toggle().then(syncUi).catch(function () {
      errorEl.textContent = "Playback could not start. Press Play again.";
    });
  });

  function jumpTo(seconds) {
    if (!audio.buffer || !isFinite(seconds)) return;
    scrubbing = false;
    editingTime = false;
    audio.seek(seconds).then(syncUi).catch(function () {
      errorEl.textContent = "Could not jump to that time.";
    });
  }

  seekEl.addEventListener("pointerdown", function () {
    scrubbing = true;
  });

  seekEl.addEventListener("input", function () {
    if (!scrubbing || editingTime) return;
    shownTime = formatTime(Number(seekEl.value));
    timeEl.value = shownTime;
  });

  function endScrub() {
    if (!scrubbing) return;
    jumpTo(Number(seekEl.value));
  }

  seekEl.addEventListener("change", endScrub);
  window.addEventListener("pointerup", endScrub);
  window.addEventListener("pointercancel", endScrub);

  seekEl.addEventListener("keydown", function (e) {
    if (!audio.buffer) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    const dir = e.key === "ArrowLeft" ? -1 : 1;
    jumpTo(audio.getTime() + dir * step);
  });

  timeEl.addEventListener("focus", function () {
    editingTime = true;
    timeEl.select();
  });

  timeEl.addEventListener("keydown", function (e) {
    if (e.key === "Enter") {
      e.preventDefault();
      const time = parseTime(timeEl.value);
      editingTime = false;
      timeEl.blur();
      if (time == null) {
        shownTime = "";
        paintClock(audio.getTime());
        return;
      }
      jumpTo(time);
    } else if (e.key === "Escape") {
      editingTime = false;
      shownTime = "";
      paintClock(audio.getTime());
      timeEl.blur();
    }
  });

  timeEl.addEventListener("blur", function () {
    if (!editingTime) return;
    const time = parseTime(timeEl.value);
    if (time == null) {
      editingTime = false;
      shownTime = "";
      paintClock(audio.getTime());
      return;
    }
    jumpTo(time);
  });

  document.addEventListener("keydown", function (e) {
    const tag = e.target && e.target.tagName;
    const typing = tag === "INPUT" || tag === "TEXTAREA";
    if (!typing && (e.key === "h" || e.key === "H")) {
      e.preventDefault();
      setCurtain(!curtain);
      return;
    }
    if (e.key === "Escape" && curtain && !typing) {
      setCurtain(false);
      return;
    }
    if (e.code !== "Space" || !audio.buffer) return;
    if (tag === "BUTTON" || typing) return;
    e.preventDefault();
    audio.toggle().then(syncUi);
  });

  window.addEventListener("dragenter", function (e) {
    e.preventDefault();
    dragDepth += 1;
    document.body.classList.add("dragging");
  });

  window.addEventListener("dragover", function (e) {
    e.preventDefault();
  });

  window.addEventListener("dragleave", function () {
    dragDepth -= 1;
    if (dragDepth <= 0) {
      dragDepth = 0;
      document.body.classList.remove("dragging");
    }
  });

  window.addEventListener("drop", function (e) {
    e.preventDefault();
    dragDepth = 0;
    document.body.classList.remove("dragging");
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) loadFile(file);
  });

  window.addEventListener("resize", function () {
    visuals.resize();
  });

  let last = performance.now();
  if (window.technoNativeStudio) {
    const lowShapes = TechnoStyle.shapes.low;
    let desktopRevision = window.technoInitialRevision || 0;

    function applyDesktopSettings(saved) {
      if (!saved?.baseStyle || !saved.appearance) return;
      applyStyle({ style: saved.baseStyle, note: saved.baseStyle.name });
      selectTransitionMode(TechnoStyle.dropMode(saved.mode).id);
      for (const channel of senseChannels) {
        audio.setSensitivity(channel, saved.appearance.sensitivity[channel]);
        document.getElementById("sense-" + channel).value = audio.sensitivity[channel];
        document.getElementById("sense-" + channel + "-out").textContent = formatGain(audio.sensitivity[channel]);
      }
      view.setZoom(saved.appearance.zoom);
      view.setAuto(saved.appearance.orbit);
      orbitBtn.setAttribute("aria-pressed", String(view.auto));
      view.yaw = saved.appearance.yaw;
      view.pitch = saved.appearance.pitch;
      setMorphStep(Math.max(0, morphSteps.findIndex(step => step.every === saved.appearance.morphEvery)));
    }

    window.technoApplyWallpaperSettings = function (saved, revision) {
      applyDesktopSettings(saved);
      desktopRevision = revision;
      return desktopRevision;
    };

    if (window.technoInitialSettings) {
      applyDesktopSettings(window.technoInitialSettings);
    } else if (lowShapes.some(shape => shape.id === window.technoInitialFrame)) {
      baseStyle.lowForm = window.technoInitialFrame;
      appliedKey = "";
      syncShapeKnobs();
      paintDrop();
    }

    function appearanceFor(style) {
      return {
        lowForm: style.lowForm, midForm: style.midForm, highForm: style.highForm,
        lowHue: style.lowHue, midHue: style.midHue, highHue: style.highHue,
        sat: style.sat, highSat: style.highSat, bg: style.bg,
        sensitivity: { ...audio.sensitivity },
        zoom: view.zoom, orbit: view.auto, yaw: view.auto ? 0.9 : view.yaw, pitch: view.pitch,
        morphEvery: view.morphEvery, selectedFrame: baseStyle.lowForm,
      };
    }

    const applyWallpaper = document.getElementById("wallpaper-apply");
    const applyStatus = document.getElementById("wallpaper-apply-status");
    document.getElementById("wallpaper-apply-row").hidden = false;
    window.technoWallpaperApplied = function (result) {
      applyWallpaper.disabled = false;
      applyStatus.textContent = {
        live: "Wallpaper live and saved.",
        paused: "Wallpaper saved. Resume it from the waveform menu.",
        preview: "Wallpaper saved. Live renderer did not start.",
        failed: "Could not save the wallpaper.",
      }[result] || "Could not apply the wallpaper.";
    };

    applyWallpaper.addEventListener("click", function () {
      try {
        const drawing = visuals.drawnOn && visuals.drawnSource ? visuals.drawnSource.toDataURL("image/png") : "";
        const use3d = visuals.use3d && view.ok;
        const canvas = use3d ? view.canvas : visuals.canvas;
        const preview = document.createElement("canvas");
        const height = use3d ? canvas.height : canvas.height - (visuals.showHud ? 72 * visuals.dpr : 0);
        const ratio = Math.min(1, 3072 / Math.max(canvas.width, height));
        preview.width = Math.max(1, Math.round(canvas.width * ratio));
        preview.height = Math.max(1, Math.round(height * ratio));
        if (height > 0 && canvas.width > 0) {
          preview.getContext("2d").drawImage(canvas, 0, 0, canvas.width, height, 0, 0, preview.width, preview.height);
        }
        applyWallpaper.disabled = true;
        applyStatus.textContent = "Applying…";
        window.webkit.messageHandlers.wallpaperApply.postMessage({
          settings: { baseStyle, mode: dropMode, appearance: { ...appearanceFor(baseStyle), yaw: view.yaw } },
          view: use3d ? "3d" : visuals.bandsOn ? "bands" : "flat",
          activeStyle: visuals.style,
          transitionCount: audio.phraseTick,
          preview: preview.toDataURL("image/jpeg", 0.86),
          drawing,
          drawingPhoto: visuals.drawnPhoto,
          drawingGraph: !!visuals.artworkGraph(),
          drawingSize: visuals.drawingSize,
        });
      } catch (error) {
        window.technoWallpaperApplied("failed");
      }
    });

    window.technoDesktopState = function (includeRenderInput = false) {
      const now = performance.now();
      const active = audio.playing || audio.listening;
      if (active && now - last > (includeRenderInput ? 32 : 65)) {
        // Keep file analysis running if WebKit pauses the hidden Studio canvas.
        audio.sample(Math.min(0.12, (now - last) / 1000));
        last = now;
        paintDrop();
      }
      return {
        revision: desktopRevision,
        appearance: appearanceFor(active ? visuals.style : baseStyle),
        saved: { baseStyle, mode: dropMode, appearance: appearanceFor(baseStyle) },
        beat: active ? { count: audio.beatCount, phase: audio.beatPhase, bpm: audio.bpm } : null,
        renderInput: active && includeRenderInput ? {
          detail: audio.detail,
          spectrum: audio.freqData ? btoa(String.fromCharCode(...audio.freqData)) : "",
          sampleRate: audio.sampleRate,
          kick: audio.kick,
          click: audio.click,
        } : null,
        transition: active ? {
          phrase: audio.phrase, count: audio.phraseTick, variant: audio.phraseVariant,
          pulse: audio.dropPulse, section: audio.section,
        } : null,
        track: active ? {
          bass: Math.max(audio.view.sub, audio.view.bass, audio.view.kickBody),
          mid: Math.max(audio.view.lowMid, audio.view.highMid),
          high: Math.max(audio.view.presence, audio.view.air),
          kick: audio.kick,
        } : null,
      };
    };
  }

  let lastVisualFrame = 0;

  function frame(now) {
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    last = now;
    if (audio.playing || audio.listening) audio.sample(dt);
    else audio.decay(dt);
    paintDrop();
    if (!fluxDrawing || now - lastVisualFrame >= 30) {
      const visualDt = fluxDrawing ? Math.max(0, Math.min(0.05, (now - lastVisualFrame) / 1000)) : dt;
      visuals.frame(audio, visualDt);
      lastVisualFrame = now;
    }
    if (audio.listening) {
      const level = audio.inputLevel || 0;
      micLevel.style.width = Math.round(level * 100) + "%";
      if (level > 0.04) micQuietFor = 0;
      else micQuietFor += dt;
      const hearing = level > 0.04;
      micStatus.textContent = hearing
        ? "Hearing you"
        : micQuietFor > 1.2
          ? "Mic is open, but no sound is coming in. Check the input device and speak or play near it."
          : "Mic is open. Make a sound.";
      micStatus.classList.toggle("waiting", !hearing);
    }
    if (audio.buffer) {
      playBtn.textContent = audio.playing ? "Pause" : "Play";
      paintClock(audio.getTime());
    }
    if (recorder && recorder.state === "recording") paintRecording();
    paintView();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
  syncUi();
})();
