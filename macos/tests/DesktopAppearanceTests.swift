import AppKit

@main
enum DesktopAppearanceTests {
    static func main() {
        let bundle = Bundle(path: CommandLine.arguments[1])!
        let frames = FrameShapes(bundle: bundle)
        precondition(frames.shapes.count == 6)
        let scene = WireScene(frames: frames)

        func render(_ settings: DesktopAppearance, signal: SceneSignal?) -> Data {
            let width = 480, height = 270
            let ctx = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8,
                                bytesPerRow: width * 4, space: CGColorSpaceCreateDeviceRGB(),
                                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
            scene.paint(CGRect(x: 0, y: 0, width: width, height: height), in: ctx, time: 1,
                        form: "ring", signal: signal, appearance: settings)
            return Data(bytes: ctx.data!, count: width * height * 4)
        }

        let base: [String: Any] = [
            "lowForm": "ring", "midForm": "orbit", "highForm": "rain", "selectedFrame": "ring",
            "lowHue": 196.0, "midHue": 165.0, "highHue": 220.0, "sat": 50.0, "highSat": 40.0,
            "bg": [7.0, 8.0, 13.0], "sensitivity": ["low": 1.0, "mid": 1.0, "high": 1.0],
            "zoom": 1.0, "orbit": false, "yaw": 0.9, "pitch": 0.34, "morphEvery": 0,
        ]

        var changed = base
        changed["lowForm"] = "star"
        changed["midForm"] = "spiro"
        changed["highForm"] = "ticks"
        changed["bg"] = [14.0, 4.0, 20.0]
        changed["zoom"] = 1.6
        changed["sensitivity"] = ["low": 2.0, "mid": 0.5, "high": 1.0]
        let original = DesktopAppearance(base)!
        let tuned = DesktopAppearance(changed)!
        let mic = tuned.applySensitivity(bass: 0.25, mid: 0.5, high: 0.4, kick: 0.6)
        precondition(abs(mic.bass - 0.5) < 1e-6)
        precondition(abs(mic.mid - 0.25) < 1e-6)
        precondition(render(original, signal: nil) != render(tuned, signal: nil))
        precondition(render(original, signal: mic) != render(tuned, signal: mic))
        print("Native render verified different Studio appearances with both idle and microphone signals.")
    }
}
