#!/usr/bin/env bash
set -euo pipefail

project_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
default_model_root="$HOME/Models/FLUX.2-klein-4B-MLX"
runtime="${TECHNO_FLUX_RUNTIME:-$HOME/.local/share/techno-visuals/flux}"
if [[ "$runtime" == '~/'* ]]; then runtime="$HOME/${runtime:2}"; fi
python="$runtime/bin/python"
generator="$runtime/bin/mflux-generate-flux2"

model_root() {
  if [[ -n "${TECHNO_MODEL_DIR:-}" ]]; then
    case "$TECHNO_MODEL_DIR" in
      '~/'*) printf '%s\n' "$HOME/${TECHNO_MODEL_DIR:2}" ;;
      *) printf '%s\n' "$TECHNO_MODEL_DIR" ;;
    esac
    return
  fi
  if [[ -f "$project_dir/flux-model-dir.txt" ]]; then
    local bundled
    IFS= read -r bundled < "$project_dir/flux-model-dir.txt" || true
    if [[ "$bundled" == "$HOME/"* && -d "$bundled" ]] &&
      ! model_ready "$default_model_root"; then
      printf '%s\n' "$bundled"
      return
    fi
  fi
  printf '%s\n' "$default_model_root"
}

has_runtime() {
  [[ -x "$python" && -x "$generator" ]]
}

model_ready() {
  has_runtime && "$python" -B "$project_dir/flux_server.py" --model "$1/8bit" --check-model >/dev/null 2>&1
}

install_runtime() {
  if has_runtime; then return; fi
  echo "Installing the FLUX runtime…"
  local uv candidate
  uv="$(command -v uv || true)"
  for candidate in "$HOME/.local/bin/uv" /opt/homebrew/bin/uv; do
    if [[ -z "$uv" && -x "$candidate" ]]; then uv="$candidate"; fi
  done
  if [[ -z "$uv" ]]; then
    echo "The FLUX runtime needs uv. Install it from https://docs.astral.sh/uv/getting-started/installation/ and try setup again." >&2
    exit 1
  fi
  "$uv" venv --python 3.12 "$runtime"
  "$uv" pip install --python "$python" 'mflux==0.24.0'
}

root="$(model_root)"
case "${1:-}" in
  --status)
    if model_ready "$root"; then
      echo "FLUX is ready. Drawing uses the saved model on this Mac."
      exit 0
    fi
    if has_runtime; then
      "$python" -B "$project_dir/flux_setup.py" "$root" "$default_model_root" --progress || exit "$?"
      if [[ -f "$root/.techno-flux-setup.lock" && -f "$project_dir/flux-model-dir.txt" &&
        "$root" == "$(cat "$project_dir/flux-model-dir.txt")" ]]; then
        exit 4
      fi
    else
      echo "Install the FLUX runtime and save the model once."
    fi
    exit 1
    ;;
  --setup|--setup-only)
    install_runtime
    if ! model_ready "$root"; then
      "$python" -B "$project_dir/flux_setup.py" "$root" "$default_model_root"
      "$python" -B "$project_dir/flux_server.py" --model "$root/8bit" --check-model
    fi
    if [[ "$1" == "--setup-only" ]]; then exit 0; fi
    ;;
  --draw)
    if [[ $# -lt 2 || $# -gt 3 ]] || ! model_ready "$root"; then
      echo "Finish FLUX setup before drawing." >&2
      exit 1
    fi
    arguments=(--generator "$generator" --model "$root/8bit" --draw "$2")
    if [[ $# == 3 ]]; then arguments+=(--cancel-file "$3"); fi
    exec "$python" -B "$project_dir/flux_server.py" "${arguments[@]}"
    ;;
  "") ;;
  *) echo "Usage: bash start-flux.sh [--setup | --setup-only | --status]" >&2; exit 2 ;;
esac

if ! model_ready "$root"; then
  echo "Run bash start-flux.sh --setup to install FLUX and finish the one-time model download." >&2
  exit 1
fi

exec "$python" -B "$project_dir/flux_server.py" --generator "$generator" --model "$root/8bit"
