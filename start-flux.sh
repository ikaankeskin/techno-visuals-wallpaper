#!/usr/bin/env bash
set -euo pipefail

project_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
model_root="${TECHNO_MODEL_DIR:-$HOME/Models/FLUX.2-klein-4B-MLX}"
runtime="${TECHNO_FLUX_RUNTIME:-$HOME/.local/share/techno-visuals/flux}"
if [[ "$model_root" == '~/'* ]]; then model_root="$HOME/${model_root:2}"; fi
if [[ "$runtime" == '~/'* ]]; then runtime="$HOME/${runtime:2}"; fi
repo="moonbox-ai/FLUX.2-klein-4B-MLX"
generator="$runtime/bin/mflux-generate-flux2"
model="$model_root/8bit"
setup="${1:-}"

model_ready() {
  "$runtime/bin/python" "$project_dir/flux_server.py" --model "$model" --check-model
}

case "$setup" in
  --setup|--setup-only)
    if [[ ! -x "$generator" || ! -x "$runtime/bin/hf" ]]; then
      uv="$(command -v uv || true)"
      for candidate in "$HOME/.local/bin/uv" /opt/homebrew/bin/uv; do
        if [[ -z "$uv" && -x "$candidate" ]]; then uv="$candidate"; fi
      done
      if [[ -z "$uv" ]]; then
        echo "Install uv from https://docs.astral.sh/uv/getting-started/installation/ and try setup again." >&2
        exit 1
      fi
      "$uv" venv --python 3.12 "$runtime"
      "$uv" pip install --python "$runtime/bin/python" 'mflux==0.24.0' huggingface-hub
    fi
    if ! model_ready; then
      mkdir -p "$model_root"
      "$runtime/bin/hf" download "$repo" --include '8bit/*' --local-dir "$model_root"
      model_ready
    fi
    if [[ "$setup" == "--setup-only" ]]; then exit 0; fi
    ;;
  "") ;;
  *) echo "Usage: bash start-flux.sh [--setup | --setup-only]" >&2; exit 2 ;;
esac

if [[ ! -x "$generator" ]] || ! model_ready; then
  echo "Run bash start-flux.sh --setup to install FLUX and finish the one-time model download." >&2
  exit 1
fi

exec "$runtime/bin/python" "$project_dir/flux_server.py" --generator "$generator" --model "$model"
