// Turns a short description, or a named preset, into colors and shapes.
const TechnoStyle = (function () {
  const COLORS = {
    cyan: 185,
    teal: 168,
    blue: 210,
    navy: 222,
    magenta: 320,
    pink: 332,
    red: 4,
    amber: 36,
    gold: 46,
    yellow: 54,
    green: 128,
    lime: 92,
    purple: 276,
    violet: 268,
    orange: 22,
    white: 200,
    crimson: 350,
    aqua: 176,
    indigo: 248,
    turquoise: 172,
    coral: 12,
    rose: 340,
    copper: 18,
  };

  function warehouse() {
    return {
      id: "warehouse",
      name: "Warehouse",
      bg: [7, 8, 13],
      lowHue: 198,
      midHue: 168,
      midSpread: 156,
      highHue: 188,
      sat: 48,
      highSat: 18,
      trail: 0.55,
      motion: 1,
      density: 1,
      lowForm: "ellipse",
      midForm: "ribbon",
      highForm: "ticks",
      shock: true,
    };
  }

  const PRESETS = [
    {
      ...warehouse(),
      id: "vault-run",
      name: "Vault Run",
      scene: "vault",
      bg: [7, 6, 13],
      lowHue: 268,
      midHue: 313,
      highHue: 171,
      sat: 76,
      motion: 1.12,
      trail: 0.82,
      lowForm: "die",
    },
    {
      ...warehouse(),
      id: "black-aperture",
      name: "Black Aperture",
      scene: "aperture",
      bg: [12, 6, 6],
      lowHue: 357,
      midHue: 18,
      highHue: 47,
      sat: 82,
      motion: 0.94,
      trail: 0.76,
      lowForm: "ring",
    },
    {
      ...warehouse(),
      id: "aurora-canopy",
      name: "Aurora Canopy",
      scene: "canopy",
      bg: [4, 9, 15],
      lowHue: 213,
      midHue: 172,
      highHue: 285,
      sat: 72,
      motion: 0.67,
      trail: 0.81,
      lowForm: "flower",
    },
    {
      ...warehouse(),
      id: "pressure-tunnel",
      name: "Pressure Tunnel",
      scene: "tunnel",
      bg: [5, 9, 12],
      lowHue: 174,
      midHue: 202,
      highHue: 34,
      sat: 70,
      motion: 0.82,
      trail: 0.88,
      lowForm: "block",
    },
    {
      ...warehouse(),
      id: "copper-current",
      name: "Copper Current",
      scene: "current",
      bg: [12, 7, 12],
      lowHue: 266,
      midHue: 337,
      highHue: 27,
      sat: 71,
      motion: 0.58,
      trail: 0.78,
      lowForm: "ellipse",
    },
    {
      ...warehouse(),
      id: "ion-field",
      name: "Ion Field",
      scene: "field",
      bg: [7, 7, 15],
      lowHue: 215,
      midHue: 276,
      highHue: 166,
      sat: 73,
      motion: 0.70,
      trail: 0.68,
      lowForm: "ring",
    },
    {
      ...warehouse(),
      id: "phase-rotor",
      name: "Phase Rotor",
      scene: "rotor",
      bg: [14, 8, 6],
      lowHue: 24,
      midHue: 345,
      highHue: 55,
      sat: 77,
      motion: 0.95,
      trail: 0.72,
      lowForm: "die",
    },
    {
      ...warehouse(),
      id: "seismic-grid",
      name: "Seismic Grid",
      scene: "grid",
      bg: [5, 12, 10],
      lowHue: 153,
      midHue: 125,
      highHue: 191,
      sat: 68,
      motion: 0.8,
      trail: 0.87,
      lowForm: "block",
    },
    {
      ...warehouse(),
      id: "prism-relay",
      name: "Prism Relay",
      scene: "prism",
      bg: [9, 6, 17],
      lowHue: 197,
      midHue: 285,
      highHue: 343,
      sat: 77,
      motion: 0.83,
      trail: 0.78,
      lowForm: "star",
    },
    warehouse(),
    {
      id: "acid",
      name: "Acid",
      bg: [8, 12, 4],
      lowHue: 78,
      midHue: 96,
      midSpread: 48,
      highHue: 62,
      sat: 82,
      highSat: 70,
      trail: 0.72,
      motion: 1.7,
      density: 1.15,
      lowForm: "block",
      midForm: "polygon",
      highForm: "shards",
      shock: true,
    },
    {
      id: "hypnotic",
      name: "Hypnotic",
      bg: [8, 6, 16],
      lowHue: 262,
      midHue: 286,
      midSpread: 28,
      highHue: 248,
      sat: 42,
      highSat: 24,
      trail: 0.2,
      motion: 0.34,
      density: 0.85,
      lowForm: "ring",
      midForm: "orbit",
      highForm: "rain",
      shock: false,
    },
    {
      id: "industrial",
      name: "Industrial",
      bg: [10, 10, 11],
      lowHue: 210,
      midHue: 200,
      midSpread: 8,
      highHue: 42,
      sat: 10,
      highSat: 8,
      trail: 0.74,
      motion: 0.75,
      density: 0.7,
      lowForm: "block",
      midForm: "polygon",
      highForm: "shards",
      shock: true,
    },
    {
      id: "neon",
      name: "Neon",
      bg: [6, 2, 12],
      lowHue: 322,
      midHue: 186,
      midSpread: 140,
      highHue: 168,
      sat: 90,
      highSat: 80,
      trail: 0.42,
      motion: 1.35,
      density: 1.45,
      lowForm: "ellipse",
      midForm: "ribbon",
      highForm: "ticks",
      shock: true,
    },
    {
      id: "minimal",
      name: "Minimal",
      bg: [6, 6, 7],
      lowHue: 200,
      midHue: 200,
      midSpread: 0,
      highHue: 200,
      sat: 12,
      highSat: 8,
      trail: 0.82,
      motion: 0.45,
      density: 0.5,
      lowForm: "ring",
      midForm: "orbit",
      highForm: "rain",
      shock: false,
    },
  ];

  function clone(style) {
    return {
      id: style.id,
      name: style.name,
      ...(style.scene ? { scene: style.scene } : {}),
      bg: style.bg.slice(),
      lowHue: style.lowHue,
      midHue: style.midHue,
      midSpread: style.midSpread,
      highHue: style.highHue,
      sat: style.sat,
      highSat: style.highSat,
      trail: style.trail,
      motion: style.motion,
      density: style.density,
      lowForm: style.lowForm,
      midForm: style.midForm,
      highForm: style.highForm,
      shock: style.shock,
    };
  }

  function preset(id) {
    for (let i = 0; i < PRESETS.length; i++) {
      if (PRESETS[i].id === id) return clone(PRESETS[i]);
    }
    return warehouse();
  }

  function fromText(text) {
    const raw = String(text || "").trim().toLowerCase();
    if (!raw) return { style: warehouse(), note: "Warehouse" };
    for (let i = 0; i < PRESETS.length; i++) {
      if (PRESETS[i].name.toLowerCase() === raw || PRESETS[i].id === raw) {
        return { style: clone(PRESETS[i]), note: PRESETS[i].name };
      }
    }

    const style = warehouse();
    style.id = "custom";
    style.name = "Custom";
    const words = raw.split(/[^a-z0-9]+/).filter(Boolean);
    const used = [];
    const hues = [];
    const hueNames = [];
    for (let i = 0; i < words.length; i++) {
      if (COLORS[words[i]] != null) {
        hues.push(COLORS[words[i]]);
        hueNames.push(words[i]);
      }
    }
    if (hues.length === 1) {
      style.lowHue = hues[0];
      style.midHue = hues[0];
      style.highHue = hues[0] + 16;
      style.midSpread = 34;
      used.push(hueNames[0]);
    } else if (hues.length >= 2) {
      style.lowHue = hues[0];
      style.midHue = hues[1];
      style.highHue = hues.length > 2 ? hues[2] : hues[1] + 20;
      style.midSpread = Math.max(24, Math.min(170, Math.abs(hues[1] - hues[0])));
      used.push(hueNames[0] + " and " + hueNames[1]);
    }

    function has(list) {
      for (let i = 0; i < list.length; i++) {
        if (words.indexOf(list[i]) !== -1) return list[i];
      }
      return "";
    }

    const lowForms = {
      ellipse: "ellipse",
      oval: "ellipse",
      block: "block",
      square: "block",
      grid: "block",
      geometric: "block",
      ring: "ring",
      rings: "ring",
      circle: "ring",
      circles: "ring",
      flower: "flower",
      petal: "flower",
      petals: "flower",
      bloom: "flower",
      star: "star",
      stars: "star",
      die: "die",
      dice: "die",
      d20: "die",
    };
    const midForms = {
      ribbon: "ribbon",
      fluid: "ribbon",
      organic: "ribbon",
      wave: "ribbon",
      waves: "ribbon",
      polygon: "polygon",
      orbit: "orbit",
      orbital: "orbit",
      spiro: "spiro",
      spirograph: "spiro",
      pendulum: "pendulum",
      harmonograph: "pendulum",
    };
    const highForms = {
      tick: "ticks",
      ticks: "ticks",
      spark: "ticks",
      sparks: "ticks",
      dust: "ticks",
      rain: "rain",
      drip: "rain",
      drizzle: "rain",
      shard: "shards",
      shards: "shards",
      glitch: "shards",
      shatter: "shards",
      sunflower: "sunflower",
      phyllotaxis: "sunflower",
    };
    let lowSet = false;
    let midSet = false;
    let highSet = false;
    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      if (lowForms[word]) {
        style.lowForm = lowForms[word];
        lowSet = true;
        used.push(word);
      }
      if (midForms[word]) {
        style.midForm = midForms[word];
        midSet = true;
        used.push(word);
      }
      if (highForms[word]) {
        style.highForm = highForms[word];
        highSet = true;
        used.push(word);
      }
    }
    if (!midSet && has(["grid", "geometric", "square", "industrial"])) {
      style.midForm = "polygon";
      midSet = true;
    }
    if (!lowSet && has(["industrial"])) {
      style.lowForm = "block";
      lowSet = true;
      used.push("industrial");
    }
    if (!midSet && has(["ring", "rings", "circle", "circles", "minimal"])) {
      style.midForm = "orbit";
    }
    if (!lowSet && has(["minimal"])) {
      style.lowForm = "ring";
      used.push("minimal");
    }
    if (!lowSet && has(["orbit", "orbital"])) {
      style.lowForm = "ring";
    }
    if (has(["harsh"]) && !highSet) {
      style.highForm = "shards";
      used.push("harsh");
    }

    const slowWord = has(["slow", "hypnotic", "drifting", "drift"]);
    const fastWord = has(["fast", "frantic", "acid", "rapid"]);
    const stillWord = has(["still", "static"]);
    if (stillWord) {
      style.motion = 0.12;
      used.push(stillWord);
    } else if (slowWord) {
      style.motion = 0.36;
      used.push(slowWord);
    } else if (fastWord) {
      style.motion = 1.7;
      used.push(fastWord);
    }

    if (has(["trail", "trails", "smear", "ghost"])) {
      style.trail = 0.18;
      used.push("trails");
    } else if (has(["sharp", "clean", "dry"])) {
      style.trail = 0.8;
      used.push("sharp");
    }

    if (has(["neon", "vivid", "acid"])) {
      style.sat = 88;
      style.highSat = 76;
      used.push("neon");
    } else if (has(["muted", "pale", "grey", "gray", "desaturated"])) {
      style.sat = 12;
      style.highSat = 8;
      used.push("muted");
    }

    if (has(["dense", "busy", "thick"])) {
      style.density = 1.5;
      used.push("dense");
    } else if (has(["sparse", "thin"])) {
      style.density = 0.5;
      used.push("sparse");
    }

    if (raw.indexOf("no shock") !== -1 || has(["soft", "smooth"])) {
      style.shock = false;
      used.push("soft");
    } else if (has(["strobe", "punch"])) {
      style.shock = true;
      style.trail = Math.max(style.trail, 0.7);
      used.push("strobe");
    }

    if (has(["dark"])) {
      style.bg = [4, 4, 6];
      used.push("dark");
    } else if (has(["bright"])) {
      style.bg = [18, 18, 22];
      used.push("bright");
    }

    const note = used.length
      ? used.join(" · ")
      : "No style words matched. Try neon, magenta, slow, grid, or rain.";
    return { style: style, note: note };
  }

  function clamp(value, min, max, fallback) {
    const number = Number(value);
    if (!isFinite(number)) return fallback;
    return Math.min(max, Math.max(min, number));
  }

  function pickForm(value, allowed, fallback) {
    const id = String(value || "").toLowerCase();
    for (let i = 0; i < allowed.length; i++) {
      if (allowed[i] === id) return id;
    }
    return fallback;
  }

  function hueOf(value, fallback) {
    if (typeof value === "string") {
      const named = COLORS[value.toLowerCase()];
      if (named != null) return named;
      if (!isFinite(Number(value))) return fallback;
    }
    const number = Number(value);
    if (!isFinite(number)) return fallback;
    return ((number % 360) + 360) % 360;
  }

  // A model reply is only trusted after every field is forced onto a real control.
  function fromSpec(data) {
    const spec = data || {};
    const style = warehouse();
    style.id = "custom";
    const name = String(spec.name || "Prompt").replace(/\s+/g, " ").trim().slice(0, 28);
    style.name = name || "Prompt";
    style.lowHue = hueOf(spec.lowHue, style.lowHue);
    style.midHue = hueOf(spec.midHue, style.midHue);
    style.highHue = hueOf(spec.highHue, style.highHue);
    style.midSpread = clamp(spec.midSpread, 0, 180, Math.max(16, Math.min(160, Math.abs(style.midHue - style.lowHue) || 28)));
    style.sat = clamp(spec.sat, 0, 100, style.sat);
    style.highSat = clamp(spec.highSat, 0, 100, Math.max(8, style.sat * 0.85));
    style.trail = clamp(spec.trail, 0.12, 0.9, style.trail);
    style.motion = clamp(spec.motion, 0.1, 2, style.motion);
    style.density = clamp(spec.density, 0.4, 1.6, style.density);
    style.lowForm = pickForm(spec.lowForm, ["ellipse", "block", "ring", "flower", "star", "die"], style.lowForm);
    style.midForm = pickForm(spec.midForm, ["ribbon", "polygon", "orbit", "spiro", "pendulum"], style.midForm);
    style.highForm = pickForm(spec.highForm, ["ticks", "rain", "shards", "sunflower"], style.highForm);
    style.shock = !(spec.shock === false || spec.shock === "false");
    const grounds = {
      black: [4, 4, 6],
      navy: [4, 8, 18],
      green: [6, 14, 8],
      violet: [12, 6, 18],
      red: [16, 4, 6],
      grey: [12, 12, 13],
      gray: [12, 12, 13],
    };
    const ground = grounds[String(spec.bg || "").toLowerCase()];
    if (ground) style.bg = ground.slice();
    return {
      style: style,
      note: style.name + " · " + style.lowForm + ", " + style.midForm + ", " + style.highForm,
    };
  }

  // Colours and geometry for sustained changes in the mix.
  const PHRASES = {
    intro: { name: "Blue", hue: 224, bg: [6, 10, 24], forms: ["ring", "orbit", "rain"], spread: 0.78 },
    filter: { name: "Violet", hue: 269, bg: [10, 6, 21], forms: ["die", "ribbon", "sunflower"], spread: 0.96 },
    up: { name: "Green", hue: 140, bg: [6, 16, 10], forms: ["flower", "spiro", "sunflower"], spread: 1.12 },
    down: { name: "Amber", hue: 30, bg: [18, 12, 6], forms: ["ellipse", "pendulum", "ticks"], spread: 0.9 },
    chorus: { name: "Magenta", hue: 336, bg: [22, 6, 14], forms: ["star", "polygon", "shards"], spread: 1.02 },
  };
  const RGB_SWATCHES = [
    { name: "Red", hue: 4, bg: [22, 4, 6] },
    { name: "Green", hue: 132, bg: [4, 16, 8] },
    { name: "Blue", hue: 222, bg: [4, 8, 22] },
  ];

  const DROP_MODES = [
    { id: "motion", name: "Colour + shapes" },
    { id: "phrase", name: "Colour only" },
    { id: "rgb", name: "RGB" },
    { id: "off", name: "Off" },
  ];

  function dropMode(id) {
    for (let i = 0; i < DROP_MODES.length; i++) {
      if (DROP_MODES[i].id === id) return DROP_MODES[i];
    }
    return DROP_MODES[0];
  }

  // Apply a transition without changing the player's chosen base template.
  function phraseOf(base, modeId, phrase, tick, variant = false) {
    const mode = dropMode(modeId).id;
    const style = clone(base || warehouse());
    style.strobe = false;
    if (mode === "off" || !phrase) {
      style.drop = false;
      style.phraseLabel = "";
      return style;
    }
    const swatch = mode === "rgb"
      ? RGB_SWATCHES[(Math.max(1, tick) - 1) % RGB_SWATCHES.length]
      : PHRASES[phrase] || PHRASES.intro;
    style.drop = true;
    const alternate = variant && mode !== "rgb";
    if (mode === "motion") {
      if (alternate) {
        const layers = ["low", "mid", "high"];
        layers.forEach((layer, i) => {
          const forms = SHAPES[layer];
          const current = forms.findIndex(({ id }) => id === swatch.forms[i]);
          style[layer + "Form"] = forms[(current + 1) % forms.length].id;
        });
      } else {
        [style.lowForm, style.midForm, style.highForm] = swatch.forms;
      }
      style.bandSpread = swatch.spread * (alternate ? 1.16 : 1);
    }
    const hue = swatch.hue + (alternate ? 24 : 0);
    style.lowHue = hue;
    style.midHue = hue + (mode === "rgb" ? 6 : 16);
    style.highHue = hue + (mode === "rgb" ? 12 : 34);
    style.midSpread = mode === "rgb" ? 14 : 26;
    style.sat = Math.max(style.sat, 76);
    style.highSat = Math.max(style.highSat, 64);
    style.bg = swatch.bg.slice();
    style.phraseLabel = swatch.name;
    return style;
  }

  const SHAPES = {
    low: [
      { id: "ellipse", name: "Ellipse" },
      { id: "block", name: "Block" },
      { id: "ring", name: "Ring" },
      { id: "flower", name: "Flower" },
      { id: "star", name: "Star" },
      { id: "die", name: "Die" },
    ],
    mid: [
      { id: "ribbon", name: "Ribbon" },
      { id: "polygon", name: "Polygon" },
      { id: "orbit", name: "Orbit" },
      { id: "spiro", name: "Spiro" },
      { id: "pendulum", name: "Pendulum" },
    ],
    high: [
      { id: "ticks", name: "Ticks" },
      { id: "rain", name: "Rain" },
      { id: "shards", name: "Shards" },
      { id: "sunflower", name: "Sunflower" },
    ],
  };

  return {
    presets: PRESETS.map(clone),
    preset: preset,
    fromText: fromText,
    fromSpec: fromSpec,
    shapes: SHAPES,
    dropModes: DROP_MODES,
    dropMode: dropMode,
    phraseOf: phraseOf,
  };
})();
