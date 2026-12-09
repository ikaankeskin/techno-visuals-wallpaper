// Turns a sentence about shapes and colours into one visualiser template.
// Chrome's built-in model does the reading on this machine. Other browsers
// fall back to the word list in TechnoStyle.
const TechnoPrompt = (function () {
  const OPTIONS = {
    expectedInputs: [{ type: "text", languages: ["en"] }],
    expectedOutputs: [{ type: "text", languages: ["en"] }],
  };

  const SCHEMA = {
    type: "object",
    properties: {
      name: { type: "string" },
      lowHue: { type: "number" },
      midHue: { type: "number" },
      highHue: { type: "number" },
      sat: { type: "number" },
      trail: { type: "number" },
      motion: { type: "number" },
      density: { type: "number" },
      lowForm: { type: "string", enum: ["ellipse", "block", "ring", "flower", "star", "die"] },
      midForm: { type: "string", enum: ["ribbon", "polygon", "orbit", "spiro", "pendulum"] },
      highForm: { type: "string", enum: ["ticks", "rain", "shards", "sunflower"] },
      shock: { type: "boolean" },
      bg: { type: "string", enum: ["black", "navy", "green", "violet", "red", "grey"] },
    },
    required: ["name", "lowHue", "midHue", "highHue", "lowForm", "midForm", "highForm"],
  };

  const INSTRUCTIONS = "Map the sentence onto the JSON fields. Hues are degrees: red 4, gold 46, green 128, cyan 185, blue 210, violet 268, magenta 320. lowForm is ellipse, block, ring, flower, star, or die. midForm is ribbon, polygon, orbit, spiro, or pendulum. highForm is ticks, rain, shards, or sunflower. sat is 0-100. trail is 0.15 for long smears and 0.8 for a sharp picture. motion is 0.2 slow to 1.8 fast. density is 0.5 to 1.5. shock is true or false. bg is black, navy, green, violet, red, or grey. Use the shapes and colours they named.";

  let session = null;
  let opening = null;

  function wordsOnly(text, why) {
    const result = TechnoStyle.fromText(text);
    result.note = result.note + " · " + why;
    return result;
  }

  function openSession(onStatus) {
    if (session) return Promise.resolve(session);
    if (opening) return opening;
    if (typeof LanguageModel.availability === "function") {
      LanguageModel.availability(OPTIONS).then(function (state) {
        if (state === "downloadable" || state === "downloading") onStatus("Downloading the on-device model…");
      }).catch(function () {});
    }
    // Called in the Apply click so the browser still counts it as a user gesture.
    let created;
    try {
      created = LanguageModel.create({
        expectedInputs: OPTIONS.expectedInputs,
        expectedOutputs: OPTIONS.expectedOutputs,
        initialPrompts: [{ role: "system", content: INSTRUCTIONS }],
        monitor: function (monitor) {
          monitor.addEventListener("downloadprogress", function (event) {
            onStatus("Downloading the on-device model… " + Math.round((event.loaded || 0) * 100) + "%");
          });
        },
      });
    } catch (error) {
      return Promise.reject(error);
    }
    opening = created.then(function (createdSession) {
      session = createdSession;
      opening = null;
      return session;
    }, function (error) {
      opening = null;
      throw error;
    });
    return opening;
  }

  function parseReply(raw) {
    const text = String(raw || "").trim();
    try {
      return JSON.parse(text);
    } catch (error) {
      const start = text.indexOf("{");
      const end = text.lastIndexOf("}");
      if (start === -1 || end <= start) throw error;
      return JSON.parse(text.slice(start, end + 1));
    }
  }

  function ask(active, text) {
    return active.prompt(text, { responseConstraint: SCHEMA }).catch(function (error) {
      if (!error || (error.name !== "NotSupportedError" && error.name !== "QuotaExceededError")) throw error;
      return active.prompt(text);
    });
  }

  function compose(text, onStatus) {
    const trimmed = String(text || "").trim();
    if (!trimmed) return Promise.resolve(TechnoStyle.fromText(""));
    const named = TechnoStyle.fromText(trimmed);
    if (named.style.id !== "custom") return Promise.resolve(named);
    if (typeof LanguageModel === "undefined") {
      return Promise.resolve(wordsOnly(trimmed, "this browser has no on-device model, so the words were read directly"));
    }
    onStatus("Reading the prompt…");
    return openSession(onStatus).then(function (active) {
      onStatus("Reading the prompt…");
      return ask(active, trimmed);
    }).then(function (raw) {
      if (String(raw || "").indexOf("On-device model is not available") !== -1) {
        return wordsOnly(trimmed, "this browser has no on-device model, so the words were read directly");
      }
      const result = TechnoStyle.fromSpec(parseReply(raw));
      result.note = "Model · " + result.note;
      return result;
    }).catch(function () {
      return wordsOnly(trimmed, "the model could not answer, so the words were read directly");
    });
  }

  return { compose: compose };
})();
