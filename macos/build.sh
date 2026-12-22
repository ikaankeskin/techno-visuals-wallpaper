#!/usr/bin/env bash
set -euo pipefail

source_dir="$(cd "$(dirname "$0")" && pwd)"
project="$(dirname "$source_dir")"
destination="${1:-$project/build-macos}"
mkdir -p "$destination"
destination="$(cd "$destination" && pwd)"
intermediate="$(mktemp -d)"
trap 'rm -rf "$intermediate"' EXIT
sdk="$(xcrun --sdk macosx --show-sdk-path)"
swift="$(xcrun --find swiftc)"
arch="$(uname -m)"
target="$arch-apple-macos13.0"

app="$destination/Techno Visuals.app"
saver="$destination/Techno Visuals.saver"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources/Studio" "$saver/Contents/MacOS" "$saver/Contents/Resources/Studio/js"

cp "$project/index.html" "$project/wallpaper.html" "$app/Contents/Resources/Studio/"
cp "$project/flux_server.py" "$project/flux_setup.py" "$project/start-flux.sh" "$app/Contents/Resources/Studio/"
if [[ -n "${TECHNO_PACKAGE_MODEL_DIR:-}" ]]; then
  printf '%s\n' "$TECHNO_PACKAGE_MODEL_DIR" > "$app/Contents/Resources/Studio/flux-model-dir.txt"
fi
cp -R "$project/js" "$project/css" "$app/Contents/Resources/Studio/"
cp "$project/js/view3d.js" "$saver/Contents/Resources/Studio/js/"
cp "$source_dir/App-Info.plist" "$app/Contents/Info.plist"
cp "$source_dir/Saver-Info.plist" "$saver/Contents/Info.plist"

flags=(-sdk "$sdk" -target "$target" -module-cache-path "$intermediate/modules" -O)
"$swift" "${flags[@]}" -parse-as-library -module-name TechnoVisualsApp \
  "$source_dir/Scene.swift" "$source_dir/Microphone.swift" "$source_dir/WallpaperSettings.swift" "$source_dir/WallpaperScene.swift" "$source_dir/LocalFlux.swift" "$source_dir/RecordingExport.swift" "$source_dir/Wallpaper.swift" \
  -o "$app/Contents/MacOS/TechnoVisuals"

"$swift" "${flags[@]}" -parse-as-library -whole-module-optimization -emit-object \
  -module-name TechnoVisualsSaver "$source_dir/Scene.swift" "$source_dir/ScreenSaver.swift" \
  -o "$intermediate/saver.o"
xcrun clang -bundle -target "$target" -isysroot "$sdk" \
  -F "$sdk/System/Library/Frameworks" \
  -framework ScreenSaver -framework AppKit -framework JavaScriptCore -framework QuartzCore \
  -L "$(dirname "$swift")/../lib/swift/macosx" -L "$sdk/usr/lib/swift" \
  -Wl,-rpath,/usr/lib/swift "$intermediate/saver.o" -o "$saver/Contents/MacOS/TechnoVisualsSaver"

for bundle in "$app" "$saver"; do
  /usr/bin/codesign --force --sign - "$bundle"
  /usr/bin/codesign --verify --strict "$bundle"
done
printf 'Built %s and %s\n' "$app" "$saver"
