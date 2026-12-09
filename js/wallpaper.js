// Native menu settings and microphone transitions share Studio's presets and beat analysis.
const TechnoWallpaper = (function () {
  const audio = new TechnoAudio();
  const zooms = [0.65, 0.8, 1, 1.25, 1.5, 2, 2.5, 3.2];
  const gains = [0.5, 0.75, 1, 1.5, 2, 3, 5, 7.2];
  const catalog = {
    preset: TechnoStyle.presets.map(({ id, name }) => ({ value: id, name })),
    lowForm: TechnoStyle.shapes.low.map(({ id, name }) => ({ value: id, name })),
    midForm: TechnoStyle.shapes.mid.map(({ id, name }) => ({ value: id, name })),
    highForm: TechnoStyle.shapes.high.map(({ id, name }) => ({ value: id, name })),
    zoom: zooms.map(value => ({ value, name: value + "×" })),
    morphEvery: [0, 1, 2, 4, 8, 16].map(value => ({ value, name: value === 0 ? "Off" : value === 1 ? "Every beat" : value + " beats" })),
    mode: TechnoStyle.dropModes.map(({ id, name }) => ({ value: id, name })),
  };
  for (const band of ["low", "mid", "high"]) {
    catalog[band] = gains.map(value => ({ value, name: value + "×" }));
  }

  function appearance(settings, style = settings.baseStyle) {
    const { lowForm, midForm, highForm, lowHue, midHue, highHue, sat, highSat, bg } = style;
    return {
      ...settings.appearance, lowForm, midForm, highForm, lowHue, midHue, highHue, sat, highSat, bg,
      selectedFrame: settings.baseStyle.lowForm,
    };
  }

  function create(frame) {
    const style = TechnoStyle.preset("warehouse");
    style.lowForm = catalog.lowForm.some(item => item.value === frame) ? frame : "ring";
    const settings = {
      baseStyle: style,
      mode: "motion",
      appearance: { sensitivity: { low: 1, mid: 1, high: 1 }, zoom: 1, orbit: true, yaw: 0.9, pitch: 0.34, morphEvery: 0 },
    };
    settings.appearance = appearance(settings);
    return settings;
  }

  function edit(current, key, value) {
    const settings = {
      ...current,
      baseStyle: { ...current.baseStyle },
      appearance: { ...current.appearance, sensitivity: { ...current.appearance.sensitivity } },
    };
    if (key === "orbit") {
      settings.appearance.orbit = !settings.appearance.orbit;
    } else {
      if (!catalog[key]?.some(item => item.value === value)) return current;
      switch (key) {
        case "preset": settings.baseStyle = TechnoStyle.preset(value); break;
        case "lowForm":
        case "midForm":
        case "highForm":
          settings.baseStyle[key] = value;
          if (settings.mode === "motion") settings.mode = "phrase";
          break;
        case "low":
        case "mid":
        case "high":
          settings.appearance.sensitivity[key] = value;
          break;
        case "mode": settings.mode = value; break;
        default: settings.appearance[key] = value;
      }
    }
    settings.appearance = appearance(settings);
    return settings;
  }

  function step(settings, levels, dt) {
    if (!levels) {
      if (audio.listening) reset();
      audio.listening = false;
      return null;
    }
    audio.listening = true;
    audio.mixBands[3] = levels[0];
    audio.mixBands[4] = levels[1];
    audio.mixBands[7] = levels[2];
    audio.kick = levels[3];
    audio._watchDrop(Math.max(0, Math.min(0.12, dt)));
    const style = settings.mode !== "off" && audio.phraseTick
      ? TechnoStyle.phraseOf(settings.baseStyle, settings.mode, audio.phrase, audio.phraseTick, audio.phraseVariant)
      : settings.baseStyle;
    return {
      appearance: appearance(settings, style),
      style, changed: audio.phraseTick > 0, pulse: audio.dropPulse, section: audio.section,
      beat: { count: audio.beatCount, phase: audio.beatPhase, bpm: audio.bpm },
    };
  }

  function trackStyle(settings, transition) {
    return settings.mode !== "off" && transition?.count
      ? TechnoStyle.phraseOf(settings.baseStyle, settings.mode, transition.phrase, transition.count, transition.variant)
      : settings.baseStyle;
  }

  function reset() {
    audio._resetDrop();
  }

  return { catalog, create, edit, step, trackStyle, reset };
})();
