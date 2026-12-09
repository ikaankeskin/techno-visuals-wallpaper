import AVFoundation
import Foundation

struct MicrophoneLevels {
    var bass = 0.0
    var mid = 0.0
    var high = 0.0
    var kick = 0.0
    var decibels = -100.0
    var spectrum: [UInt8] = []
    var spectrumRevision = 0
    var sampleRate = 48_000.0
}

private struct BandFilter {
    let b0: Double, b1: Double, b2: Double, a1: Double, a2: Double
    var z1 = 0.0
    var z2 = 0.0

    init(_ hz: Double, sampleRate: Double, highPass: Bool) {
        let angle = 2 * Double.pi * min(hz, sampleRate * 0.45) / sampleRate
        let cosine = cos(angle)
        let alpha = sin(angle) / sqrt(2)
        let divisor = 1 + alpha
        let outer = highPass ? (1 + cosine) / 2 : (1 - cosine) / 2
        b0 = outer / divisor
        b1 = (highPass ? -2 : 2) * b0
        b2 = b0
        a1 = -2 * cosine / divisor
        a2 = (1 - alpha) / divisor
    }

    mutating func step(_ input: Double) -> Double {
        let output = b0 * input + z1
        z1 = b1 * input - a1 * output + z2
        z2 = b2 * input - a2 * output
        return output
    }
}

private struct ChannelBands {
    private var rumble: BandFilter
    private var low: BandFilter
    private var midStart: BandFilter
    private var midEnd: BandFilter
    private var top: BandFilter

    init(sampleRate: Double) {
        rumble = BandFilter(32, sampleRate: sampleRate, highPass: true)
        low = BandFilter(210, sampleRate: sampleRate, highPass: false)
        midStart = BandFilter(210, sampleRate: sampleRate, highPass: true)
        midEnd = BandFilter(2400, sampleRate: sampleRate, highPass: false)
        top = BandFilter(2400, sampleRate: sampleRate, highPass: true)
    }

    mutating func powers(_ samples: UnsafePointer<Float>, count: Int, stride: Int) -> SIMD4<Double> {
        var energy = SIMD4<Double>(repeating: 0)
        for i in 0..<count {
            let sample = Double(samples[i * stride])
            let bass = low.step(rumble.step(sample))
            let mid = midEnd.step(midStart.step(sample))
            let air = top.step(sample)
            let values = SIMD4(bass, mid, air, sample)
            energy += values * values
        }
        return energy / Double(count)
    }
}

// Overlapping windows publish half-decibel steps from -100 dBFS. The JS
// analyser receives the full dynamic range before any display compression.
private struct MicrophoneSpectrum {
    static let size = 4096
    private static let hop = size / 4
    private static let order = (0..<size).map { index in
        var value = index
        var reverse = 0
        for _ in 0..<12 {
            reverse = (reverse << 1) | (value & 1)
            value >>= 1
        }
        return reverse
    }
    private static let window = (0..<size).map { index in
        let angle = 2 * Double.pi * Double(index) / Double(size)
        return 0.42 - 0.5 * cos(angle) + 0.08 * cos(2 * angle)
    }
    private static let twiddle = (0..<(size / 2)).map {
        let angle = -2 * Double.pi * Double($0) / Double(size)
        return (cos(angle), sin(angle))
    }
    private var real = [Double](repeating: 0, count: size)
    private var imaginary = [Double](repeating: 0, count: size)
    private var samples = [Float](repeating: 0, count: size)
    private var cursor = 0
    private var pending = 0
    private(set) var bins: [UInt8] = []
    private(set) var revision = 0

    mutating func append(_ samples: UnsafePointer<Float>, count: Int, stride: Int) {
        for i in 0..<count {
            self.samples[cursor] = samples[i * stride]
            cursor = (cursor + 1) & (Self.size - 1)
            pending += 1
            if pending == Self.hop {
                transform()
                pending = 0
                revision += 1
            }
        }
    }

    private mutating func transform() {
        let n = Self.size
        for i in 0..<n {
            let slot = Self.order[i]
            real[slot] = Double(samples[(cursor + i) & (n - 1)]) * Self.window[i]
            imaginary[slot] = 0
        }
        var width = 2
        while width <= n {
            let half = width / 2
            let step = n / width
            for start in stride(from: 0, to: n, by: width) {
                for j in 0..<half {
                    let (cosine, sine) = Self.twiddle[j * step]
                    let low = start + j
                    let high = low + half
                    let r = cosine * real[high] - sine * imaginary[high]
                    let i = sine * real[high] + cosine * imaginary[high]
                    real[high] = real[low] - r
                    imaginary[high] = imaginary[low] - i
                    real[low] += r
                    imaginary[low] += i
                }
            }
            width *= 2
        }
        bins = (0..<(n / 2)).map { bin in
            let amplitude = hypot(real[bin], imaginary[bin]) / Double(n)
            let db = 20 * log10(max(1e-5, amplitude))
            return UInt8(min(255, max(0, ((db + 100) * 2).rounded())))
        }
    }
}

/// Publishes band levels and spectrum only. PCM is held only in the short analysis window.
final class MicrophoneMeter {
    private let sampleRate: Double
    private var filters: [ChannelBands]
    private var spectrum = MicrophoneSpectrum()
    private var envelope = MicrophoneLevels()
    private var bassBaseline = 0.0
    private let lock = NSLock()
    private var published = MicrophoneLevels()

    init(sampleRate: Double, channels: Int) {
        self.sampleRate = sampleRate
        filters = (0..<channels).map { _ in ChannelBands(sampleRate: sampleRate) }
    }

    func consume(_ buffer: AVAudioPCMBuffer) {
        guard let channels = buffer.floatChannelData, buffer.frameLength > 0 else { return }
        let count = Int(buffer.frameLength)
        let stride = buffer.stride
        var energy = SIMD4<Double>(repeating: 0)
        var dominantChannel = 0
        for c in 0..<min(filters.count, Int(buffer.format.channelCount)) {
            let power = filters[c].powers(channels[c], count: count, stride: stride)
            if power.w > energy.w { dominantChannel = c }
            energy = SIMD4(max(energy.x, power.x), max(energy.y, power.y),
                           max(energy.z, power.z), max(energy.w, power.w))
        }

        spectrum.append(channels[dominantChannel], count: count, stride: stride)
        envelope.spectrum = spectrum.bins
        envelope.spectrumRevision = spectrum.revision
        envelope.sampleRate = sampleRate
        let interval = Double(count) / sampleRate
        let bass = visualLevel(energy.x, floor: -59)
        let mid = visualLevel(energy.y, floor: -56)
        let high = visualLevel(energy.z, floor: -65)
        let attack = 1 - exp(-interval / 0.032)
        let release = 1 - exp(-interval / 0.18)
        func smooth(_ last: Double, _ next: Double) -> Double {
            last + (next - last) * (next > last ? attack : release)
        }

        let impact = max(0, min(1, (bass - bassBaseline - 0.07) * 3.5))
        bassBaseline += (bass - bassBaseline) * (1 - exp(-interval / 0.25))
        envelope.bass = smooth(envelope.bass, bass)
        envelope.mid = smooth(envelope.mid, mid)
        envelope.high = smooth(envelope.high, high)
        envelope.kick = max(impact, envelope.kick * exp(-interval / 0.11))
        envelope.decibels = max(-100, 10 * log10(max(energy.w, 1e-10)))
        if lock.try() {
            published = envelope
            lock.unlock()
        }
    }

    func levels() -> MicrophoneLevels {
        lock.lock()
        defer { lock.unlock() }
        return published
    }

    private func visualLevel(_ power: Double, floor: Double) -> Double {
        let db = 10 * log10(max(power, 1e-10))
        return pow(max(0, min(1, (db - floor) / (0 - floor))), 1.18)
    }
}

enum MicrophoneError: LocalizedError {
    case unavailable

    var errorDescription: String? {
        "macOS did not report an available audio input. Choose an input under System Settings → Sound → Input, then try again."
    }
}

final class WallpaperMicrophone {
    private var engine: AVAudioEngine?
    private var meter: MicrophoneMeter?

    var isRunning: Bool { engine?.isRunning == true }

    func start() throws {
        stop()
        let engine = AVAudioEngine()
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0, format.commonFormat == .pcmFormatFloat32 else {
            throw MicrophoneError.unavailable
        }
        let meter = MicrophoneMeter(sampleRate: format.sampleRate, channels: Int(format.channelCount))
        input.installTap(onBus: 0, bufferSize: 512, format: format) { buffer, _ in meter.consume(buffer) }
        do {
            engine.prepare()
            try engine.start()
        } catch {
            input.removeTap(onBus: 0)
            throw error
        }
        self.meter = meter
        self.engine = engine
    }

    func stop() {
        if let engine {
            engine.stop()
            engine.inputNode.removeTap(onBus: 0)
        }
        engine = nil
        meter = nil
    }

    func levels() -> MicrophoneLevels {
        meter?.levels() ?? MicrophoneLevels()
    }
}
