import Foundation

@main
enum WallpaperSceneTests {
    static func main() throws {
        let bundle = Bundle(path: CommandLine.arguments[1])!
        let model = WallpaperSettings(bundle: bundle)!
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let url = folder.appendingPathComponent("wallpaper.json")
        let store = WallpaperSceneFile(url: url)
        let settings = model.initial(frame: "ring")!
        let picture = "data:image/png;base64,iVBORw0KGgo="
        var scene: [String: Any] = [
            "settings": settings, "view": "bands", "drawing": picture, "drawingSize": 0.55, "drawingPhoto": false,
        ]
        precondition(store.load() == nil)
        try store.save(scene)
        let restored = WallpaperSceneFile(url: url).load()!
        precondition(restored["view"] as? String == "bands" && restored["drawing"] as? String == picture)
        precondition((restored["settings"] as? [String: Any])?["mode"] as? String == "motion")
        let preview = "data:image/jpeg;base64,/9j/"
        scene["preview"] = preview
        scene["activeStyle"] = ["bg": [0, 19, 6]]
        try store.save(scene)
        let latest = store.load()!
        precondition(latest["preview"] as? String == preview)
        precondition((latest["activeStyle"] as? [String: Any])?["bg"] as? [Int] == [0, 19, 6])
        scene["drawing"] = "file:///untrusted.png"
        do {
            try store.save(scene)
            preconditionFailure("The desktop should accept only embedded PNGs")
        } catch {
            precondition(store.load()?["drawing"] as? String == picture, "An invalid scene must leave the saved wallpaper intact")
        }
        print("Applied view and artwork survive a store reload; an invalid update preserves the prior scene.")
    }
}
