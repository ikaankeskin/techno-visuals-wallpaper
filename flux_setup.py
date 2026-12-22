"""Download the pinned MLX checkpoint with persistent HTTP resume files."""
import argparse
from concurrent.futures import ThreadPoolExecutor, wait
import fcntl
import hashlib
from pathlib import Path
import shutil
import subprocess
import sys
from time import sleep

REVISION = "83943205de920b788fdf30ad90450aed4f92cec4"
SOURCE = f"https://huggingface.co/moonbox-dev/FLUX.2-klein-4B-MLX/resolve/{REVISION}/8bit"
# Sizes and LFS SHA-256 digests from the pinned Hugging Face revision.
SHARDS = {
    "text_encoder/0.safetensors": (2145931311, "ee6e995dd726f953b53e9ef695797f89c7f1b495dad1b2d5b640479f3a926707"),
    "text_encoder/1.safetensors": (2128222146, "e69e29075860986a74254caee3a1dc93c71082edc03ef898da11427096ce1578"),
    "transformer/0.safetensors": (2142058104, "ee5ebfea47e93a041fc3e3be0e8344981c252a5c4010a0fd80526249e1c7e243"),
    "transformer/1.safetensors": (1975761704, "2261b995e72006e349a02f7563baa6a31b8dd29187c6e1060b7b0c4ca087cb48"),
    "vae/0.safetensors": (166156496, "f420463341ac563c766294790668d7c787020827a22b81929ceb650300b7eebe"),
}

SMALL_FILES = (
    "mflux_model.json", "tokenizer/tokenizer.json", "tokenizer/tokenizer_config.json",
    "tokenizer/chat_template.jinja", "transformer/model.safetensors.index.json",
    "text_encoder/model.safetensors.index.json", "vae/model.safetensors.index.json",
)


def file_size(path):
    try:
        return path.stat().st_size
    except FileNotFoundError:
        return 0


def partial_path(root, name):
    return root / ".techno-downloads" / (name + ".part")


def old_partial(seed_root, name, expected, digest):
    directory = seed_root / ".cache/huggingface/download/8bit" / Path(name).parent
    candidates = [file for file in directory.glob(f"*.{digest}.*.incomplete")
                  if 0 < file_size(file) <= expected]
    return max(candidates, key=file_size, default=None)


def progress(root, seed_root):
    total = sum(size for size, _ in SHARDS.values())
    downloaded = 0
    for name, (size, digest) in SHARDS.items():
        finished = file_size(root / "8bit" / name)
        partial = file_size(partial_path(root, name))
        if not finished and not partial:
            old = old_partial(seed_root, name, size, digest)
            partial = file_size(old) if old else 0
        downloaded += min(size, max(finished, partial))
    return f"FLUX weights · {downloaded / 1e9:.2f} of {total / 1e9:.2f} GB saved"


def download(name, target, resume=False):
    args = ["/usr/bin/curl", "--fail", "--silent", "--show-error", "--location",
            "--connect-timeout", "20", "--speed-limit", "1024", "--speed-time", "45",
            "--max-time", "240", "--output", str(target)]
    if resume:
        args.extend(("--continue-at", "-"))
    return subprocess.run(args + [f"{SOURCE}/{name}?download=true"],
                          stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)


def copy_seed(source, target, limit):
    # Read only up to the captured size in case a previous installer is still writing.
    with source.open("rb") as original, target.open("wb") as output:
        remaining = limit
        while remaining:
            block = original.read(min(8 * 1024 * 1024, remaining))
            if not block:
                break
            output.write(block)
            remaining -= len(block)


def fetch_small(root, seed, name):
    target = root / "8bit" / name
    if file_size(target):
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    temp = partial_path(root, name)
    temp.parent.mkdir(parents=True, exist_ok=True)
    original = seed / "8bit" / name
    if file_size(original):
        shutil.copyfile(original, temp)
    else:
        result = download(name, temp)
        if result.returncode:
            raise OSError(f"Could not download {name}. {result.stderr.strip()}")
    temp.replace(target)


def sha256(file):
    digest = hashlib.sha256()
    with file.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def fetch_shard(root, seed, name, size, digest):
    target = root / "8bit" / name
    if file_size(target) == size:
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = partial_path(root, name)
    partial.parent.mkdir(parents=True, exist_ok=True)
    if not partial.exists():
        complete = seed / "8bit" / name
        original = complete if file_size(complete) == size else old_partial(seed, name, size, digest)
        if original:
            copy_seed(original, partial, file_size(original))
    if file_size(partial) > size:
        partial.unlink()

    failures = 0
    integrity_retries = 0
    while True:
        offset = file_size(partial)
        if offset == size:
            if sha256(partial) == digest:
                partial.replace(target)
                return
            # Old Xet fragments can be sparse. Restart an invalid shard once.
            partial.unlink()
            integrity_retries += 1
            if integrity_retries >= 2:
                raise OSError(f"Checksum mismatch for {name}.")
            continue

        result = download(name, partial, resume=True)
        current = file_size(partial)
        if current > size:
            partial.unlink()
            raise OSError(f"The server returned the wrong size for {name}.")
        if current > offset:
            failures = 0
            continue

        failures += 1
        if failures >= 3:
            detail = result.stderr.strip() or "The server stopped sending data."
            raise OSError(f"Download paused for {name}. {detail}")
        sleep(failures * 2)


def install(root, seed):
    root.mkdir(parents=True, exist_ok=True)
    with (root / ".techno-flux-setup.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise OSError("FLUX setup is already running for this model folder.") from None
        print(progress(root, seed), flush=True)
        for file in SMALL_FILES:
            fetch_small(root, seed, file)
        with ThreadPoolExecutor(max_workers=4) as pool:
            pending = {pool.submit(fetch_shard, root, seed, name, *expected)
                       for name, expected in SHARDS.items()}
            while pending:
                finished, pending = wait(pending, timeout=2)
                print(progress(root, seed), flush=True)
                for job in finished:
                    job.result()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("seed", type=Path)
    parser.add_argument("--progress", action="store_true")
    args = parser.parse_args()
    if args.progress:
        print(progress(args.root, args.seed))
        try:
            with (args.root / ".techno-flux-setup.lock").open("r") as lock:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except FileNotFoundError:
            pass
        except BlockingIOError:
            sys.exit(3)
    else:
        try:
            install(args.root, args.seed)
        except OSError as error:
            sys.exit(str(error))
