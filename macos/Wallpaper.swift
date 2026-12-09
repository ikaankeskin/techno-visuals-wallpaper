import AppKit
import AVFoundation
import CoreGraphics
import QuartzCore
import WebKit

final class DesktopView: NSView {
    let scene: WireScene
    var signal: SceneSignal?
    var sceneAppearance: DesktopAppearance?
    var beat: SceneBeat?
    var shape = "ring"
    var time = 0.0

    init(frame: NSRect, frames: FrameShapes) {
        scene = WireScene(frames: frames)
        super.init(frame: frame)
    }

    required init?(coder: NSCoder) { nil }
    override var isOpaque: Bool { true }

    override func draw(_ dirtyRect: NSRect) {
        guard let context = NSGraphicsContext.current?.cgContext else { return }
        scene.paint(bounds, in: context, time: time, form: shape, signal: signal, appearance: sceneAppearance, beat: beat)
    }
}

final class WallpaperApp: NSObject, NSApplicationDelegate, WKUIDelegate, NSMenuDelegate, NSMenuItemValidation {
    private lazy var frames = FrameShapes(bundle: .main)
    private let start = CACurrentMediaTime()
    private var status: NSStatusItem!
    private var toggle: NSMenuItem!
    private var micToggle: NSMenuItem!
    private var micStatus: NSMenuItem!
    private let microphone = WallpaperMicrophone()
    private var micRequested = false
    private var micPermissionPending = false
    private var lastMicStatus = 0.0
    private var desktop: [NSWindow] = []
    private var studioWindow: NSWindow?
    private var studio: WKWebView?
    private var timer: Timer?
    private var playing = true
    private var awake = true
    private var signal: SceneSignal?
    private var beat: SceneBeat?
    private var appearance: DesktopAppearance?
    private var savedSettings = UserDefaults.standard.dictionary(forKey: "studioAppearance")
    private let selectedFrameIDs = ["ring", "die", "ellipse", "block", "flower", "star"]
    private var lastPoll = 0.0
    private var polling = false
    private var shape = UserDefaults.standard.string(forKey: "frame") ?? "ring"
    private lazy var settingsModel = WallpaperSettings(bundle: .main)
    private var menuChoices: [NSMenuItem] = []
    private var revision = 0
    private var previousTime: Double?

    func applicationDidFinishLaunching(_ notification: Notification) {
        if !selectedFrameIDs.contains(shape) { shape = "ring" }
        if savedSettings == nil { savedSettings = settingsModel?.initial(frame: shape) }
        if let stored = savedSettings?["appearance"] as? [String: Any] { appearance = DesktopAppearance(stored) }
        status = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        status.button?.image = NSImage(systemSymbolName: "waveform.path", accessibilityDescription: "Techno Visuals")
        if status.button?.image == nil { status.button?.title = "Techno Visuals" }
        let menu = NSMenu()
        toggle = menu.addItem(withTitle: "Pause Wallpaper", action: #selector(toggleWallpaper), keyEquivalent: "")
        micToggle = menu.addItem(withTitle: "Use Microphone", action: #selector(toggleMicrophone), keyEquivalent: "")
        micStatus = menu.addItem(withTitle: "Microphone off", action: nil, keyEquivalent: "")
        micStatus.isEnabled = false
        micStatus.isHidden = true
        menu.addItem(withTitle: "Open Studio", action: #selector(openStudio), keyEquivalent: "")
        menu.addItem(withTitle: "Wallpaper Settings", action: nil, keyEquivalent: "").submenu = makeSettingsMenu()
        menu.addItem(.separator())
        menu.addItem(withTitle: "Quit Techno Visuals", action: #selector(quit), keyEquivalent: "q")
        for item in menu.items where item.action != nil { item.target = self }
        menu.delegate = self
        status.menu = menu

        let app = NotificationCenter.default
        app.addObserver(self, selector: #selector(rebuildDesktop), name: NSApplication.didChangeScreenParametersNotification, object: nil)
        app.addObserver(self, selector: #selector(audioConfigurationChanged), name: .AVAudioEngineConfigurationChange, object: nil)
        let workspace = NSWorkspace.shared.notificationCenter
        workspace.addObserver(self, selector: #selector(sleeping), name: NSWorkspace.screensDidSleepNotification, object: nil)
        workspace.addObserver(self, selector: #selector(waking), name: NSWorkspace.screensDidWakeNotification, object: nil)
        rebuildDesktop()
    }

    private func makeSettingsMenu() -> NSMenu {
        let menu = NSMenu()
        menu.delegate = self
        let catalog = settingsModel?.catalog ?? [:]
        func submenu(_ name: String, key: String, in parent: NSMenu) {
            guard let selections = catalog[key] else { return }
            let child = NSMenu()
            child.delegate = self
            for selection in selections {
                guard let title = selection["name"] as? String, let value = selection["value"] else { continue }
                let item = child.addItem(withTitle: title, action: #selector(editWallpaper(_:)), keyEquivalent: "")
                item.target = self
                item.representedObject = ["key": key, "value": value]
                menuChoices.append(item)
            }
            parent.addItem(withTitle: name, action: nil, keyEquivalent: "").submenu = child
        }
        submenu("Template", key: "preset", in: menu)
        submenu("Low Shape", key: "lowForm", in: menu)
        submenu("Mid Shape", key: "midForm", in: menu)
        submenu("High Shape", key: "highForm", in: menu)
        let sensitivity = NSMenu()
        for key in ["low", "mid", "high"] { submenu(key.capitalized, key: key, in: sensitivity) }
        menu.addItem(withTitle: "Sensitivity", action: nil, keyEquivalent: "").submenu = sensitivity
        submenu("Zoom", key: "zoom", in: menu)
        let orbit = menu.addItem(withTitle: "Orbit", action: #selector(editWallpaper(_:)), keyEquivalent: "")
        orbit.target = self
        orbit.representedObject = ["key": "orbit"]
        menuChoices.append(orbit)
        submenu("Morph", key: "morphEvery", in: menu)
        submenu("Transitions", key: "mode", in: menu)
        return menu
    }

    private func refreshSettingsMenu() {
        guard let saved = savedSettings, let layout = saved["appearance"] as? [String: Any] else { return }
        let style = saved["baseStyle"] as? [String: Any] ?? [:]
        let gains = layout["sensitivity"] as? [String: Any] ?? [:]
        for item in menuChoices {
            guard let choice = item.representedObject as? [String: Any], let key = choice["key"] as? String else { continue }
            if key == "orbit" {
                item.state = layout[key] as? Bool == true ? .on : .off
                continue
            }
            let current: Any?
            switch key {
            case "preset": current = style["id"]
            case "mode": current = saved["mode"]
            case "low", "mid", "high": current = gains[key]
            default: current = layout[key]
            }
            item.state = (current as? NSObject)?.isEqual(choice["value"]) == true ? .on : .off
        }
    }

    @objc private func editWallpaper(_ sender: NSMenuItem) {
        guard let choice = sender.representedObject as? [String: Any], let key = choice["key"] as? String,
              let current = savedSettings, let next = settingsModel?.edit(current, key: key, value: choice["value"] ?? NSNull()),
              let layout = (next["appearance"] as? [String: Any]).flatMap(DesktopAppearance.init) else { return }
        revision += 1
        storeSettings(next)
        appearance = layout
        selectFrame(layout.selectedFrame)
        refreshSettingsMenu()
        pushSettingsToStudio()
        if !desktop.isEmpty { tick() }
    }

    private func pushSettingsToStudio() {
        guard let studio, let savedSettings else { return }
        let command = "window.technoApplyWallpaperSettings?.(" + Self.jsonLiteral(savedSettings) + "," + String(revision) + ")"
        studio.evaluateJavaScript(command, completionHandler: nil)
    }

    private func selectFrame(_ id: String) {
        guard id != shape, selectedFrameIDs.contains(id) else { return }
        shape = id
        UserDefaults.standard.set(id, forKey: "frame")
    }

    private func storeSettings(_ next: [String: Any]) {
        guard !NSDictionary(dictionary: next).isEqual(to: savedSettings ?? [:]) else { return }
        savedSettings = next
        UserDefaults.standard.set(next, forKey: "studioAppearance")
    }

    private static func jsonLiteral(_ value: Any) -> String {
        guard let bytes = try? JSONSerialization.data(withJSONObject: value, options: [.fragmentsAllowed]),
              let text = String(data: bytes, encoding: .utf8) else { return "null" }
        return text
    }

    @objc private func toggleWallpaper() {
        playing.toggle()
        toggle.title = playing ? "Pause Wallpaper" : "Resume Wallpaper"
        rebuildDesktop()
    }

    @objc private func toggleMicrophone() {
        if micRequested {
            micRequested = false
            microphone.stop()
            refreshMicrophoneMenu()
            return
        }
        guard !micPermissionPending else { return }
        switch AVCaptureDevice.authorizationStatus(for: .audio) {
        case .authorized:
            micRequested = true
            updateMicrophone()
        case .notDetermined:
            micPermissionPending = true
            refreshMicrophoneMenu()
            AVCaptureDevice.requestAccess(for: .audio) { [weak self] allowed in
                DispatchQueue.main.async {
                    guard let self else { return }
                    self.micPermissionPending = false
                    self.micRequested = allowed
                    self.updateMicrophone()
                    if !allowed { self.showMicrophonePermission() }
                }
            }
        default:
            showMicrophonePermission()
        }
    }

    private func showMicrophonePermission() {
        showMicrophoneAlert("Microphone access is off",
            detail: "Enable Techno Visuals in System Settings → Privacy & Security → Microphone, then choose Use Microphone again.")
    }

    private func showMicrophoneAlert(_ title: String, detail: String) {
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = detail
        alert.addButton(withTitle: "OK")
        NSApp.activate(ignoringOtherApps: true)
        alert.runModal()
    }

    @objc private func audioConfigurationChanged() {
        DispatchQueue.main.async { [weak self] in
            guard let self, self.micRequested, !self.microphone.isRunning else { return }
            self.updateMicrophone()
        }
    }

    private func updateMicrophone() {
        if micRequested, awake, playing, !desktop.isEmpty {
            if !microphone.isRunning {
                do {
                    try microphone.start()
                } catch {
                    micRequested = false
                    showMicrophoneAlert("Couldn’t start the microphone", detail: error.localizedDescription)
                }
            }
        } else {
            microphone.stop()
        }
        refreshMicrophoneMenu()
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        refreshMicrophoneMenu()
        refreshSettingsMenu()
    }

    func validateMenuItem(_ menuItem: NSMenuItem) -> Bool {
        menuItem !== micToggle || !micPermissionPending
    }

    private func refreshMicrophoneMenu() {
        if micPermissionPending {
            micToggle.title = "Waiting for Microphone Permission"
        } else {
            micToggle.title = micRequested ? "Stop Microphone" : "Use Microphone"
        }
        micToggle.state = micRequested ? .on : .off
        micStatus.isHidden = !micRequested
        if microphone.isRunning {
            let level = microphone.levels().decibels
            micStatus.title = level > -80 ? "Mic input · " + String(format: "%.0f dBFS", level) : "Mic input · waiting for sound"
        } else {
            micStatus.title = "Microphone paused"
        }
    }

    @objc private func sleeping() {
        awake = false
        updateTimer()
    }

    @objc private func waking() {
        awake = true
        updateTimer()
    }

    @objc private func rebuildDesktop() {
        for window in desktop { window.orderOut(nil) }
        desktop.removeAll()
        if playing {
            for screen in NSScreen.screens {
                let window = NSWindow(contentRect: screen.frame, styleMask: [.borderless], backing: .buffered, defer: false)
                window.setFrame(screen.frame, display: true)
                window.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopWindow)) + 1)
                window.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle]
                window.ignoresMouseEvents = true
                window.hidesOnDeactivate = false
                window.isExcludedFromWindowsMenu = true
                window.isReleasedWhenClosed = false
                window.hasShadow = false
                window.contentView = DesktopView(frame: NSRect(origin: .zero, size: screen.frame.size), frames: frames)
                window.orderBack(nil)
                desktop.append(window)
            }
        }
        updateTimer()
    }

    private func updateTimer() {
        updateMicrophone()
        timer?.invalidate()
        timer = nil
        guard awake, playing, !desktop.isEmpty else { return }
        let next = Timer(timeInterval: 1.0 / 30.0, target: self, selector: #selector(tick), userInfo: nil, repeats: true)
        next.tolerance = 0.005
        RunLoop.main.add(next, forMode: .common)
        timer = next
        tick()
    }

    @objc private func tick() {
        let time = CACurrentMediaTime()
        let micInput = microphone.isRunning ? microphone.levels() : nil
        let elapsed = previousTime.map { time - $0 } ?? 0
        previousTime = time
        if let studio, time - lastPoll >= 0.08, !polling {
            lastPoll = time
            polling = true
            studio.evaluateJavaScript("window.technoDesktopState?.() ?? null") { [weak self] result, _ in
                guard let self else { return }
                self.polling = false
                guard let snapshot = result as? [String: Any] else { return }
                if snapshot["revision"] as? Int != self.revision {
                    self.pushSettingsToStudio()
                    return
                }
                if let layout = (snapshot["appearance"] as? [String: Any]).flatMap(DesktopAppearance.init) {
                    self.appearance = layout
                    self.selectFrame(layout.selectedFrame)
                }
                if let saved = snapshot["saved"] as? [String: Any],
                   PropertyListSerialization.propertyList(saved, isValidFor: .binary) {
                    self.storeSettings(saved)
                }
                self.beat = (snapshot["beat"] as? [String: Any]).flatMap(SceneBeat.init)
                self.signal = (snapshot["track"] as? [String: Any]).flatMap(SceneSignal.init)
            }
        }

        let microphoneScene = savedSettings.flatMap { settingsModel?.step($0, levels: micInput, elapsed: elapsed) }
        let activeSignal: SceneSignal?
        let activeAppearance: DesktopAppearance?
        let activeBeat: SceneBeat?
        if let levels = micInput {
            activeAppearance = (microphoneScene?["appearance"] as? [String: Any]).flatMap(DesktopAppearance.init) ?? appearance
            activeBeat = (microphoneScene?["beat"] as? [String: Any]).flatMap(SceneBeat.init)
            activeSignal = activeAppearance?.applySensitivity(bass: levels.bass, mid: levels.mid, high: levels.high, kick: levels.kick)
                ?? SceneSignal(bass: levels.bass, mid: levels.mid, high: levels.high, kick: levels.kick)
            if time - lastMicStatus >= 0.25 {
                lastMicStatus = time
                refreshMicrophoneMenu()
            }
        } else {
            activeSignal = signal
            activeAppearance = appearance
            activeBeat = beat
        }
        for window in desktop {
            guard let view = window.contentView as? DesktopView else { continue }
            view.signal = activeSignal
            view.sceneAppearance = activeAppearance
            view.beat = activeBeat
            view.shape = shape
            view.time = time - start
            view.needsDisplay = true
        }
    }

    @objc private func openStudio() {
        if studioWindow == nil {
            guard let page = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "Studio") else { return }
            let configuration = WKWebViewConfiguration()
            configuration.userContentController.addUserScript(WKUserScript(
                source: """
                window.technoNativeStudio = true;
                window.technoInitialRevision = \(revision);
                window.technoInitialFrame = \(Self.jsonLiteral(shape));
                window.technoInitialSettings = \(savedSettings.map(Self.jsonLiteral) ?? "null");
                """, injectionTime: .atDocumentStart, forMainFrameOnly: true
            ))
            let web = WKWebView(frame: .zero, configuration: configuration)
            web.uiDelegate = self
            let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1100, height: 720),
                                  styleMask: [.titled, .closable, .miniaturizable, .resizable],
                                  backing: .buffered, defer: false)
            window.title = "Techno Visuals Studio"
            window.isReleasedWhenClosed = false
            window.contentView = web
            window.center()
            studio = web
            studioWindow = window
            web.loadFileURL(page, allowingReadAccessTo: page.deletingLastPathComponent())
        }
        studioWindow?.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationWillTerminate(_ notification: Notification) {
        microphone.stop()
        timer?.invalidate()
    }

    @objc private func quit() {
        NSApp.terminate(nil)
    }
}

@main
enum Launcher {
    static func main() {
        let app = NSApplication.shared
        let delegate = WallpaperApp()
        app.setActivationPolicy(.accessory)
        app.delegate = delegate
        app.run()
    }
}
