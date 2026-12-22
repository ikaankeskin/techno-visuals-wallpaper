import AppKit
import AVFoundation
import CoreGraphics
import QuartzCore
import ServiceManagement
import WebKit

private func wallpaperJSON(_ value: Any) -> String? {
    guard let bytes = try? JSONSerialization.data(withJSONObject: value, options: [.fragmentsAllowed, .withoutEscapingSlashes]) else { return nil }
    return String(data: bytes, encoding: .utf8)
}

final class DesktopView: NSView, WKNavigationDelegate {
    let scene: WireScene
    var signal: SceneSignal?
    var sceneAppearance: DesktopAppearance?
    var beat: SceneBeat?
    var shape = "ring"
    var time = 0.0

    private let preview = NSView()
    private var renderer: WKWebView?
    private var wallpaper: [String: Any]?
    private var ready = false
    private var live = false
    private var painting = false
    private var generation = 0
    private var completion: ((Bool) -> Void)?
    var renderStatus: String {
        if live {
            let pixels = backingPixels
            return "Live · \(pixels["width"] ?? 0) × \(pixels["height"] ?? 0) px"
        }
        return wallpaper == nil ? "Wireframe · Apply a Studio scene" : renderer == nil ? "Still preview · Live renderer unavailable" : "Loading Studio scene…"
    }

    init(frame: NSRect, frames: FrameShapes) {
        scene = WireScene(frames: frames)
        super.init(frame: frame)
        preview.frame = bounds
        preview.autoresizingMask = [.width, .height]
        preview.wantsLayer = true
        preview.layer?.contentsGravity = .resizeAspectFill
        preview.layer?.backgroundColor = NSColor.black.cgColor
        preview.layer?.masksToBounds = true
        preview.isHidden = true
        addSubview(preview)
    }

    required init?(coder: NSCoder) { nil }
    override var isOpaque: Bool { true }

    func applyWallpaper(_ snapshot: [String: Any], completion: ((Bool) -> Void)? = nil) {
        self.completion?(false)
        self.completion = completion
        wallpaper = snapshot
        generation += 1
        let requested = generation
        live = false
        painting = false
        preview.layer?.contents = nil
        if let encoded = snapshot["preview"] as? String,
           let data = Data(base64Encoded: String(encoded.dropFirst("data:image/jpeg;base64,".count))),
           let rep = NSBitmapImageRep(data: data) {
            preview.layer?.contents = rep.cgImage
        }
        preview.isHidden = false

        DispatchQueue.main.asyncAfter(deadline: .now() + 8) { [weak self] in
            guard let self, requested == self.generation, !self.live, self.renderer != nil else { return }
            self.rendererFailed("Timed out waiting for the first wallpaper frame.")
        }

        if renderer == nil {
            guard let page = Bundle.main.url(forResource: "wallpaper", withExtension: "html", subdirectory: "Studio") else {
                rendererFailed("The bundled wallpaper page is missing.")
                return
            }
            let configuration = WKWebViewConfiguration()
            configuration.websiteDataStore = .nonPersistent()
            let web = WKWebView(frame: bounds, configuration: configuration)
            web.autoresizingMask = [.width, .height]
            web.navigationDelegate = self
            renderer = web
            addSubview(web, positioned: .below, relativeTo: preview)
            web.loadFileURL(page, allowingReadAccessTo: page.deletingLastPathComponent())
        } else if ready {
            configureRenderer()
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard webView === renderer else { return }
        ready = true
        configureRenderer()
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        guard webView === renderer else { return }
        rendererFailed(error.localizedDescription)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        self.webView(webView, didFail: navigation, withError: error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        guard webView === renderer else { return }
        rendererFailed("The wallpaper WebKit process stopped.")
    }

    private var pixelScale: Double { Double(window?.backingScaleFactor ?? 1) }
    private var backingPixels: [String: Int] {
        let size = convertToBacking(bounds).size
        return ["width": max(1, Int(size.width.rounded())), "height": max(1, Int(size.height.rounded()))]
    }

    private func configureRenderer() {
        guard let renderer, let wallpaper else { return }
        let requested = generation
        renderer.callAsyncJavaScript("return await window.technoConfigureWallpaper(scene, scale, pixels);",
                                     arguments: ["scene": wallpaper, "scale": pixelScale, "pixels": backingPixels],
                                     in: nil, in: .page) { [weak self] result in
            guard let self, requested == self.generation, self.renderer != nil else { return }
            switch result {
            case .success(let value):
                guard let frame = value as? [String: Any], let width = frame["width"] as? Int, width > 1,
                      let height = frame["height"] as? Int, height > 1 else {
                    self.rendererFailed("The wallpaper did not draw a frame.")
                    return
                }
                guard frame["view"] as? String == wallpaper["view"] as? String else {
                    self.rendererFailed("The requested wallpaper view is unavailable.")
                    return
                }
                self.live = true
                self.preview.isHidden = true
                self.finishApply(true)
            case .failure(let error):
                self.rendererFailed(error.localizedDescription)
            }
        }
    }

    private func rendererFailed(_ reason: String) {
        NSLog("Techno Visuals wallpaper: %@", reason)
        generation += 1
        renderer?.removeFromSuperview()
        renderer = nil
        ready = false
        live = false
        painting = false
        preview.isHidden = false
        finishApply(false)
    }

    private func finishApply(_ success: Bool) {
        let reply = completion
        completion = nil
        reply?(success)
    }

    func feedWallpaper(_ json: String) {
        guard live, let renderer, !painting else { return }
        let requested = generation
        painting = true
        let pixels = backingPixels
        let size = "{width:\(pixels["width"] ?? 1),height:\(pixels["height"] ?? 1)}"
        renderer.evaluateJavaScript("window.technoRenderWallpaper(" + json + "," + String(pixelScale) + "," + size + ")") { [weak self] _, error in
            guard let self, requested == self.generation else { return }
            self.painting = false
            if let error { self.rendererFailed(error.localizedDescription) }
        }
    }

    func cancelApply() {
        generation += 1
        finishApply(false)
        renderer?.stopLoading()
        renderer?.removeFromSuperview()
        renderer = nil
    }

    override func draw(_ dirtyRect: NSRect) {
        guard wallpaper == nil, let context = NSGraphicsContext.current?.cgContext else { return }
        scene.paint(bounds, in: context, time: time, form: shape, signal: signal, appearance: sceneAppearance, beat: beat)
    }
}

final class WallpaperApp: NSObject, NSApplicationDelegate, WKUIDelegate, WKScriptMessageHandler, NSMenuDelegate, NSMenuItemValidation {
    private lazy var frames = FrameShapes(bundle: .main)
    private let start = CACurrentMediaTime()
    private var status: NSStatusItem!
    private var toggle: NSMenuItem!
    private var micToggle: NSMenuItem!
    private var micStatus: NSMenuItem!
    private var rendererStatus: NSMenuItem!
    private var loginToggle: NSMenuItem!
    private let loginItem = SMAppService.mainApp
    private let microphone = WallpaperMicrophone()
    private var micRequested = UserDefaults.standard.bool(forKey: "listenToMicrophone") {
        didSet { UserDefaults.standard.set(micRequested, forKey: "listenToMicrophone") }
    }
    private var micPermissionPending = false
    private var microphoneError: String?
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
    private let sceneFile = WallpaperSceneFile(url: WallpaperSceneFile.defaultURL)
    private var appliedWallpaper: [String: Any]?
    private var renderInput: [String: Any]?
    private var trackSampledAt = 0.0
    private var microphoneSpectrumRevision = -1
    private var microphoneSpectrum = ""

    func applicationDidFinishLaunching(_ notification: Notification) {
        appliedWallpaper = sceneFile.load()
        if let settings = appliedWallpaper?["settings"] as? [String: Any] { savedSettings = settings }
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
        rendererStatus = menu.addItem(withTitle: "Loading wallpaper…", action: nil, keyEquivalent: "")
        rendererStatus.isEnabled = false
        loginToggle = menu.addItem(withTitle: "Start at Login", action: #selector(toggleLoginItem), keyEquivalent: "")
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
        workspace.addObserver(self, selector: #selector(sleeping), name: NSWorkspace.willSleepNotification, object: nil)
        workspace.addObserver(self, selector: #selector(systemWaking), name: NSWorkspace.didWakeNotification, object: nil)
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
        if var scene = appliedWallpaper {
            scene["settings"] = next
            scene.removeValue(forKey: "activeStyle")
            scene.removeValue(forKey: "preview")
            do {
                try sceneFile.save(scene)
                appliedWallpaper = scene
                for window in desktop { (window.contentView as? DesktopView)?.applyWallpaper(scene) }
            } catch {
                return
            }
        }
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

    @objc private func toggleLoginItem() {
        do {
            switch loginItem.status {
            case .enabled:
                try loginItem.unregister()
            case .requiresApproval:
                SMAppService.openSystemSettingsLoginItems()
            default:
                try loginItem.register()
                if loginItem.status == .requiresApproval { SMAppService.openSystemSettingsLoginItems() }
            }
        } catch {
            if loginItem.status == .requiresApproval {
                SMAppService.openSystemSettingsLoginItems()
            } else {
                showAlert("Couldn’t change Start at Login", detail: error.localizedDescription)
            }
        }
        refreshLoginMenu()
    }

    private func refreshLoginMenu() {
        let state = loginItem.status
        loginToggle.state = state == .enabled ? .on : .off
        loginToggle.title = state == .requiresApproval ? "Allow Start at Login in System Settings…" : "Start at Login"
    }

    @objc private func toggleMicrophone() {
        if micRequested, AVCaptureDevice.authorizationStatus(for: .audio) == .authorized {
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
            if let microphoneError { showAlert("Couldn’t start the microphone", detail: microphoneError) }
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
        showAlert("Microphone access is off",
            detail: "Enable Techno Visuals in System Settings → Privacy & Security → Microphone, then choose Use Microphone again.")
    }

    private func showAlert(_ title: String, detail: String) {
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
        microphoneError = nil
        if micRequested, awake, playing, !desktop.isEmpty, AVCaptureDevice.authorizationStatus(for: .audio) == .authorized {
            if !microphone.isRunning {
                do {
                    try microphone.start()
                } catch {
                    microphoneError = error.localizedDescription
                }
            }
        } else {
            microphone.stop()
        }
        refreshMicrophoneMenu()
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        refreshLoginMenu()
        refreshMicrophoneMenu()
        refreshSettingsMenu()
        if menu === status.menu {
            let states = desktop.compactMap { ($0.contentView as? DesktopView)?.renderStatus }
            rendererStatus.title = states.isEmpty ? "Wallpaper paused" : Array(Set(states)).sorted().joined(separator: " / ")
        }
    }

    func validateMenuItem(_ menuItem: NSMenuItem) -> Bool {
        menuItem !== micToggle || !micPermissionPending
    }

    private func refreshMicrophoneMenu() {
        let authorised = AVCaptureDevice.authorizationStatus(for: .audio) == .authorized
        if micPermissionPending {
            micToggle.title = "Waiting for Microphone Permission"
        } else if micRequested, !authorised {
            micToggle.title = "Allow Microphone…"
        } else {
            micToggle.title = micRequested ? "Stop Microphone" : "Use Microphone"
        }
        micToggle.state = micRequested ? .on : .off
        micStatus.isHidden = !micRequested
        if microphone.isRunning {
            let level = microphone.levels().decibels
            micStatus.title = level > -80 ? "Mic input · " + String(format: "%.0f dBFS", level) : "Mic input · waiting for sound"
        } else if micRequested, !authorised {
            micStatus.title = "Microphone permission needed"
        } else if microphoneError != nil {
            micStatus.title = "Microphone unavailable"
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

    @objc private func systemWaking() {
        if CGDisplayIsAsleep(CGMainDisplayID()) == 0 { waking() }
    }

    @objc private func rebuildDesktop() {
        for window in desktop {
            (window.contentView as? DesktopView)?.cancelApply()
            window.orderOut(nil)
        }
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
                let view = DesktopView(frame: NSRect(origin: .zero, size: screen.frame.size), frames: frames)
                window.contentView = view
                window.orderBack(nil)
                desktop.append(window)
                if let appliedWallpaper { view.applyWallpaper(appliedWallpaper) }
            }
        }
        updateTimer()
    }

    private func updateTimer() {
        updateMicrophone()
        timer?.invalidate()
        timer = nil
        guard awake, playing, !desktop.isEmpty else { return }
        let next = Timer(timeInterval: 1.0 / 60.0, target: self, selector: #selector(tick), userInfo: nil, repeats: true)
        next.tolerance = 0.001
        RunLoop.main.add(next, forMode: .common)
        timer = next
        tick()
    }

    @objc private func tick() {
        let time = CACurrentMediaTime()
        let micInput = microphone.isRunning ? microphone.levels() : nil
        let elapsed = previousTime.map { time - $0 } ?? 0
        previousTime = time
        let pollInterval = appliedWallpaper == nil ? 0.08 : 0.032
        if let studio, (appliedWallpaper == nil || micInput == nil), time - lastPoll >= pollInterval, !polling {
            lastPoll = time
            polling = true
            let sendAudio = appliedWallpaper != nil && micInput == nil
            studio.evaluateJavaScript("window.technoDesktopState?.(" + String(sendAudio) + ") ?? null") { [weak self] result, _ in
                guard let self else { return }
                self.polling = false
                guard let snapshot = result as? [String: Any] else { return }
                if snapshot["revision"] as? Int != self.revision {
                    self.pushSettingsToStudio()
                    return
                }
                if self.appliedWallpaper == nil, let layout = (snapshot["appearance"] as? [String: Any]).flatMap(DesktopAppearance.init) {
                    self.appearance = layout
                    self.selectFrame(layout.selectedFrame)
                }
                if self.appliedWallpaper == nil, let saved = snapshot["saved"] as? [String: Any],
                   PropertyListSerialization.propertyList(saved, isValidFor: .binary) {
                    self.storeSettings(saved)
                }
                let trackBeat = snapshot["beat"] as? [String: Any]
                self.beat = trackBeat.flatMap(SceneBeat.init)
                if var packet = snapshot["renderInput"] as? [String: Any], let savedSettings = self.savedSettings {
                    let transition = snapshot["transition"] as? [String: Any] ?? [:]
                    packet["beat"] = trackBeat
                    if let count = transition["count"] as? Int, count > 0, count != self.appliedWallpaper?["transitionCount"] as? Int {
                        packet["style"] = self.settingsModel?.trackStyle(savedSettings, transition: transition)
                    }
                    packet["pulse"] = transition["pulse"]
                    packet["section"] = transition["section"]
                    self.renderInput = packet
                    self.trackSampledAt = CACurrentMediaTime()
                } else {
                    self.renderInput = nil
                }
                self.signal = (snapshot["track"] as? [String: Any]).flatMap(SceneSignal.init)
            }
        }

        let microphoneScene = appliedWallpaper == nil
            ? savedSettings.flatMap { settingsModel?.step($0, levels: micInput, elapsed: elapsed) }
            : nil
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
        var renderPacket: String?
        if appliedWallpaper != nil {
            if let levels = micInput {
                if levels.spectrumRevision != microphoneSpectrumRevision {
                    microphoneSpectrumRevision = levels.spectrumRevision
                    microphoneSpectrum = Data(levels.spectrum).base64EncodedString()
                }
                renderPacket = wallpaperJSON(["micDb": microphoneSpectrum, "sampleRate": levels.sampleRate, "mic": true,
                    "bands": [levels.bass, levels.mid, levels.high], "kick": levels.kick])
            } else if var packet = renderInput, time - trackSampledAt < 0.35 {
                packet["age"] = max(0, time - trackSampledAt)
                renderPacket = wallpaperJSON(packet)
            } else {
                renderPacket = "null"
            }
            if micInput == nil {
                microphoneSpectrumRevision = -1
                microphoneSpectrum = ""
            }
        }
        for window in desktop {
            guard let view = window.contentView as? DesktopView else { continue }
            view.signal = activeSignal
            view.sceneAppearance = activeAppearance
            view.beat = activeBeat
            view.shape = shape
            view.time = time - start
            if appliedWallpaper == nil { view.needsDisplay = true }
            if let renderPacket { view.feedWallpaper(renderPacket) }
        }
    }

    @objc private func openStudio() {
        if studioWindow == nil {
            guard let page = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "Studio") else { return }
            let configuration = WKWebViewConfiguration()
            configuration.userContentController.add(self, name: "wallpaperApply")
            configuration.userContentController.addScriptMessageHandler(LocalFlux(page: page), contentWorld: .page, name: "localFlux")
            configuration.userContentController.addScriptMessageHandler(RecordingExport(page: page), contentWorld: .page, name: "recordingExport")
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

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "wallpaperApply", message.frameInfo.isMainFrame, message.webView === studio,
              let snapshot = message.body as? [String: Any],
              let settings = snapshot["settings"] as? [String: Any],
              let layout = (settings["appearance"] as? [String: Any]).flatMap(DesktopAppearance.init),
              PropertyListSerialization.propertyList(settings, isValidFor: .binary) else {
            replyToStudio("failed")
            return
        }
        do {
            try sceneFile.save(snapshot)
            appliedWallpaper = snapshot
            storeSettings(settings)
            appearance = layout
            selectFrame(layout.selectedFrame)
            refreshSettingsMenu()
            settingsModel?.resetAnalysis()
            guard !desktop.isEmpty else {
                replyToStudio("paused")
                return
            }
            let views = desktop.compactMap { $0.contentView as? DesktopView }
            var remaining = views.count
            var allLive = !views.isEmpty
            for view in views {
                view.applyWallpaper(snapshot) { [weak self] live in
                    allLive = allLive && live
                    remaining -= 1
                    if remaining == 0 { self?.replyToStudio(allLive ? "live" : "preview") }
                }
            }
        } catch {
            replyToStudio("failed")
        }
    }

    private func replyToStudio(_ result: String) {
        studio?.evaluateJavaScript("window.technoWallpaperApplied?.(" + Self.jsonLiteral(result) + ")", completionHandler: nil)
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
