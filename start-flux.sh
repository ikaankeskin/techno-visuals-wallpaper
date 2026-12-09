#!/usr/bin/env bash
set -euo pipefail

project_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
model_root="${TECHNO_MODEL_DIR:-$HOME/Models/FLUX.2-klein-4B-MLX}"
runtime="${TECHNO_FLUX_RUNTIME:-$HOME/.local/share/techno-visuals/flux}"
model_root="$(/usr/bin/python3 -c 'import os,sys; print(os.path.abspath(os.path.expanduser(sys.argv[1])))' "$model_root")"
runtime="$(/usr/bin/python3 -c 'import os,sys; print(os.path.abspath(os.path.expanduser(sys.argv[1])))' "$runtime")"
repo="moonbox-ai/FLUX.2-klein-4B-MLX"
generator="$runtime/bin/mflux-generate-flux2"
ready="$model_root/.techno-8bit-ready"

if [[ "${1:-}" == "--setup" ]]; then
  uv="$(command -v uv || true)"
  if [[ -z "$uv" && -x "$HOME/.local/bin/uv" ]]; then uv="$HOME/.local/bin/uv"; fi
  if [[ -z "$uv" ]]; then
    echo "Install uv from https://docs.astral.sh/uv/getting-started/installation/ and rerun this command." >&2
    exit 1
  fi
  if [[ ! -x "$generator" || ! -x "$runtime/bin/hf" ]]; then
    "$uv" venv --python 3.12 "$runtime"
    "$uv" pip install --python "$runtime/bin/python" 'mflux==0.24.0' huggingface-hub
  fi
  if [[ ! -f "$ready" || ! -d "$model_root/8bit" ]]; then
    mkdir -p "$model_root"
    "$runtime/bin/hf" download "$repo" --include '8bit/*' --local-dir "$model_root"
    if [[ ! -d "$model_root/8bit" ]]; then
      echo "The download did not create the 8bit directory in $model_root." >&2
      exit 1
    fi
    touch "$ready"
  fi
elif [[ "$#" != 0 ]]; then
  echo "Usage: bash start-flux.sh [--setup]" >&2
  exit 2
fi

if [[ ! -x "$generator" || ! -d "$model_root/8bit" ]]; then
  echo "Run bash start-flux.sh --setup to install FLUX and download the weights once." >&2
  exit 1
fi

exec "$runtime/bin/python" "$project_dir/flux_server.py" --generator "$generator" --model "$model_root/8bit"
