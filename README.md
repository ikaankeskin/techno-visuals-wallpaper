# Techno frequency visualizer

Open `index.html` in a browser, drop in a techno track, and press play. The canvas is drawn from the track’s live spectrum. Nothing is uploaded.

## Apple Silicon desktop and screen saver

Run `bash macos/build.sh` with Xcode installed to build the local desktop app and screen saver. The output goes to `build-macos`.

Open **Techno Visuals.app** for an ambient animated desktop. The waveform menu-bar item has **Pause Wallpaper**, **Wallpaper Settings**, and **Open Studio**. Choose **Use Microphone** from the waveform menu to listen directly from the wallpaper, even with Studio closed. **Mic input** shows the measured input level. To drive the desktop from a local track, stop the desktop microphone, open Studio, and play the track. The desktop uses the ambient animation when no source is active. The native microphone pauses when the wallpaper is paused or the display sleeps, and stops when the app quits.

Keep **Techno Visuals.app** in Applications and enable **Start at Login** from its waveform menu. Use **Use Microphone** once and grant access if macOS asks. The app remembers that choice and resumes the microphone on launch or wake while permission is granted. Choose **Stop Microphone** to switch it off across launches.

In **Open Studio**, set up the view and choose **Apply to Wallpaper**. The wallpaper uses the same Flat, Bands, or 3D renderer at the display’s Retina scale and saves your current colours, sensitivity, camera, morph and visible drawing across app restarts. **Wallpaper live and saved** confirms that the desktop has rendered its first frame. If the renderer fails to start, the wallpaper keeps a still of the scene you applied. The waveform menu also offers **Wallpaper Settings** for direct changes to the saved desktop scene. The wallpaper’s microphone and transition detection work with Studio closed.

Install **Techno Visuals.saver** for your user account. On macOS Tahoe, select it in **System Settings → Wallpaper → Screen Saver → Custom → Other**. It animates independently of the app and cycles through the same six wireframes without audio input.

## Controls

The Studio gallery adds three **Immersive** scenes. **Vault Run** moves through an angular corridor, **Black Aperture** sends kick waves through a glowing iris, and **Aurora Canopy** hangs rippling curtains of light across the viewport. Choose **3D** for depth and camera motion or stay in Flat. Choose **Hide interface** or press **H** for a clean view.

The gallery also previews six other scenes. **Pressure Tunnel**, **Copper Current**, and **Ion Field** use a twisting corridor, wave ribbons, and a particle spiral. **Phase Rotor** spins metal-like vanes, **Seismic Grid** sends waves through a wireframe landscape, and **Prism Relay** drives three linked arms of expanding triangles. All six reuse the original wireframes and kick shocks. Bass opens the geometry, loud bass adds extra expansion, and treble transients throw sparks. Each scene works in Flat and 3D and can be saved with **Apply to Wallpaper**. **Bands** shows the frequency-band view.

- Drop an audio file anywhere on the page, or use **Choose a track**.
- **Play** / **Pause**, or the space bar.
- Drag the timeline, or type a time such as `1:30` or `90.5` and press Enter, to jump to that moment.
- Left and right arrow keys move by one second while the timeline is focused. Hold Shift for ten seconds.
- **Open** loads a different file after one is already playing.
- **Microphone** listens to the room instead of the file. The button changes to **Stop mic**, and a meter under it says “Hearing you” when sound arrives. It is not played through the speakers, so silence from the speakers does not mean the mic is off. Press **Play** to go back to the track. Opening the page from disk can block it; serve the folder with `python3 -m http.server` and use the localhost address if the browser refuses.
- **Learn room noise** appears below the microphone meter. Pause the music, then press it and let the room sound run for three seconds. The 16 bars show the learned noise levels from bass to treble. Hover for frequency ranges. Filtering applies to the microphone-driven visuals and beat detection. The microphone meter and recorded audio still use the original input. **Relearn** takes another sample, **Cancel** keeps the previous profile, and **Clear** removes it. Stopping the mic clears the profile.
- Type a prompt, such as `gold rings, violet rain, a slow flower`, and press **Apply**. In Chrome, the built-in on-device model turns that sentence into a template: hues, the three shapes, trails, and motion. The first use can download the model; after that it stays on this machine and nothing is sent away. The page has to be opened from localhost or https, not from a file on disk. Other browsers, and Chrome when the model cannot answer, read the words they recognise: colours, and shapes such as flower, ring, spiro, pendulum, rain, and sunflower. A prompt turns **Transitions** off so the colours you asked for stay. A template name, such as Warehouse, still applies that template directly.
- Template buttons set a whole look: Warehouse, Acid, Hypnotic, Industrial, Neon, and Minimal.
- **Transitions** listens for sustained changes in bass and upper frequencies during file playback and microphone input. **Colour + shapes** changes the palette and forms in Flat and 3D, and changes the palette and layout in Bands. A bass return is magenta, a bass cut is amber, a brighter top end is green, a filtered top end is violet, and a breakdown is blue. **Colour only** keeps your forms, **RGB** cycles red, green and blue, and **Off** keeps the selected style. The status line shows the last detected change and its running count. Loud frequencies keep their full decibel range in detection, and the display compresses the upper range so it can still move on loud tracks. Consecutive changes of the same kind alternate the colour accent and, in **Colour + shapes**, the forms. Turning a shape knob switches to **Colour only** so the shape you select stays in place.
- **Sensitivity** has a slider for Low, Mid, and High, from 0.32× to 7.2×. 1.0× is the analysed level. These controls adjust the picture independently of kick, click, tempo, and phrase detection. Slide a channel up when that part of the track is quiet and you want it to drive the picture harder. Slide it down to hold a loud channel back. Low covers sub, kick, and bass. Mid covers 250 Hz–2.5 kHz. High covers the beater click, presence, and everything up to the top of the recording.
- **Bands** replaces the flat picture with 16 shapes, one for each slice of the hearing range from 20 Hz to 20 kHz. Low notes sit toward the middle and higher notes sit further out. A clap lights the stars around 2–5 kHz. A whistle draws the thin waves around 1–2 kHz. **3D** leaves this mode and returns to the 3D view.
- **3D** draws a hollow frame in the centre. Choose an ellipsoid, bevelled block, torus, flower, star, or 20-sided die. The nearest edges are brighter, and the back edges remain visible through the open centre. Thin ribbons, curves, and points respond to mids and highs around it. **Morph**, in Shapes, gently blends from one frame to the next every beat, or every 2, 4, 8, or 16 beats. Off keeps the Low shape. Each shape sits outside the one inside it, with a gap, and moves outward when that inner shape grows. Drag to orbit the camera. **Zoom**, from 0.45× to 3.2×, moves it closer or further: use the slider, the mouse wheel, or a trackpad scroll or pinch. 1.0× is the normal distance. **Orbit** turns it once every 16 beats at the detected tempo (128 until a kick pattern locks it). **3D** again returns to the flat picture. Meters and the spectrogram stay on the screen.
- **Draw** creates a transparent geometric form in the current template colours. Try **torus**, **crystal**, **tunnel**, **sphere**, or **rosette**. It works offline in Flat, Bands, and 3D. **Draw size** defaults to 55% and the form expands slightly on kicks and bass. Use **FLUX Draw** for prompt-generated artwork on an Apple Silicon Mac.
- **Shapes** opens knobs for the picture. Turn Low through ellipse, block, ring, flower, star, and die. Turn Mid through ribbon, polygon, orbit, spiro, and pendulum. Turn High through ticks, rain, shards, and sunflower. **Morph** is the 3D centre: Off, or a change every 1, 2, 4, 8, or 16 beats. Drag a knob up or down, or focus it and use the arrow keys. A style template moves the shape knobs to match.
- **Record** saves the picture and the sound that is driving it, the microphone or the track, as one file on this machine. The picture is capped at 250 KB per second and the voice at 8 KB per second, about 15 MB per minute. A dark picture usually lands under that cap. Press **Stop and save** to choose a location in the Mac app. Studio opens the save dialog in Downloads and shows the saved file path afterward. In a browser, **Stop and save** downloads the recording. Nothing is uploaded.
- **Hide** on a window closes that window and leaves its toggle, named Welcome, Transport, Timeline, or Studio. **Hide interface** clears every window, the meters, and the spectrogram. Press **H** to bring the interface back. Escape does the same while it is hidden.

MP3, WAV, FLAC, OGG, and M4A work in current Chrome, Firefox, and Safari.

## Snapchat prototype

[Techno Visuals Filter](https://github.com/ikaankeskin/techno-visuals-filter) adapts the Studio audio detector into a face-tracked Snapchat halo.

## FLUX Draw on Mac

In the macOS app, open **Studio → Resume FLUX setup**. Studio displays the amount saved while setup runs. If the download is interrupted, the next attempt picks up from the saved bytes. Once Studio reports FLUX is ready, **FLUX Draw** works offline directly in the app.

Setup installs MFLUX 0.24.0 only if its runtime is missing. It saves the 8-bit FLUX.2 Klein 4B checkpoint (8.6 GB) in a fixed model directory and verifies the SHA-256 of downloaded weight shards. The default location is `~/Models/FLUX.2-klein-4B-MLX/8bit`. A Mac build can point at an existing folder using `TECHNO_PACKAGE_MODEL_DIR` during packaging.

For the browser Studio, run `bash start-flux.sh --setup` and open [127.0.0.1:8766](http://127.0.0.1:8766/). Use `bash start-flux.sh` on later sessions, or `bash start-flux.sh --status` to check setup. Both versions share the same model lookup. Use `TECHNO_MODEL_DIR` for a different model folder containing an `8bit` subdirectory.

FLUX Draw makes a 512 × 512 image in four steps using MFLUX’s low-memory mode. The **FLUX console** under Draw shows the selected model folder, generation progress, memory reported by MFLUX, and errors. Use **Cancel FLUX** to stop a drawing and release its generator. The macOS app keeps the latest generation log at `~/Library/Logs/Techno Visuals/FLUX.log`.

**Image geometry** is on by default for a new FLUX drawing. It traces the image silhouette and its larger openings. Kicks send waves outward from the outline, midrange animates the openings, and treble adds small accents around the edge. Toggle **Image geometry** to return to the selected preset. **Apply to Wallpaper** saves the drawing and its geometry setting together.

Studio displays the generated PNG as a cutout, keeps its metallic highlights, and blends in the template colours. If the silhouette is difficult to isolate, Studio shows the image with softened edges. Generation takes place on the Mac.

## What the picture uses

The corner meters stay on five broad bands. The drawing is driven by narrower bands, each with its own attack and release, so a hit and a held note do not look the same.

| Layer | Bands | What you see |
| --- | --- | --- |
| Crown | The whole spectrum, from about 30 Hz to the top of the recording | A ring of rays around the figure. Each ray is scaled by the sensitivity of the channel it sits in. |
| Low | Sub 16–45 Hz, kick body 40–100 Hz, bass 100–250 Hz | A slow heavy form, plus a filled flower drawn with Johan Gielis’s superformula and a second, smaller copy turning against it. A kick opens three coloured shockwaves. The kick’s beater (2–5 kHz) flashes a small cross. |
| Mid | Low-mid 250–800 Hz, high-mid 800–2500 Hz | A harmonograph (two pendulums), a spirograph, and a rotating ribbon, polygon, or orbit. The two pendulum frequencies follow the two mid bands. |
| High | Presence 5–8 kHz, air 8 kHz up to the top of the recording (about 22 kHz) | Fine ticks, rain, or shards, plus a sunflower spiral from Helmut Vogel’s phyllotaxis model. The golden angle shifts with the air band. |

A shape is drawn only while the band that belongs to it is actually sounding, and it fades out with that band. Silence leaves the centre empty.

When a band is full, or the sensitivity slider pushes it past full, the extra energy does not just clamp. It closes a new circle around that layer. Push it further and the circle completes, then a rose curve takes an extra turn and the spirograph and harmonograph run extra revolutions. A bright cap on a corner meter means that band is spilling.

The strip along the bottom is a scrolling spectrogram, lows at the bottom. Playback and analysis share one audio graph, so the drawing stays locked to what you hear. The microphone uses that same analysis and is not played back through the speakers.
