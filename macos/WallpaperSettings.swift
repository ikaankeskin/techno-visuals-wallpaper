import Foundation
import JavaScriptCore

final class WallpaperSettings {
    private let context: JSContext
    private let script: JSValue

    init?(bundle: Bundle) {
        guard let context = JSContext() else { return nil }
        for name in ["audio", "style", "wallpaper"] {
            guard let url = bundle.url(forResource: name, withExtension: "js", subdirectory: "Studio/js"),
                  let source = try? String(contentsOf: url, encoding: .utf8) else { return nil }
            context.evaluateScript(source, withSourceURL: url)
            if context.exception != nil { return nil }
        }
        guard let script = context.evaluateScript("TechnoWallpaper"), script.isObject else { return nil }
        self.context = context
        self.script = script
    }

    var catalog: [String: [[String: Any]]] {
        script.objectForKeyedSubscript("catalog")?.toDictionary() as? [String: [[String: Any]]] ?? [:]
    }

    func initial(frame: String) -> [String: Any]? {
        script.invokeMethod("create", withArguments: [frame])?.toDictionary() as? [String: Any]
    }

    func edit(_ settings: [String: Any], key: String, value: Any) -> [String: Any]? {
        script.invokeMethod("edit", withArguments: [settings, key, value])?.toDictionary() as? [String: Any]
    }

    func trackStyle(_ settings: [String: Any], transition: [String: Any]) -> [String: Any]? {
        script.invokeMethod("trackStyle", withArguments: [settings, transition])?.toDictionary() as? [String: Any]
    }

    func resetAnalysis() {
        script.invokeMethod("reset", withArguments: [])
    }

    func step(_ settings: [String: Any], levels: MicrophoneLevels?, elapsed: Double) -> [String: Any]? {
        let input: Any = levels.map { [$0.bass, $0.mid, $0.high, $0.kick] } as Any? ?? NSNull()
        guard let result = script.invokeMethod("step", withArguments: [settings, input, elapsed]),
              result.isObject else { return nil }
        return result.toDictionary() as? [String: Any]
    }
}
