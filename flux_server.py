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
import sys
import tempfile
import threading
import time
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
            image = generate_image(self.generator, self.model, prompt.strip())
        except subprocess.TimeoutExpired:
            self._error(504, "FLUX took too long to finish drawing.")
        except (OSError, ValueError) as error:
            self.log_error("FLUX failed: %s", error)
            self._error(503, "FLUX could not generate an image. Check the local server terminal.")
        else:
            self._reply(200, "image/png", image)
        finally:
            self.generation_lock.release()


def missing_weights(model):
    required = ["mflux_model.json", "tokenizer/tokenizer.json", "tokenizer/tokenizer_config.json"]
    for part in ("transformer", "text_encoder", "vae"):
        index = f"{part}/model.safetensors.index.json"
        try:
            shards = set(json.loads((model / index).read_text())["weight_map"].values())
            if not shards or any(not isinstance(name, str) or Path(name).name != name for name in shards):
                raise ValueError("Invalid weight index")
        except (OSError, ValueError, KeyError, AttributeError, TypeError):
            required.append(index)
        else:
            required.extend(f"{part}/{name}" for name in sorted(shards))
    return [name for name in required if not (model / name).is_file() or (model / name).stat().st_size == 0]


class DrawingCancelled(ValueError):
    pass


def stop_process(process):
    if process.poll() is not None:
        return
    process.terminate()
    try:
        process.wait(timeout=3)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait()


def generate_image(generator, model, prompt, cancel_file=None):
    if missing_weights(model):
        raise ValueError("The model download is incomplete.")
    with tempfile.TemporaryDirectory(prefix="techno-flux-") as temp:
        output = Path(temp) / "drawing.png"
        if cancel_file is not None and cancel_file.exists():
            raise DrawingCancelled("FLUX drawing cancelled.")
        print(f"Using saved model: {model}", flush=True)
        print("Loading weights and encoding prompt · 512 × 512 · 4 steps · low-memory mode", flush=True)
        command = [
            str(generator),
            "--model", str(model), "--base-model", "flux2-klein-4b",
            "--steps", "4", "--guidance", "1.0",
            "--width", "512", "--height", "512", "--low-ram",
            "--seed", str(secrets.randbelow(2**31)),
            "--output", str(output),
            f"--prompt={prompt}",
        ]
        deadline = time.monotonic() + 240
        with subprocess.Popen(
            command, stdin=subprocess.DEVNULL,
            env={**os.environ, "HF_HUB_OFFLINE": "1", "TRANSFORMERS_OFFLINE": "1", "PYTHONUNBUFFERED": "1"},
        ) as process:
            while True:
                if cancel_file is not None and cancel_file.exists():
                    stop_process(process)
                    raise DrawingCancelled("FLUX drawing cancelled.")
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    stop_process(process)
                    raise subprocess.TimeoutExpired("MFLUX", 240)
                try:
                    exit_code = process.wait(timeout=min(0.35, remaining))
                    break
                except subprocess.TimeoutExpired:
                    pass
        if cancel_file is not None and cancel_file.exists():
            raise DrawingCancelled("FLUX drawing cancelled.")
        if exit_code != 0:
            raise ValueError(f"MFLUX exited with status {exit_code}. See the FLUX console for the underlying error.")
        if not output.is_file():
            raise ValueError("MFLUX finished without saving an image. See the FLUX console.")
        image = output.read_bytes()
        if not image.startswith(PNG_SIGNATURE):
            raise ValueError("MFLUX did not return a PNG.")
        print("Image saved · handing the PNG to Studio", flush=True)
        return image


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--generator", type=Path)
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--cancel-file", type=Path)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check-model", action="store_true")
    mode.add_argument("--draw", type=Path, metavar="OUTPUT")
    args = parser.parse_args()
    missing = missing_weights(args.model)
    if missing:
        parser.error("Missing model files: " + ", ".join(missing))
    if args.check_model:
        return
    if args.generator is None or not args.generator.is_file():
        parser.error("The generator is missing. Run bash start-flux.sh --setup.")
    if args.draw:
        prompt = sys.stdin.read(2000).strip()
        if not 0 < len(prompt) <= 750:
            parser.error("A valid drawing prompt is required.")
        try:
            args.draw.write_bytes(generate_image(args.generator, args.model, prompt, args.cancel_file))
        except DrawingCancelled as error:
            parser.exit(130, str(error) + "\n")
        except subprocess.TimeoutExpired:
            parser.exit(1, "FLUX reached the 4-minute limit. See the FLUX console for the last completed stage.\n")
        except (OSError, ValueError) as error:
            parser.exit(1, str(error) + "\n")
        return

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
