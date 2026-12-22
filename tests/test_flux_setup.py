"""Regression checks for persisting, adopting, and verifying download fragments."""
import hashlib
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import flux_setup


class FluxSetupTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name) / "model"
        self.seed = Path(temp.name) / "older-model"
        self.name = "transformer/0.safetensors"
        self.weights = b"model weights"
        self.digest = hashlib.sha256(self.weights).hexdigest()

    def fetch(self):
        flux_setup.fetch_shard(self.root, self.seed, self.name, len(self.weights), self.digest)

    def test_existing_xet_prefix_resumes_without_replacing_the_original(self):
        fragment = self.seed / ".cache/huggingface/download/8bit/transformer" / f"fragment.{self.digest}.trial.incomplete"
        fragment.parent.mkdir(parents=True)
        fragment.write_bytes(self.weights[:5])

        def finish(name, target, resume):
            self.assertTrue(resume)
            self.assertEqual(target.read_bytes(), self.weights[:5])
            with target.open("ab") as stream:
                stream.write(self.weights[5:])
            return subprocess.CompletedProcess([], 0, stderr="")

        with patch.object(flux_setup, "download", side_effect=finish) as download:
            self.fetch()
            self.fetch()
            download.assert_called_once()

        self.assertEqual(fragment.read_bytes(), self.weights[:5])
        self.assertEqual((self.root / "8bit" / self.name).read_bytes(), self.weights)

    def test_checksum_failure_restarts_only_the_invalid_shard(self):
        partial = flux_setup.partial_path(self.root, self.name)
        partial.parent.mkdir(parents=True)
        partial.write_bytes(b"?" * len(self.weights))

        def finish(name, target, resume):
            self.assertFalse(target.exists())
            target.write_bytes(self.weights)
            return subprocess.CompletedProcess([], 0, stderr="")

        with patch.object(flux_setup, "download", side_effect=finish) as download:
            self.fetch()
            download.assert_called_once()
        self.assertFalse(partial.exists())

    def test_interrupted_download_remains_available_to_the_next_attempt(self):
        def pause(name, target, resume):
            if not target.exists():
                target.write_bytes(self.weights[:5])
            return subprocess.CompletedProcess([], 28, stderr="connection timed out")

        with patch.object(flux_setup, "download", side_effect=pause), patch.object(flux_setup, "sleep"):
            with self.assertRaisesRegex(OSError, "Download paused"):
                self.fetch()

        partial = flux_setup.partial_path(self.root, self.name)
        self.assertEqual(partial.read_bytes(), self.weights[:5])
        self.assertFalse((self.root / "8bit" / self.name).exists())


if __name__ == "__main__":
    unittest.main()
