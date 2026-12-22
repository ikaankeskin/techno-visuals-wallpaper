import Foundation

struct WallpaperSceneFile {
    static var defaultURL: URL {
        FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Application Support/Techno Visuals", isDirectory: true)
            .appendingPathComponent("wallpaper.json")
    }

    let url: URL
    private static let byteLimit = 5 * 1024 * 1024

    func load() -> [String: Any]? {
        guard let data = try? Data(contentsOf: url), data.count <= Self.byteLimit,
              let payload = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              Self.valid(payload) else { return nil }
        return payload
    }

    func save(_ payload: [String: Any]) throws {
        guard Self.valid(payload) else { throw CocoaError(.fileWriteInapplicableStringEncoding) }
        let data = try JSONSerialization.data(withJSONObject: payload)
        guard data.count <= Self.byteLimit else { throw CocoaError(.fileWriteOutOfSpace) }
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try data.write(to: url, options: .atomic)
    }

    static func valid(_ payload: [String: Any]) -> Bool {
        guard let settings = payload["settings"] as? [String: Any],
              let base = settings["baseStyle"] as? [String: Any],
              let bg = base["bg"] as? [Double], bg.count == 3,
              let shape = settings["appearance"] as? [String: Any], DesktopAppearance(shape) != nil,
              let view = payload["view"] as? String, ["flat", "bands", "3d"].contains(view),
              let drawing = payload["drawing"] as? String,
              drawing.isEmpty || drawing.hasPrefix("data:image/png;base64,"),
              let size = payload["drawingSize"] as? Double, (0.25...1.25).contains(size),
              payload["drawingPhoto"] is Bool else { return false }
        if let graph = payload["drawingGraph"], !(graph is Bool) { return false }
        if let preview = payload["preview"] {
            guard let encoded = preview as? String, encoded.hasPrefix("data:image/jpeg;base64,") else { return false }
        }
        if let style = payload["activeStyle"] {
            guard let active = style as? [String: Any], (active["bg"] as? [NSNumber])?.count == 3 else { return false }
        }
        return JSONSerialization.isValidJSONObject(payload)
    }
}
