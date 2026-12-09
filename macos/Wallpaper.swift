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
    private var shapesMenu: NSMenu?
    private var studioReady = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        if let stored = savedSettings?["appearance"] as? [String: Any] { appearance = DesktopAppearance(stored) }
        if !selectedFrameIDs.contains(shape) { shape = "ring" }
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
        let shapes = NSMenu()
        for (name, id) in [("Torus", "ring"), ("Die", "die"), ("Ellipsoid", "ellipse"),
                           ("Bevelled Block", "block"), ("Flower", "flower"), ("Star", "star")] {
            let item = shapes.addItem(withTitle: name, action: #selector(chooseShape(_:)), keyEquivalent: "")
            item.representedObject = id
        }
        shapes.autoenablesItems = false
        for item in shapes.items {
            item.target = self
            item.state = item.representedObject as? String == shape ? .on : .off
        }
        shapesMenu = shapes
        menu.addItem(withTitle: "Wallpaper Frame", action: nil, keyEquivalent: "").submenu = shapes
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

    @objc private func chooseShape(_ sender: NSMenuItem) {
        guard let id = sender.representedObject as? String, selectedFrameIDs.contains(id) else { return }
        selectFrame(id)
        if studioReady {
            studio?.evaluateJavaScript("window.technoSetDesktopFrame?.('\(id)')")
        }
        if var saved = savedSettings,
           var layout = saved["appearance"] as? [String: Any],
           var style = saved["baseStyle"] as? [String: Any] {
            layout["lowForm"] = id
            layout["selectedFrame"] = id
            style["lowForm"] = id
            saved["appearance"] = layout
            saved["baseStyle"] = style
            storeSettings(saved)
            appearance = DesktopAppearance(layout)
        }
    }

    private func selectFrame(_ id: String) {
        guard id != shape else { return }
        shape = id
        UserDefaults.standard.set(id, forKey: "frame")
        for item in shapesMenu?.items ?? [] {
            item.state = item.representedObject as? String == id ? .on : .off
        }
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
        let next = Timer(timeInterval: 1.0 / 24.0, target: self, selector: #selector(tick), userInfo: nil, repeats: true)
        next.tolerance = 0.008
        RunLoop.main.add(next, forMode: .common)
        timer = next
        tick()
    }

    @objc private func tick() {
        let time = CACurrentMediaTime()
        let micInput = microphone.isRunning ? microphone.levels() : nil
        if let studio, time - lastPoll >= 0.08, !polling {
            lastPoll = time
            polling = true
            let values = micInput.map { [$0.bass, $0.mid, $0.high, $0.kick] }
            let input = values.map(Self.jsonLiteral) ?? "null"
            studio.evaluateJavaScript("window.technoDesktopState?.(\(input)) ?? null") { [weak self] result, _ in
                guard let self else { return }
                self.polling = false
                guard let snapshot = result as? [String: Any] else { return }
                self.studioReady = true
                if let layout = (snapshot["appearance"] as? [String: Any]).flatMap(DesktopAppearance.init) {
                    self.appearance = layout
                    if self.selectedFrameIDs.contains(layout.selectedFrame) { self.selectFrame(layout.selectedFrame) }
                }
                if let saved = snapshot["saved"] as? [String: Any],
                   PropertyListSerialization.propertyList(saved, isValidFor: .binary) {
                    self.storeSettings(saved)
                }
                self.beat = (snapshot["beat"] as? [String: Any]).flatMap(SceneBeat.init)
                self.signal = (snapshot["track"] as? [String: Any]).flatMap(SceneSignal.init)
            }
        }
        let activeSignal: SceneSignal?
        if let levels = micInput {
            activeSignal = appearance?.applySensitivity(bass: levels.bass, mid: levels.mid, high: levels.high, kick: levels.kick)
                ?? SceneSignal(bass: levels.bass, mid: levels.mid, high: levels.high, kick: levels.kick)
            if time - lastMicStatus >= 0.25 {
                lastMicStatus = time
                refreshMicrophoneMenu()
            }
        } else {
            activeSignal = signal
        }
        for window in desktop {
            guard let view = window.contentView as? DesktopView else { continue }
            view.signal = activeSignal
            view.sceneAppearance = appearance
            view.beat = beat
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
