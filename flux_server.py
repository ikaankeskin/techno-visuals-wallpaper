"""Serve the visualizer and run FLUX locally with a saved MFLUX checkpoint."""
import argparse
from functools import partial
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import secrets
import subprocess
import tempfile
import threading
from urllib.parse import urlsplit

PROJECT_DIR = Path(__file__).resolve().parent
PORT = 8766
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"


class VisualizerHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, generator, model, generation_lock, **kwargs):
        self.generator = generator
        self.model = model
        self.generation_lock = generation_lock
        super().__init__(*args, directory=PROJECT_DIR, **kwargs)

    def _local_request(self):
        port = self.server.server_port
        allowed = {f"127.0.0.1:{port}", f"localhost:{port}"}
        host = self.headers.get("Host")
        return host in allowed and self.headers.get("Origin") in (None, f"http://{host}")

    def _serve_static(self, handler):
        path = urlsplit(self.path).path
        file = Path(self.translate_path(path)).resolve()
        static = (
            file == PROJECT_DIR or file == PROJECT_DIR / "index.html"
            or file.parent in (PROJECT_DIR / "js", PROJECT_DIR / "css") and file.is_file()
        )
        if not self._local_request() or not static:
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        handler()

    def do_GET(self):
        self._serve_static(super().do_GET)

    def do_HEAD(self):
        self._serve_static(super().do_HEAD)

    def _error(self, status, message):
        self._reply(status, "application/json", json.dumps({"error": message}).encode("utf-8"))

    def _reply(self, status, content_type, data):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        if self.path != "/api/draw":
            self._error(404, "Unknown endpoint.")
            return
        if not self._local_request() or self.headers.get("X-Techno-Draw") != "1":
            self._error(403, "Open the visualizer from the local FLUX server.")
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 4096 or self.headers.get_content_type() != "application/json":
                raise ValueError
            prompt = json.loads(self.rfile.read(size))["prompt"]
            if not isinstance(prompt, str) or not 0 < len(prompt.strip()) <= 750:
                raise ValueError
        except (ValueError, KeyError, TypeError):
            self._error(400, "A valid drawing prompt is required.")
            return

        if not self.generation_lock.acquire(blocking=False):
            self._error(409, "FLUX is already drawing. Try again in a moment.")
            return
        try:
            image = self._generate(prompt.strip())
        except subprocess.TimeoutExpired:
            self._error(504, "FLUX took too long to finish drawing.")
        except (OSError, ValueError) as error:
            self.log_error("FLUX failed: %s", error)
            self._error(503, "FLUX could not generate an image. Check the local server terminal.")
        else:
            self._reply(200, "image/png", image)
        finally:
            self.generation_lock.release()

    def _generate(self, prompt):
        with tempfile.TemporaryDirectory(prefix="techno-flux-") as temp:
            output = Path(temp) / "drawing.png"
            command = [
                str(self.generator),
                "--model", str(self.model), "--base-model", "flux2-klein-4b",
                "--steps", "4", "--guidance", "1.0",
                "--width", "768", "--height", "768",
                "--seed", str(secrets.randbelow(2**31)),
                "--output", str(output),
                f"--prompt={prompt}",
            ]
            result = subprocess.run(
                command, timeout=240, check=False,
                env={**os.environ, "HF_HUB_OFFLINE": "1", "TRANSFORMERS_OFFLINE": "1"},
            )
            if result.returncode or not output.is_file():
                raise ValueError(f"MFLUX exited with status {result.returncode}")
            image = output.read_bytes()
            if not image.startswith(PNG_SIGNATURE):
                raise ValueError("MFLUX did not return a PNG")
            return image


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--generator", type=Path, required=True)
    parser.add_argument("--model", type=Path, required=True)
    args = parser.parse_args()
    if not args.generator.is_file() or not args.model.is_dir():
        parser.error("The generator or model is missing. Run bash start-flux.sh --setup.")

    handler = partial(
        VisualizerHandler, generator=args.generator.resolve(),
        model=args.model.resolve(), generation_lock=threading.Lock(),
    )
    with ThreadingHTTPServer(("127.0.0.1", PORT), handler) as server:
        print(f"Open http://127.0.0.1:{PORT}/ for local FLUX Draw.", flush=True)
        print(f"Using saved weights in {args.model.resolve()}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
