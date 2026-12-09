import AVFoundation
import Foundation

struct MicrophoneLevels {
    var bass = 0.0
    var mid = 0.0
    var high = 0.0
    var kick = 0.0
    var decibels = -100.0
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

/// Processes the input tap's PCM and publishes levels only. Audio samples are never retained.
final class MicrophoneMeter {
    private let sampleRate: Double
    private var filters: [ChannelBands]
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
        for c in 0..<min(filters.count, Int(buffer.format.channelCount)) {
            let power = filters[c].powers(channels[c], count: count, stride: stride)
            energy = SIMD4(max(energy.x, power.x), max(energy.y, power.y),
                           max(energy.z, power.z), max(energy.w, power.w))
        }

        let interval = Double(count) / sampleRate
        let bass = visualLevel(energy.x, floor: -59)
        let mid = visualLevel(energy.y, floor: -56)
        let high = visualLevel(energy.z, floor: -65)
        let attack = 1 - exp(-interval / 0.055)
        let release = 1 - exp(-interval / 0.24)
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
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in meter.consume(buffer) }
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
