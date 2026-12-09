import AVFoundation
import Foundation

@main
enum MicrophoneMeterTests {
    static func main() {
        let rate = 48_000.0
        let frames = 1024
        let format = AVAudioFormat(standardFormatWithSampleRate: rate, channels: 2)!
        let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(frames))!
        buffer.frameLength = AVAudioFrameCount(frames)
        let samples = buffer.floatChannelData!

        func feed(_ hz: Double, amplitude: Double, to meter: MicrophoneMeter, blocks: Int) -> MicrophoneLevels {
            for block in 0..<blocks {
                for i in 0..<frames {
                    let phase = 2 * Double.pi * hz * Double(block * frames + i) / rate
                    samples[0][i] = 0
                    samples[1][i] = Float(amplitude * sin(phase))
                }
                meter.consume(buffer)
            }
            return meter.levels()
        }

        func tone(_ hz: Double) -> MicrophoneLevels {
            feed(hz, amplitude: 0.10, to: MicrophoneMeter(sampleRate: rate, channels: 2), blocks: 24)
        }

        let bass = tone(60)
        let mid = tone(850)
        let high = tone(6800)
        precondition(bass.bass > bass.mid && bass.bass > bass.high)
        precondition(mid.mid > mid.bass && mid.mid > mid.high)
        precondition(high.high > high.bass && high.high > high.mid)
        precondition(high.spectrum.count == 2048)
        precondition(high.spectrumRevision == 24, "a new spectrum every 1024 samples")
        let strongestHigh = high.spectrum.indices.max { high.spectrum[$0] < high.spectrum[$1] }!
        precondition(abs(Double(strongestHigh) * rate / 4096 - 6800) < 12)
        precondition(high.spectrum[strongestHigh] > 120, "the raw spectrum retains the peak")
        precondition((-25 ... -21).contains(bass.decibels), "right-channel-only input must be metered")

        let meter = MicrophoneMeter(sampleRate: rate, channels: 2)
        let kick = feed(60, amplitude: 0.2, to: meter, blocks: 2)
        precondition(kick.kick > 0.4)
        let quiet = feed(60, amplitude: 0, to: meter, blocks: 100)
        precondition(quiet.decibels == -100 && quiet.bass < 0.03 && quiet.kick < 0.03)
        print("Native microphone PCM: three bands, second channel, input dBFS, kick response, and silence decay passed.")
    }
}
