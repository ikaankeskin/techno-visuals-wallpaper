"""Exercise the offline generation subprocess and cancellation with a tiny fixture."""
from pathlib import Path
import sys
import tempfile
import threading
import time
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from flux_server import DrawingCancelled, PNG_SIGNATURE, generate_image


class FluxDrawTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.model = self.root / "8bit"
        for name in ("mflux_model.json", "tokenizer/tokenizer.json", "tokenizer/tokenizer_config.json"):
            path = self.model / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("{}")
        for component in ("transformer", "text_encoder", "vae"):
            path = self.model / component
            path.mkdir()
            (path / "model.safetensors.index.json").write_text('{"weight_map":{"key":"example.safetensors"}}')
            (path / "example.safetensors").write_bytes(b"fixture")
        self.generator = self.root / "generator"

    def write_generator(self, script):
        self.generator.write_text(f"#!{sys.executable}\n" + script)
        self.generator.chmod(0o700)

    def test_offline_draw_uses_low_memory_and_returns_the_png(self):
        self.write_generator("""import os, pathlib, sys
assert os.environ['HF_HUB_OFFLINE'] == '1'
assert '--low-ram' in sys.argv
assert sys.argv[sys.argv.index('--width') + 1] == '512'
pathlib.Path(sys.argv[sys.argv.index('--output') + 1]).write_bytes(bytes.fromhex('89504e470d0a1a0a'))
""")
        self.assertEqual(generate_image(self.generator, self.model, "Metal sculpture"), PNG_SIGNATURE)

    def test_cancellation_terminates_the_running_generator(self):
        signal_file = self.root / "started"
        cancel = self.root / "cancel"
        self.write_generator(f"""import pathlib, time
pathlib.Path({str(signal_file)!r}).touch()
time.sleep(30)
""")

        def cancel_after_start():
            deadline = time.monotonic() + 3
            while not signal_file.exists() and time.monotonic() < deadline:
                time.sleep(0.02)
            cancel.touch()

        thread = threading.Thread(target=cancel_after_start)
        thread.start()
        started = time.monotonic()
        try:
            with self.assertRaisesRegex(DrawingCancelled, "cancelled"):
                generate_image(self.generator, self.model, "Metal sculpture", cancel)
        finally:
            thread.join()
        self.assertTrue(signal_file.exists())
        self.assertLess(time.monotonic() - started, 5)


if __name__ == "__main__":
    unittest.main()
