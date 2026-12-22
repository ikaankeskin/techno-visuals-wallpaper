// Both the Mac app and localhost server draw from the same saved checkpoint.
const TechnoDraw = (function () {
  function shapePrompt(text) {
    const subject = text.trim() || "a small sculpture made from twisted brushed steel";
    return "An isolated industrial techno sculpture of " + subject + ". " +
      "A single object, entirely in frame and centred with wide margins. Packshot against a uniform pure black background. " +
      "Dark brushed metal with clean reflections and a cool rim light that defines the silhouette. " +
      "The surface has real texture with crisp highlights. The frame contains only the object.";
  }

  function cutout(image) {
    const source = document.createElement("canvas");
    const width = source.width = image.naturalWidth;
    const height = source.height = image.naturalHeight;
    const ctx = source.getContext("2d");
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, width, height);
    const luminance = new Float32Array(width * height);
    const border = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        const j = i * 4;
        luminance[i] = pixels.data[j] * 0.2126 + pixels.data[j + 1] * 0.7152 + pixels.data[j + 2] * 0.0722;
        if (x < 4 || x >= width - 4 || y < 4 || y >= height - 4) border.push(luminance[i]);
      }
    }
    border.sort((a, b) => a - b);
    const floor = Math.max(12, border[Math.floor(border.length * 0.92)] + 8);
    let left = width, right = -1, top = height, bottom = -1, lit = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        const excess = luminance[i] - floor;
        const fade = Math.max(0, Math.min(1, excess / 42));
        const alpha = Math.round(255 * fade);
        pixels.data[i * 4 + 3] = alpha;
        if (alpha < 75) continue;
        lit++;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
    if (floor > 100 || lit < width * height * 0.008 || lit > width * height * 0.70) {
      return { canvas: softEdges(image), soft: true };
    }
    ctx.putImageData(pixels, 0, 0);

    const cropWidth = right - left + 1;
    const cropHeight = bottom - top + 1;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 768;
    const scale = (canvas.width * 0.76) / Math.max(cropWidth, cropHeight);
    canvas.getContext("2d").drawImage(source, (canvas.width - cropWidth * scale) / 2 - left * scale,
      (canvas.height - cropHeight * scale) / 2 - top * scale, width * scale, height * scale);
    return { canvas, soft: false };
  }

  function softEdges(image) {
    const canvas = document.createElement("canvas");
    const size = canvas.width = canvas.height = 768;
    const ctx = canvas.getContext("2d");
    const scale = size * 0.80 / Math.max(image.naturalWidth, image.naturalHeight);
    const width = image.naturalWidth * scale;
    const height = image.naturalHeight * scale;
    const x = (size - width) / 2;
    const y = (size - height) / 2;
    ctx.drawImage(image, x, y, width, height);
    ctx.globalCompositeOperation = "destination-in";
    ctx.translate(size / 2, size / 2);
    ctx.scale(width / 2, height / 2);
    const edge = ctx.createRadialGradient(0, 0, 0.62, 0, 0, 1);
    edge.addColorStop(0, "#fff");
    edge.addColorStop(1, "transparent");
    ctx.fillStyle = edge;
    ctx.fillRect(-1, -1, 2, 2);
    return canvas;
  }

  async function generate(text, onStatus) {
    const native = window.webkit?.messageHandlers?.localFlux;
    if (native) {
      onStatus("FLUX is drawing from the saved model on this Mac.");
      const { png, cancelled } = await native.postMessage({ action: "draw", prompt: shapePrompt(text) });
      if (cancelled) return null;
      if (!png) throw new Error("FLUX finished without an image. Open the FLUX console for details.");
      onStatus("Decoding the generated image…");
      return styleImage("data:image/png;base64," + png, onStatus);
    }
    if (location.port !== "8766" || !["localhost", "127.0.0.1"].includes(location.hostname)) {
      throw new Error("Start the local FLUX server with bash start-flux.sh --setup, then open http://127.0.0.1:8766/.");
    }
    onStatus("FLUX is loading the saved weights and drawing on this Mac.");
    let response;
    try {
      response = await fetch("/api/draw", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Techno-Draw": "1" },
        body: JSON.stringify({ prompt: shapePrompt(text) }),
      });
    } catch (error) {
      throw new Error("The local FLUX server could not be reached. Check that its Terminal window is open.");
    }
    const type = response.headers.get("Content-Type") || "";
    if (type.startsWith("application/json")) {
      const { error } = await response.json();
      throw new Error(error || "FLUX could not draw this prompt.");
    }
    if (!response.ok || !type.startsWith("image/png")) {
      throw new Error("FLUX did not return a PNG. Check the local server terminal.");
    }

    const url = URL.createObjectURL(await response.blob());
    try {
      return await styleImage(url, onStatus);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function styleImage(url, onStatus) {
    const image = await new Promise((resolve, reject) => {
      const source = new Image();
      source.onload = () => resolve(source);
      source.onerror = () => reject(new Error("FLUX saved an image, but Studio could not decode it."));
      source.src = url;
    });
    onStatus("Preparing the drawing for the visualiser…");
    return cutout(image);
  }

  return { generate };
})();
