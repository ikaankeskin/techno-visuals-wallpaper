import Foundation

@main
enum WallpaperSettingsTests {
    static func main() {
        let bundle = Bundle(path: CommandLine.arguments[1])!
        let model = WallpaperSettings(bundle: bundle)!
        precondition(model.catalog["preset"]?.count == 6)
        let base = model.initial(frame: "ring")!
        let zoomed = model.edit(base, key: "zoom", value: 1.5)!
        let configured = model.edit(zoomed, key: "low", value: 2)!
        precondition(PropertyListSerialization.propertyList(configured, isValidFor: .binary))
        let view = DesktopAppearance(configured["appearance"] as! [String: Any])!
        precondition(view.zoom == 1.5 && view.lowGain == 2)
        for _ in 0..<36 {
            _ = model.step(configured, levels: MicrophoneLevels(bass: 0.04, mid: 0.25, high: 0.13), elapsed: 1.0 / 30)
        }
        var result: [String: Any]?
        for _ in 0..<24 {
            result = model.step(configured, levels: MicrophoneLevels(bass: 0.78, mid: 0.25, high: 0.13, kick: 0.8), elapsed: 1.0 / 30)
        }
        let active = DesktopAppearance(result!["appearance"] as! [String: Any])!
        precondition(active.lowHue == 336 && active.lowForm == "star" && active.zoom == 1.5)
        precondition(model.step(configured, levels: nil, elapsed: 1.0 / 30) == nil)
        print("Packaged menu settings and native microphone transition tested in JavaScriptCore.")
    }
}
