// Loads a track, plays it, and measures techno frequency bands each frame.
const SPECTRUM_FLOOR_DB = -100;
const SPECTRUM_UNITS_PER_DB = 255 / 70;
const DISPLAY_KNEE = 200;
const SPECTRUM_UNITS_PER_LOG_POWER = 10 * SPECTRUM_UNITS_PER_DB / Math.LN10;
const MICROPHONE_ANALYSIS_GAIN = 8;
class TechnoAudio {
  constructor() {
    this.context = null;
    this.analyser = null;
    this.gain = null;
    this.source = null;
    this.buffer = null;
    this.freqData = null;
    this.spectrum = null;
    this.mixBands = new Float32Array(8);
    this.fileName = "";
    this.playing = false;
    this.startedAt = 0;
    this.pausedAt = 0;
    this.sampleRate = 44100;
    this.hzPerBin = 44100 / 2048;
    this.onstate = null;
    this.levels = { sub: 0, kick: 0, bass: 0, mid: 0, high: 0 };
    this.detail = {
      sub: 0,
      kickBody: 0,
      kickClick: 0,
      bass: 0,
      lowMid: 0,
      highMid: 0,
      presence: 0,
      air: 0,
    };
    this.kick = 0;
    this.kickAvg = 0;
    this.kickGate = 0;
    this.prevKick = 0;
    this.click = 0;
    this.clickAvg = 0;
    this.clickGate = 0;
    this.prevClick = 0;
    this._resetDrop();
    this.listening = false;
    this.inputLevel = 0;
    this.roomFloor = null;
    this.roomLearning = null;
    // 1 leaves a band as analysed. Higher lifts quiet energy in that band.
    this.sensitivity = { low: 1, mid: 1, high: 1 };
    this.view = {
      sub: 0,
      kickBody: 0,
      kickClick: 0,
      bass: 0,
      lowMid: 0,
      highMid: 0,
      presence: 0,
      air: 0,
    };
    // How far each band is past "full". The picture spends this on extra rings.
    this.overflow = {
      sub: 0,
      kickBody: 0,
      kickClick: 0,
      bass: 0,
      lowMid: 0,
      highMid: 0,
      presence: 0,
      air: 0,
    };
    this.micStream = null;
    this.micSource = null;
    this.micGain = null;
    this.timeData = null;
    // Narrow bands drive the picture. The five meters are summed from these.
    this.detailBands = [
      { id: "sub", min: 16, max: 45, attack: 0.09, release: 0.42 },
      { id: "kickBody", min: 40, max: 100, attack: 0.012, release: 0.13 },
      { id: "kickClick", min: 2000, max: 5000, attack: 0.008, release: 0.045 },
      { id: "bass", min: 100, max: 250, attack: 0.16, release: 0.4 },
      { id: "lowMid", min: 250, max: 800, attack: 0.03, release: 0.2 },
      { id: "highMid", min: 800, max: 2500, attack: 0.02, release: 0.14 },
      { id: "presence", min: 5000, max: 8000, attack: 0.012, release: 0.07 },
      { id: "air", min: 8000, max: 24000, attack: 0.008, release: 0.04 },
    ];
    // Sixteen equal slices of the hearing range, 20 Hz to 20 kHz, on a log scale.
    this.hearing = new Float32Array(16);
    this.hearingBands = [];
    const hearLo = 20;
    const hearHi = 20000;
    for (let i = 0; i < 16; i++) {
      const min = hearLo * Math.pow(hearHi / hearLo, i / 16);
      const max = hearLo * Math.pow(hearHi / hearLo, (i + 1) / 16);
      const sense = i >= 11 ? "high" : i >= 6 ? "mid" : "low";
      this.hearingBands.push({
        min: min,
        max: max,
        sense: sense,
        attack: sense === "high" ? 0.01 : sense === "mid" ? 0.025 : 0.05,
        release: sense === "high" ? 0.08 : sense === "mid" ? 0.18 : 0.34,
      });
    }
  }

  _createContext() {
    if (this.context) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    this.context = new Ctx();
    this.analyser = this.context.createAnalyser();
    this.analyser.fftSize = 8192;
    // Light analyser smoothing so kick transients still reach the detector.
    this.analyser.smoothingTimeConstant = 0.22;
    this.gain = this.context.createGain();
    // A zero-volume path keeps the analyser running while the mic is muted
    // to the speakers. Without it, the browser stops measuring the input.
    this.keepAlive = this.context.createGain();
    this.keepAlive.gain.value = 0;
    this.analyser.connect(this.gain);
    this.analyser.connect(this.keepAlive);
    this.gain.connect(this.context.destination);
    this.keepAlive.connect(this.context.destination);
    this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
    this.spectrum = new Float32Array(this.analyser.frequencyBinCount);
    this.timeData = new Uint8Array(this.analyser.fftSize);
    this.sampleRate = this.context.sampleRate;
    this.hzPerBin = this.sampleRate / this.analyser.fftSize;
  }

  async ensureContext() {
    this._createContext();
    if (this.context.state === "suspended") {
      await this.context.resume();
    }
  }

  async loadFile(file) {
    this._createContext();
    const bytes = await file.arrayBuffer();
    const buffer = await this.context.decodeAudioData(bytes.slice(0));
    this._haltSource();
    this.buffer = buffer;
    this.fileName = file.name;
    this.pausedAt = 0;
    this.playing = false;
    this._resetAnalysis();
    this._emit();
  }

  async play() {
    if (!this.buffer) return;
    this.stopMic();
    await this.ensureContext();
    if (this.playing) return;
    if (this.pausedAt >= this.buffer.duration - 0.05) {
      this.pausedAt = 0;
      this._resetDrop();
    }
    this._start(this.pausedAt);
    this._emit();
  }

  pause() {
    if (!this.playing) return;
    this.pausedAt = this.getTime();
    this.playing = false;
    this._haltSource();
    this._emit();
  }

  async startMic() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const error = new Error("Microphone is not available in this browser.");
      error.name = "NotSupportedError";
      throw error;
    }
    await this.ensureContext();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    if (this.playing) this.pause();
    this.stopMic();
    if (this.context.state === "suspended") await this.context.resume();
    const track = stream.getAudioTracks()[0];
    if (!track) {
      stream.getTracks().forEach(function (item) { item.stop(); });
      const error = new Error("No microphone track was opened.");
      error.name = "NotFoundError";
      throw error;
    }
    this.micStream = stream;
    this.micGain = this.context.createGain();
    this.micGain.gain.value = MICROPHONE_ANALYSIS_GAIN;
    this.micSource = this.context.createMediaStreamSource(stream);
    this.micSource.connect(this.micGain);
    this.micGain.connect(this.analyser);
    this._routeSpeakers(false);
    this._resetAnalysis();
    this.listening = true;
    this.inputLevel = 0;
    const self = this;
    track.addEventListener("ended", function () {
      if (self.micStream === stream) self.stopMic();
    });
    this.kickGate = 0;
    this.clickGate = 0;
    this.prevKick = 0;
    this.prevClick = 0;
    this._feedCapture();
    this._emit();
  }

  stopMic() {
    if (this.micGain) {
      try {
        this.micGain.disconnect();
      } catch (e) {
        // Already disconnected.
      }
      this.micGain = null;
    }
    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch (e) {
        // Already disconnected.
      }
      this.micSource = null;
    }
    if (this.micStream) {
      const tracks = this.micStream.getTracks();
      for (let i = 0; i < tracks.length; i++) tracks[i].stop();
      this.micStream = null;
    }
    const wasListening = this.listening;
    this.listening = false;
    this.inputLevel = 0;
    this.roomLearning = null;
    this.roomFloor = null;
    if (wasListening) this._resetAnalysis();
    this._routeSpeakers(true);
    if (wasListening) this._emit();
  }

  _routeSpeakers(on) {
    if (!this.gain) return;
    try {
      this.gain.disconnect();
    } catch (e) {
      // Not connected.
    }
    if (on && this.context) this.gain.connect(this.context.destination);
    this._feedCapture();
  }

  // A silent tap the recorder can read. The mic is used while it is open;
  // otherwise the tap hears the track.
  openCapture() {
    this._createContext();
    if (!this.captureDest) {
      this.captureDest = this.context.createMediaStreamDestination();
    }
    this.capturing = true;
    this._feedCapture();
    return this.captureDest.stream;
  }

  closeCapture() {
    this.capturing = false;
    this._feedCapture();
  }

  _feedCapture() {
    if (!this.captureDest) return;
    if (this.gain) {
      try {
        this.gain.disconnect(this.captureDest);
      } catch (e) {
        // Not feeding the recording.
      }
    }
    if (this.micSource) {
      try {
        this.micSource.disconnect(this.captureDest);
      } catch (e) {
        // Not feeding the recording.
      }
    }
    if (!this.capturing) return;
    const source = this.listening && this.micSource ? this.micSource : this.gain;
    if (source) source.connect(this.captureDest);
  }

  async toggle() {
    if (this.playing) {
      this.pause();
      return;
    }
    await this.play();
  }

  // Jump to a time in seconds. Playback continues if it was already running.
  async seek(seconds) {
    if (!this.buffer) return;
    const duration = this.buffer.duration;
    let time = Number(seconds);
    if (!isFinite(time)) return;
    time = Math.min(Math.max(0, time), duration);
    this.kickGate = 0;
    this.prevKick = 0;
    this.kickAvg = 0;
    this.click = 0;
    this.clickGate = 0;
    this.prevClick = 0;
    this.clickAvg = 0;
    this._resetDrop();
    this.pausedAt = time;
    if (this.playing && this.context) {
      this.startedAt = this.context.currentTime;
    }
    if (this.playing) {
      await this.ensureContext();
      if (time >= duration - 0.02) {
        this.playing = false;
        this.pausedAt = duration;
        this._haltSource();
        this._emit();
        return;
      }
      this._start(time);
      this._emit();
      return;
    }
    this._emit();
  }

  getTime() {
    if (!this.buffer) return 0;
    if (!this.playing || !this.context) {
      return Math.min(this.pausedAt, this.buffer.duration);
    }
    const elapsed = this.context.currentTime - this.startedAt;
    const t = this.pausedAt + elapsed;
    return Math.min(Math.max(0, t), this.buffer.duration);
  }

  // Read the spectrum and update band levels. dt is seconds since the last frame.
  sample(dt) {
    if (!this.analyser || !this.spectrum) return;
    this.analyser.getFloatFrequencyData(this.spectrum);
    for (let i = 0; i < this.spectrum.length; i++) {
      const db = this.spectrum[i];
      this.spectrum[i] = db > SPECTRUM_FLOOR_DB ? (db - SPECTRUM_FLOOR_DB) * SPECTRUM_UNITS_PER_DB : 0;
    }
    if (this.listening) this._applyRoomProfile(dt);
    for (let i = 0; i < this.spectrum.length; i++) {
      const level = this.spectrum[i];
      // Reserve meter and crown headroom above the old byte ceiling.
      const displayed = level <= DISPLAY_KNEE ? level
        : DISPLAY_KNEE + 54 * (1 - Math.exp(-(level - DISPLAY_KNEE) / 76));
      this.freqData[i] = Math.round(displayed);
    }
    this._readInputLevel();
    let rawKick = 0;
    let rawClick = 0;
    for (let i = 0; i < this.detailBands.length; i++) {
      const band = this.detailBands[i];
      const raw = this._energy(band.min, band.max);
      if (band.id === "kickBody") rawKick = raw;
      if (band.id === "kickClick") rawClick = raw;
      this.detail[band.id] = this._follow(this.detail[band.id], raw, dt, band.attack, band.release);
      const mix = this._energy(band.min, band.max, true);
      this.mixBands[i] = this._follow(this.mixBands[i], mix, dt, band.attack, band.release);
    }
    this._detectHit("kick", rawKick, dt, 0.18, 0.12);
    this._detectHit("click", rawClick, dt, 0.16, 0.045);
    this._sampleHearing(dt);
    this._applyView();
    this._watchDrop(dt);
  }

  learnRoomNoise() {
    if (!this.listening || this.roomLearning) return;
    // Three one-second peak snapshots. Their median rejects an isolated bump.
    this.roomLearning = {
      windows: Array.from({ length: 3 }, () => new Float32Array(this.spectrum.length)),
      index: 0,
      elapsed: 0,
    };
    this._emit();
  }

  cancelRoomLearning() {
    this.roomLearning = null;
    this._emit();
  }

  clearRoomNoise() {
    this.roomLearning = null;
    this.roomFloor = null;
    this._resetTransitions();
    this._emit();
  }

  _applyRoomProfile(dt) {
    // Each read from the analyser supplies a fresh spectrum. Conditioning these
    // bins affects the detectors and every renderer, never the Web Audio graph.
    const bins = this.spectrum;
    const learn = this.roomLearning;
    if (learn) {
      const peaks = learn.windows[learn.index];
      for (let i = 0; i < bins.length; i++) peaks[i] = Math.max(peaks[i], bins[i]);
      learn.elapsed += dt;
      if (learn.elapsed >= 1) {
        learn.elapsed -= 1;
        learn.index++;
        if (learn.index === learn.windows.length) {
          const [a, b, c] = learn.windows;
          for (let i = 0; i < bins.length; i++) {
            a[i] = a[i] + b[i] + c[i] - Math.max(a[i], b[i], c[i]) - Math.min(a[i], b[i], c[i]);
          }
          this.roomFloor = a;
          this.roomLearning = null;
          this._resetTransitions();
          this._emit();
        }
      }
    }
    if (!this.roomFloor) return;
    for (let i = 0; i < bins.length; i++) {
      const floor = this.roomFloor[i];
      if (floor === 0) continue;
      // A small margin absorbs jitter. Fade in over the next 16 analyser units.
      const excess = bins[i] - floor - 3;
      const mix = Math.min(1, Math.max(0, excess / 16));
      bins[i] *= mix * mix;
    }
  }

  setSensitivity(channel, value) {
    if (channel !== "low" && channel !== "mid" && channel !== "high") return;
    const next = Math.min(7.2, Math.max(0.32, Number(value) || 1));
    this.sensitivity[channel] = next;
  }

  decay(dt) {
    for (let i = 0; i < this.detailBands.length; i++) {
      const band = this.detailBands[i];
      this.detail[band.id] = this._follow(this.detail[band.id], 0, dt, band.attack, band.release);
    }
    this._sampleHearing(dt, true);
    this.kick *= Math.exp(-dt / 0.12);
    this.click *= Math.exp(-dt / 0.045);
    this.kickGate = Math.max(0, this.kickGate - dt);
    this.clickGate = Math.max(0, this.clickGate - dt);
    this._applyView();
    this._watchDrop(dt);
    if (!this.freqData) return;
    const keep = Math.exp(-dt / 0.2);
    for (let i = 0; i < this.freqData.length; i++) {
      this.freqData[i] = this.freqData[i] * keep;
    }
  }

  _start(offset) {
    this._haltSource();
    const source = this.context.createBufferSource();
    source.buffer = this.buffer;
    source.connect(this.analyser);
    const self = this;
    source.onended = function () {
      if (self.source !== source) return;
      self.playing = false;
      self.pausedAt = self.buffer ? self.buffer.duration : 0;
      self.source = null;
      self._emit();
    };
    source.start(0, offset);
    this.source = source;
    this.startedAt = this.context.currentTime;
    this.pausedAt = offset;
    this.playing = true;
  }

  _haltSource() {
    const source = this.source;
    this.source = null;
    if (!source) return;
    source.onended = null;
    try {
      source.stop();
    } catch (e) {
      // Already stopped.
    }
    try {
      source.disconnect();
    } catch (e) {
      // Already disconnected.
    }
  }

  _resetAnalysis() {
    this.levels = { sub: 0, kick: 0, bass: 0, mid: 0, high: 0 };
    this.detail = {
      sub: 0,
      kickBody: 0,
      kickClick: 0,
      bass: 0,
      lowMid: 0,
      highMid: 0,
      presence: 0,
      air: 0,
    };
    this.kick = 0;
    this.kickAvg = 0;
    this.kickGate = 0;
    this.prevKick = 0;
    this.click = 0;
    this.clickAvg = 0;
    this.clickGate = 0;
    this.prevClick = 0;
    this._resetDrop();
    const over = this.overflow;
    if (over) {
      over.sub = 0;
      over.kickBody = 0;
      over.kickClick = 0;
      over.bass = 0;
      over.lowMid = 0;
      over.highMid = 0;
      over.presence = 0;
      over.air = 0;
    }
    if (this.freqData) this.freqData.fill(0);
    this.mixBands.fill(0);
    if (this.hearing) this.hearing.fill(0);
  }

  _sampleHearing(dt, silent) {
    if (!this.hearing) return;
    const gain = this.sensitivity;
    for (let i = 0; i < this.hearingBands.length; i++) {
      const band = this.hearingBands[i];
      const raw = silent ? 0 : this._energy(band.min, band.max);
      const level = this._lift(raw, gain[band.sense]).level;
      this.hearing[i] = this._follow(this.hearing[i], level, dt, band.attack, band.release);
    }
  }

  _resetDrop() {
    this.section = "groove";
    this.dropPulse = 0;
    this.phrase = "";
    this.phraseMove = "";
    this.phraseTick = 0;
    this.phraseVariant = false;
    this.bpm = 128;
    this.beatDur = 60 / 128;
    this.beatPhase = 0;
    this.beatCount = 0;
    this._resetTransitions();
    this.kickIntervals = [];
    this.lastKickAt = 0;
    this.kickMarked = false;
    this.playClock = 0;
  }

  _resetTransitions() {
    this.transition = {
      fast: new Float32Array(3),
      reference: new Float32Array(3),
      age: 0,
      hold: 0,
      candidate: "",
      stableFor: 0,
    };
  }

  _watchDrop(dt) {
    this.dropPulse *= Math.exp(-dt / 0.42);
    if (!this.playing && !this.listening) return;
    this.playClock += dt;
    this._followTempo();
    this.beatPhase += dt / this.beatDur;
    while (this.beatPhase >= 1) {
      this.beatPhase -= 1;
      this.beatCount++;
    }
    if (!this.roomLearning) this._watchTransition(dt);
  }

  _watchTransition(dt) {
    const t = this.transition;
    const [sub, kickBody, kickClick, bassBand, lowMid, highMid, presence, air] = this.mixBands;
    const low = Math.max(sub, kickBody * 0.82, bassBand);
    const mid = Math.max(lowMid, highMid, kickClick * 0.52);
    const high = Math.max(presence, air);
    const fastRate = 1 - Math.exp(-dt / 0.30);
    const referenceTime = t.hold > 0 ? 0.22 : 3.8;
    const referenceRate = 1 - Math.exp(-dt / referenceTime);
    t.fast[0] += (low - t.fast[0]) * fastRate;
    t.fast[1] += (mid - t.fast[1]) * fastRate;
    t.fast[2] += (high - t.fast[2]) * fastRate;
    t.age += dt;
    t.hold = Math.max(0, t.hold - dt);
    if (t.age < 1) {
      t.reference.set(t.fast);
      return;
    }

    const [bass, body, top] = t.fast;
    const [refBass, refBody, refTop] = t.reference;
    const bassChange = bass - refBass;
    const midChange = body - refBody;
    const highChange = top - refTop;
    const level = bass * 0.44 + body * 0.34 + top * 0.22;
    const levelChange = bassChange * 0.44 + midChange * 0.34 + highChange * 0.22;
    const refLevel = level - levelChange;
    const timbreChange = midChange * 0.35 + highChange * 0.65;
    // Small differences matter in a loud, already dense mix. Quiet bands
    // keep the original higher threshold so room noise and hits don't cycle scenes.
    const lowHeadroom = Math.max(0, Math.min(1, (refBass - 0.65) / 0.38));
    const topHeadroom = Math.max(0, Math.min(1, (refBody * 0.35 + refTop * 0.65 - 0.68) / 0.35));
    let candidate = "";
    if (t.hold === 0) {
      if (levelChange < -0.13 && level < refLevel * 0.68
          && (midChange < -0.09 || highChange < -0.12)
          && (bassChange < -0.09 || refBass < 0.10)) candidate = "breakdown";
      else if (bassChange > (0.18 - lowHeadroom * 0.09)) candidate = "bassIn";
      else if (bassChange < -(0.15 - lowHeadroom * 0.06)) candidate = "bassOut";
      else if (timbreChange > (0.115 - topHeadroom * 0.05)) candidate = "opens";
      else if (timbreChange < -(0.115 - topHeadroom * 0.05)) candidate = "filters";
    }

    if (candidate !== t.candidate) {
      t.candidate = candidate;
      t.stableFor = 0;
    }
    if (candidate) {
      t.stableFor += dt;
      if (t.stableFor >= 0.27) {
        this._setTransition(candidate);
        // Accept the new mix as the reference, then give its tails time to settle.
        t.reference.set(t.fast);
        t.hold = Math.max(0.8, this.beatDur * 2);
        t.candidate = "";
        t.stableFor = 0;
      }
    } else {
      for (let i = 0; i < 3; i++) t.reference[i] += (t.fast[i] - t.reference[i]) * referenceRate;
    }
  }

  _followTempo() {
    if (this.kick > 0.88 && !this.kickMarked) {
      this.kickMarked = true;
      if (this.lastKickAt > 0) {
        const gap = this.playClock - this.lastKickAt;
        if (gap > 0.3 && gap < 1.05) {
          this.kickIntervals.push(gap);
          if (this.kickIntervals.length > 8) this.kickIntervals.shift();
          const sorted = this.kickIntervals.slice().sort(function (a, b) { return a - b; });
          const mid = sorted[Math.floor(sorted.length / 2)];
          this.beatDur = this.beatDur * 0.65 + mid * 0.35;
          this.bpm = Math.round(60 / this.beatDur);
        }
      }
      this.lastKickAt = this.playClock;
      if (this.beatPhase > 0.62) this.beatPhase -= 1;
      else if (this.beatPhase > 0.15) this.beatPhase *= 0.4;
    }
    if (this.kick < 0.28) this.kickMarked = false;
  }

  _setTransition(change) {
    const transitions = {
      bassIn: ["chorus", "Bass return"],
      bassOut: ["down", "Bass cut"],
      opens: ["up", "Top end opens"],
      filters: ["filter", "Top end filters"],
      breakdown: ["intro", "Breakdown"],
    };
    const [phrase, move] = transitions[change];
    this.section = phrase;
    this.phraseVariant = this.phrase === phrase && !this.phraseVariant;
    this.phrase = phrase;
    this.phraseMove = move;
    this.phraseTick++;
    this.dropPulse = 0.45;
  }

  // level is what fits in the shape, 0 to 1. over is the part that does not
  // fit: a full band spills a little, and a raised sensitivity spills more.
  _lift(value, gain) {
    const g = gain > 0 ? gain : 1;
    const v = Math.max(0, Math.min(1, value));
    const level = g > 0.98 && g < 1.02 ? v : Math.min(1, Math.pow(v, 1 / g));
    const over = Math.max(0, v * g - 0.72);
    return { level: level, over: over };
  }

  _applyView() {
    const s = this.sensitivity;
    const d = this.detail;
    const v = this.view;
    const o = this.overflow;
    const sub = this._lift(d.sub, s.low);
    const kickBody = this._lift(d.kickBody, s.low);
    const bass = this._lift(d.bass, s.low);
    const lowMid = this._lift(d.lowMid, s.mid);
    const highMid = this._lift(d.highMid, s.mid);
    const kickClick = this._lift(d.kickClick, s.high);
    const presence = this._lift(d.presence, s.high);
    const air = this._lift(d.air, s.high);
    v.sub = sub.level;
    v.kickBody = kickBody.level;
    v.bass = bass.level;
    v.lowMid = lowMid.level;
    v.highMid = highMid.level;
    v.kickClick = kickClick.level;
    v.presence = presence.level;
    v.air = air.level;
    o.sub = sub.over;
    o.kickBody = kickBody.over;
    o.bass = bass.over;
    o.lowMid = lowMid.over;
    o.highMid = highMid.over;
    o.kickClick = kickClick.over;
    o.presence = presence.over;
    o.air = air.over;
    this.levels.sub = v.sub;
    this.levels.kick = Math.min(1, v.kickBody * 0.75 + v.kickClick * 0.45 + this.kick * 0.25);
    this.levels.bass = v.bass;
    this.levels.mid = Math.min(1, Math.max(v.lowMid, v.highMid));
    this.levels.high = Math.min(1, Math.max(v.presence, v.air));
  }

  _energy(minHz, maxHz, forTransitions = false) {
    const bins = forTransitions ? this.spectrum : this.freqData;
    const first = Math.max(1, Math.ceil(minHz / this.hzPerBin));
    if (first >= bins.length) return 0;
    const last = Math.max(first, Math.min(bins.length - 1, Math.floor(maxHz / this.hzPerBin)));
    let peak = 0;
    for (let i = first; i <= last; i++) {
      if (bins[i] > peak) peak = bins[i];
    }
    const floor = this.listening ? 10 : 36;
    if (peak <= floor) return 0;
    if (forTransitions) {
      // Count other strong frequencies near the peak so a held note doesn't
      // completely hide percussion or harmonics entering the same band.
      let power = 0;
      for (let i = first; i <= last; i++) {
        if (bins[i] > floor && bins[i] > peak - 55) {
          power += Math.exp((bins[i] - peak) / SPECTRUM_UNITS_PER_LOG_POWER);
        }
      }
      peak += Math.min(24, SPECTRUM_UNITS_PER_LOG_POWER * Math.log(power));
    }
    const level = Math.pow((peak - floor) / (255 - floor), 0.8);
    return forTransitions ? level : Math.min(1, level);
  }

  _readInputLevel() {
    if (!this.timeData) return;
    this.analyser.getByteTimeDomainData(this.timeData);
    let peak = 0;
    for (let i = 0; i < this.timeData.length; i += 16) {
      const sample = Math.abs(this.timeData[i] - 128);
      if (sample > peak) peak = sample;
    }
    const level = Math.min(1, peak / 128);
    this.inputLevel = this.inputLevel + (level - this.inputLevel) * 0.35;
  }

  _follow(current, target, dt, attack, release) {
    const tau = target > current ? attack : release;
    const k = 1 - Math.exp(-dt / tau);
    return current + (target - current) * k;
  }

  // Fire when a band jumps above its recent average. `which` is "kick" or "click".
  _detectHit(which, raw, dt, floor, decay) {
    const avgKey = which + "Avg";
    const gateKey = which + "Gate";
    const prevKey = "prev" + which.charAt(0).toUpperCase() + which.slice(1);
    const follow = 1 - Math.exp(-dt / 0.35);
    this[avgKey] += (raw - this[avgKey]) * follow;
    this[which] *= Math.exp(-dt / decay);
    this[gateKey] = Math.max(0, this[gateKey] - dt);
    const rising = raw > this[prevKey] + 0.04;
    this[prevKey] = raw;
    if (this[gateKey] <= 0 && raw > floor && raw > this[avgKey] * 1.28 && rising) {
      this[which] = 1;
      this[gateKey] = which === "click" ? 0.06 : 0.11;
    }
  }

  _emit() {
    if (this.onstate) this.onstate();
  }
}
