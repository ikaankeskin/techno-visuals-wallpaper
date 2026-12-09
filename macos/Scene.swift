import AppKit
import CoreGraphics
import JavaScriptCore

struct Edge {
    let a: SIMD3<Double>
    let b: SIMD3<Double>
    let alpha: Double
}

struct FrameShapes {
    let shapes: [String: [Edge]]

    init(bundle: Bundle) {
        guard let url = bundle.url(forResource: "view3d", withExtension: "js", subdirectory: "Studio/js"),
              let source = try? String(contentsOf: url, encoding: .utf8),
              let context = JSContext(),
              let raw = context.evaluateScript(source + "\nCENTRE_FRAMES")?.toDictionary()
        else {
            shapes = [:]
            return
        }
        var frames: [String: [Edge]] = [:]
        for (key, value) in raw {
            guard let name = key as? String, let entries = value as? [[Any]] else { continue }
            frames[name] = entries.compactMap { edge in
                guard edge.count == 3, let a = edge[0] as? [Double], a.count == 3,
                      let b = edge[1] as? [Double], b.count == 3, let alpha = edge[2] as? Double else {
                    return nil
                }
                return Edge(a: SIMD3(a[0], a[1], a[2]), b: SIMD3(b[0], b[1], b[2]), alpha: alpha)
            }
        }
        shapes = frames
    }
}

struct SceneSignal {
    let bass: Double
    let mid: Double
    let high: Double
    let kick: Double

    init(bass: Double, mid: Double, high: Double, kick: Double) {
        self.bass = bass
        self.mid = mid
        self.high = high
        self.kick = kick
    }

    init?(_ payload: [String: Any]) {
        guard let bass = payload["bass"] as? Double, let mid = payload["mid"] as? Double,
              let high = payload["high"] as? Double, let kick = payload["kick"] as? Double else { return nil }
        self.init(bass: bounded(bass, 0, 1), mid: bounded(mid, 0, 1),
                  high: bounded(high, 0, 1), kick: bounded(kick, 0, 1))
    }
}

struct SceneBeat {
    let count: Int
    let phase: Double
    let bpm: Double

    init?(_ payload: [String: Any]) {
        guard let count = payload["count"] as? Int, let phase = payload["phase"] as? Double,
              let bpm = payload["bpm"] as? Double else { return nil }
        self.count = max(0, count)
        self.phase = bounded(phase, 0, 1)
        self.bpm = bounded(bpm, 40, 220)
    }
}

struct DesktopAppearance {
    let lowForm: String
    let midForm: String
    let highForm: String
    let selectedFrame: String
    let lowHue: Double
    let midHue: Double
    let highHue: Double
    let saturation: Double
    let highSaturation: Double
    let background: [Double]
    let lowGain: Double
    let midGain: Double
    let highGain: Double
    let zoom: Double
    let orbit: Bool
    let yaw: Double
    let pitch: Double
    let morphEvery: Int

    init?(_ payload: [String: Any]) {
        guard let lowForm = payload["lowForm"] as? String, let midForm = payload["midForm"] as? String,
              let highForm = payload["highForm"] as? String, let selectedFrame = payload["selectedFrame"] as? String,
              let bg = payload["bg"] as? [Double], bg.count == 3,
              let sensitivity = payload["sensitivity"] as? [String: Double] else { return nil }
        self.lowForm = lowForm
        self.midForm = midForm
        self.highForm = highForm
        self.selectedFrame = selectedFrame
        lowHue = payload["lowHue"] as? Double ?? 193
        midHue = payload["midHue"] as? Double ?? 218
        highHue = payload["highHue"] as? Double ?? 245
        saturation = bounded((payload["sat"] as? Double ?? 32) / 100, 0, 1)
        highSaturation = bounded((payload["highSat"] as? Double ?? 48) / 100, 0, 1)
        background = bg.map { bounded($0 / 255, 0, 1) }
        lowGain = bounded(sensitivity["low"] ?? 1, 0.32, 7.2)
        midGain = bounded(sensitivity["mid"] ?? 1, 0.32, 7.2)
        highGain = bounded(sensitivity["high"] ?? 1, 0.32, 7.2)
        zoom = bounded(payload["zoom"] as? Double ?? 1, 0.45, 3.2)
        orbit = payload["orbit"] as? Bool ?? false
        yaw = payload["yaw"] as? Double ?? 0.6
        pitch = bounded(payload["pitch"] as? Double ?? 0.49, -1.05, 1.05)
        let interval = payload["morphEvery"] as? Int ?? 0
        morphEvery = [1, 2, 4, 8, 16].contains(interval) ? interval : 0
    }

    func applySensitivity(bass: Double, mid: Double, high: Double, kick: Double) -> SceneSignal {
        SceneSignal(bass: pow(bass, 1 / lowGain), mid: pow(mid, 1 / midGain),
                    high: pow(high, 1 / highGain), kick: kick)
    }
}

private func bounded(_ value: Double, _ minimum: Double, _ maximum: Double) -> Double {
    value.isFinite ? min(maximum, max(minimum, value)) : minimum
}

final class WireScene {
    private let frames: FrameShapes
    private let space = CGColorSpace(name: CGColorSpace.sRGB)!
    private var halo: CGGradient?
    private var haloBackground: [Double] = []
    private var orbitYaw = 0.6
    private var previousTime: Double?
    private var previousOrbit: Bool?
    private let sparks: [(angle: Double, radius: Double, phase: Double)] = (0..<54).map { i in
        let n = Double(i)
        return (n * 2.39996323, 0.29 + ((n * 29).truncatingRemainder(dividingBy: 54) / 54) * 0.36, n * 0.63)
    }

    init(frames: FrameShapes) {
        self.frames = frames
    }

    func paint(_ bounds: CGRect, in ctx: CGContext, time t: Double, form defaultForm: String,
               signal: SceneSignal?, appearance: DesktopAppearance? = nil, beat: SceneBeat? = nil) {
        guard bounds.width > 1, bounds.height > 1 else { return }
        let origin = CGPoint(x: bounds.midX, y: bounds.midY)
        let screen = Double(min(bounds.width, bounds.height))
        let unit = screen * (appearance?.zoom ?? 1)
        let tau = Double.pi * 2
        let hue = appearance?.lowHue ?? 193 + 36 * sin(t * 0.064)
        let midHue = appearance?.midHue ?? hue + 23
        let highHue = appearance?.highHue ?? hue + 28
        let bass = signal?.bass ?? 0.24 + 0.15 * sin(t * 0.88)
        let mid = signal?.mid ?? 0.30
        let high = signal?.high ?? 0.32
        let kick = signal?.kick ?? 0
        let form = appearance?.lowForm ?? defaultForm
        let bg = appearance?.background ?? [0.009, 0.013, 0.024]
        if bg != haloBackground {
            haloBackground = bg
            let colors = [
                CGColor(srgbRed: min(1, bg[0] + 0.048), green: min(1, bg[1] + 0.069), blue: min(1, bg[2] + 0.10), alpha: 1),
                CGColor(srgbRed: bg[0], green: bg[1], blue: bg[2], alpha: 1),
            ]
            halo = CGGradient(colorsSpace: space, colors: colors as CFArray, locations: [0, 1])
        }
        ctx.setFillColor(red: bg[0], green: bg[1], blue: bg[2], alpha: 1)
        ctx.fill(bounds)
        if let halo {
            ctx.drawRadialGradient(halo, startCenter: origin, startRadius: 0,
                                   endCenter: origin, endRadius: CGFloat(screen * 0.54), options: [])
        }
        ctx.setLineCap(.round)
        ctx.setAllowsAntialiasing(true)

        func color(_ hue: Double, _ sat: Double, _ brightness: Double, _ alpha: Double) -> CGColor {
            let wrapped = (hue.truncatingRemainder(dividingBy: 360) + 360).truncatingRemainder(dividingBy: 360)
            return NSColor(hue: wrapped / 360, saturation: sat, brightness: brightness, alpha: alpha).cgColor
        }

        for (i, dot) in sparks.enumerated() {
            let mode = appearance?.highForm
            let phase = dot.angle + t * 0.024
            let spread = unit * (dot.radius + 0.012 * sin(t * 0.6 + dot.phase))
            let x = origin.x + cos(phase) * spread
            let fall = mode == "rain" ? unit * 0.18 * (t * 0.6 + dot.phase).truncatingRemainder(dividingBy: 1) : 0
            let y = origin.y + sin(phase) * spread * 0.78 - fall
            let shine = 0.10 + high * (0.27 + 0.13 * sin(t * 2.1 + dot.phase))
            let ink = color(highHue + dot.phase * 3, appearance?.highSaturation ?? 0.48, 0.94, shine)
            if mode == "ticks" || mode == "rain" || mode == "shards" {
                let length = 2 + high * (mode == "ticks" ? 3 : 8)
                let direction = mode == "rain" ? -.pi / 2 : phase
                ctx.setStrokeColor(ink)
                ctx.setLineWidth(mode == "shards" ? 0.9 : 0.65)
                ctx.move(to: CGPoint(x: x, y: y))
                ctx.addLine(to: CGPoint(x: x + cos(direction) * length, y: y + sin(direction) * length))
                if mode == "shards", i % 3 == 0 { ctx.addLine(to: CGPoint(x: x + 2, y: y - 3)) }
                ctx.strokePath()
            } else {
                let width = 0.7 + 1.2 * shine
                ctx.setFillColor(ink)
                ctx.fillEllipse(in: CGRect(x: x, y: y, width: width, height: width))
            }
        }

        let yaw: Double
        let pitch: Double
        if let appearance {
            let interval = min(0.12, max(0, t - (previousTime ?? t)))
            if !appearance.orbit || previousOrbit != appearance.orbit { orbitYaw = appearance.yaw }
            else { orbitYaw += interval * (beat?.bpm ?? 128) / 60 * tau / 16 }
            previousOrbit = appearance.orbit
            previousTime = t
            yaw = orbitYaw
            pitch = appearance.pitch
        } else {
            yaw = t * 0.22 + 0.6
            pitch = 0.49 + sin(t * 0.28) * 0.12
        }
        let cy = cos(yaw), sy = sin(yaw)
        let cp = cos(pitch), sp = sin(pitch)
        func project(_ p: SIMD3<Double>, radius: Double) -> (CGPoint, Double) {
            let x = p.x * cy - p.z * sy
            let z = p.x * sy + p.z * cy
            let y = p.y * cp - z * sp
            let depth = p.y * sp + z * cp
            let scale = radius / (1 - depth * 0.29)
            return (CGPoint(x: origin.x + x * scale, y: origin.y + y * scale), depth)
        }

        for orbit in 0..<2 {
            let path = CGMutablePath()
            let incline = Double(orbit) * 0.88 - 0.30
            let radius = unit * (0.28 + Double(orbit) * 0.063 + mid * 0.07)
            let mode = appearance?.midForm ?? "orbit"
            let steps = mode == "polygon" ? 5 : 96
            for i in 0...steps {
                let angle = Double(i) * tau / Double(steps)
                let wave: Double
                switch mode {
                case "ribbon": wave = 1 + 0.09 * cos(3 * angle + t * 0.65)
                case "spiro": wave = 0.88 + 0.18 * cos(5 * angle + Double(orbit))
                case "pendulum": wave = 0.84 + 0.18 * sin(2 * angle + t * 0.46)
                default: wave = 1
                }
                let p = SIMD3(cos(angle) * wave, sin(angle) * sin(incline) * wave, sin(angle) * cos(incline) * wave)
                let (point, _) = project(p, radius: radius)
                if i == 0 { path.move(to: point) } else { path.addLine(to: point) }
            }
            ctx.setStrokeColor(color(midHue + Double(orbit) * 16, appearance?.saturation ?? 0.53, 0.94, 0.19 + mid * 0.19))
            ctx.setLineWidth(0.66)
            ctx.addPath(path)
            ctx.strokePath()
        }

        let size = unit * (signal == nil ? 0.194 + bass * 0.060 : 0.172 + bass * 0.106 + kick * 0.048)
        let interval = appearance?.morphEvery ?? 0
        let sequence = ["ellipse", "block", "ring", "flower", "star", "die"]
        var layers = [(form, 1.0)]
        if interval > 0, let start = sequence.firstIndex(of: form) {
            let idleBeat = t * 128 / 60
            let count = beat?.count ?? Int(idleBeat)
            let phase = beat?.phase ?? idleBeat.truncatingRemainder(dividingBy: 1)
            let part = (start + count / interval) % sequence.count
            let span = interval == 1 ? 0.72 : min(Double(interval) * 0.5, 2)
            let progress = bounded((Double(count % interval) + phase - Double(interval) + span) / span, 0, 1)
            let blend = progress * progress * (3 - 2 * progress)
            layers = [(sequence[part], 1 - blend), (sequence[(part + 1) % sequence.count], blend)]
        }
        for (frame, weight) in layers where weight > 0 {
            let paths = (0..<5).map { _ in CGMutablePath() }
            for edge in frames.shapes[frame] ?? frames.shapes["ring"] ?? [] {
                let (a, za) = project(edge.a, radius: size)
                let (b, zb) = project(edge.b, radius: size)
                let front = (za + zb) / 2
                let light = min(1, max(0, (front + 0.8) / 1.6))
                let bin = min(4, Int((0.26 + 0.74 * light) * edge.alpha * 5))
                paths[bin].move(to: a)
                paths[bin].addLine(to: b)
            }
            for (i, path) in paths.enumerated() {
                ctx.setStrokeColor(color(hue, appearance?.saturation ?? 0.32, 0.96, (0.19 + Double(i) * 0.17) * weight))
                ctx.setLineWidth(0.84)
                ctx.addPath(path)
                ctx.strokePath()
            }
        }
    }
}
