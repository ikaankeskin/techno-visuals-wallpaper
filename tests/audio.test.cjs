const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadClass(file, name) {
  const source = readFileSync(path.join(__dirname, "../js", file), "utf8");
  return vm.runInNewContext(source + "\n" + name);
}

const TechnoAudio = loadClass("audio.js", "TechnoAudio");
const Visuals = loadClass("visuals.js", "TechnoVisuals");
const View3d = loadClass("view3d.js", "TechnoView");

function fixture() {
  const audio = new TechnoAudio();
  audio.listening = true;
  audio.sampleRate = 48000;
  audio.hzPerBin = 48000 / 8192;
  audio.freqData = new Uint8Array(4096);
  audio.spectrum = new Float32Array(4096);
  const input = new Float32Array(4096).fill(-Infinity);
  audio.analyser = { getFloatFrequencyData: (target) => target.set(input) };
  function tone(hz, strength) {
    input[Math.round(hz / audio.hzPerBin)] = strength > 0 ? -100 + strength * 70 / 255 : -Infinity;
  }
  function frames(count) {
    for (let i = 0; i < count; i++) audio.sample(1 / 60);
  }
  return { audio, tone, frames };
}

test("visual gain can change mid-loop without moving any hits, beats or phrases", () => {
  function replay(sweep) {
    const { audio, tone, frames } = fixture();
    const events = [];
    let maxBass = 0;
    for (let i = 0; i < 1200; i++) {
      const gain = sweep ? [0.32, 3, 7.2][Math.floor(i / 83) % 3] : 1;
      for (const channel of ["low", "mid", "high"]) audio.setSensitivity(channel, gain);
      tone(65, i % 30 < 3 ? 140 : 0);
      tone(3000, i % 15 === 4 ? 110 : 0);
      tone(150, Math.floor(i / 240) % 2 === 1 ? 175 : 0);
      frames(1);
      maxBass = Math.max(maxBass, audio.view.bass);
      events.push([audio.kick === 1, audio.click === 1, audio.beatCount, audio.bpm, audio.phraseTick, audio.phrase]);
    }
    return { events, maxBass };
  }
  const fixed = replay(false);
  const swept = replay(true);
  assert.equal(fixed.events.filter(e => e[0]).length, 40);
  assert.equal(fixed.events.filter(e => e[1]).length, 80);
  assert.ok(fixed.events.at(-1)[4] > 0);
  assert.deepEqual(swept.events, fixed.events);
  assert.ok(swept.maxBass > fixed.maxBass);
});

test("a faint hum cannot trigger a kick by increasing visual sensitivity", () => {
  const { audio, tone, frames } = fixture();
  audio.setSensitivity("low", 3);
  tone(65, 20);
  frames(1);
  assert.equal(audio.kick, 0);
  frames(120);
  assert.ok(audio.hearing[2] > 0.4);
});

test("calibration removes room hum in all views and passes a quiet hat", () => {
  const { audio, tone, frames } = fixture();
  tone(65, 65);
  audio.learnRoomNoise();
  frames(65);
  tone(9000, 160); // A single accidental sound during the middle window.
  frames(1);
  tone(9000, 0);
  frames(200);
  assert.ok(audio.roomFloor);
  assert.equal(audio.roomLearning, null);
  assert.ok(audio.view.kickBody < 0.001);
  assert.ok(Math.max(...audio.hearing) < 0.08);
  const visual = Object.create(Visuals.prototype);
  visual.style = { lowHue: 0, highHue: 220 };
  visual.airSpin = 0;
  let rays = 0;
  const ctx = new Proxy({}, { get: (_, method) => () => { if (method === "stroke") rays++; } });
  visual._drawCrown(ctx, audio, 0, 0, 100, 1);
  assert.equal(rays, 0);
  const lines = [];
  View3d.prototype._crown(lines, audio, visual, {r: 1});
  assert.equal(lines.length, 0);
  tone(9000, 52);
  frames(3);
  assert.ok(audio.view.air > 0.15 && audio.hearing.some(v => v > 0.15));
  tone(65, 150);
  frames(1);
  assert.equal(audio.kick, 1);
  visual._drawCrown(ctx, audio, 0, 0, 100, 1);
  View3d.prototype._crown(lines, audio, visual, {r: 1});
  assert.ok(rays > 0 && lines.length > 0);
});

test("relearning can be cancelled, clear restores input, file playback bypasses calibration", () => {
  const { audio, tone, frames } = fixture();
  tone(65, 64);
  audio.learnRoomNoise();
  frames(190);
  const first = audio.roomFloor;
  audio.learnRoomNoise();
  frames(30);
  audio.cancelRoomLearning();
  assert.equal(audio.roomFloor, first);
  audio.clearRoomNoise();
  frames(1);
  assert.equal(audio.freqData[Math.round(65 / audio.hzPerBin)], 64);
  audio.learnRoomNoise();
  frames(190);
  audio.stopMic();
  assert.equal(audio.roomFloor, null);
  assert.equal(audio.roomLearning, null);
  audio.playing = true;
  audio.learnRoomNoise();
  assert.equal(audio.roomLearning, null);
  frames(10);
  assert.ok(audio.view.kickBody > 0.1);
});

for (const source of ["file", "microphone"]) {
  test(source + " detects a mix transition within a second without reacting to individual hits", () => {
    const { audio, tone, frames } = fixture();
    audio.playing = source === "file";
    audio.listening = !audio.playing;
    tone(550, 125);
    const change = (label, update, maxFrames = 60) => {
      const tick = audio.phraseTick;
      update();
      for (let i = 0; i < maxFrames && audio.phraseTick === tick; i++) frames(1);
      assert.equal(audio.phraseTick, tick + 1);
      assert.equal(audio.phraseMove, label);
      frames(180);
      assert.equal(audio.phraseTick, tick + 1);
    };

    frames(180);
    tone(65, 195);
    tone(9000, 195);
    frames(4);
    tone(65, 0);
    tone(9000, 0);
    frames(90);
    assert.equal(audio.phraseTick, 0, "a single kick and hat shouldn't switch scenes");

    for (let beat = 0; beat < 24; beat++) {
      tone(65, 195);
      tone(9000, 195);
      frames(4);
      tone(65, 0);
      tone(9000, 0);
      frames(22);
      if (beat === 11) assert.ok(audio.phraseTick <= 1, "percussion entering can count as one scene change");
    }
    assert.ok(audio.phraseTick <= 1, "regular kicks and hats shouldn't cycle scenes");
    frames(180);

    change("Bass return", () => tone(145, 190));
    change("Top end opens", () => { tone(1900, 188); tone(9000, 164); });
    change("Top end filters", () => { tone(1900, 0); tone(9000, 0); });
    change("Bass cut", () => tone(145, 0));
  });
}

test("a quiet breakdown is distinct from a bass cut", () => {
  const { audio, tone, frames } = fixture();
  tone(145, 180);
  tone(550, 155);
  tone(9000, 145);
  frames(240);
  tone(145, 0);
  tone(550, 0);
  tone(9000, 0);
  frames(60);
  assert.equal(audio.phraseMove, "Breakdown");
});

test("only Colour + shapes replaces the chosen forms", () => {
  const style = loadClass("style.js", "TechnoStyle");
  const base = style.preset("industrial");
  const motion = style.phraseOf(base, "motion", "chorus", 1);
  const colour = style.phraseOf(base, "phrase", "chorus", 1);
  assert.equal(motion.lowForm, "star");
  assert.equal(motion.phraseLabel, "Magenta");
  assert.equal(colour.lowForm, "block");
  assert.equal(colour.lowHue, motion.lowHue);
  assert.notEqual(motion.bandSpread, style.phraseOf(base, "motion", "intro", 2).bandSpread);
});

for (const source of ["file", "microphone"]) {
  test(source + " keeps detecting successive bass rises above the old FFT ceiling", () => {
    const { audio, tone, frames } = fixture();
    audio.playing = source === "file";
    audio.listening = !audio.playing;
    const units = db => (db + 100) * 255 / 70;
    const bassBin = Math.round(145 / audio.hzPerBin);
    tone(550, units(-45));
    tone(145, units(-28));
    frames(180);
    assert.equal(audio.phraseTick, 0);
    const level = audio.freqData[bassBin];
    assert.ok(level < 255);

    tone(145, units(-15));
    frames(65);
    assert.equal(audio.phraseMove, "Bass return");
    assert.equal(audio.phraseTick, 1);
    assert.equal(audio.phraseVariant, false);
    assert.ok(audio.freqData[bassBin] > level && audio.freqData[bassBin] < 255);
    frames(130);

    tone(145, units(-2));
    frames(65);
    assert.equal(audio.phraseMove, "Bass return");
    assert.equal(audio.phraseTick, 2);
    assert.equal(audio.phraseVariant, true);
    frames(130);
    assert.equal(audio.phraseTick, 2, "a held loud band should not keep triggering");
  });
}

test("strong neighbours change the measured band even if its loudest bin stays the same", () => {
  const { audio, tone, frames } = fixture();
  tone(6500, 280);
  frames(1);
  const oneTone = audio._energy(5000, 8000, true);
  for (const hz of [5400, 5800, 6200, 7200]) tone(hz, 275);
  frames(1);
  assert.ok(audio._energy(5000, 8000, true) > oneTone + 0.06);
});

test("repeating a transition changes its look while retaining its colour family", () => {
  const style = loadClass("style.js", "TechnoStyle");
  for (const move of ["chorus", "down", "intro", "up", "filter"]) {
    const before = style.phraseOf(null, "motion", move, 1);
    const after = style.phraseOf(null, "motion", move, 2, true);
    assert.notEqual(after.lowHue, before.lowHue);
    assert.notEqual(after.lowForm, before.lowForm);
    assert.equal(after.phraseLabel, before.phraseLabel);
  }
});
