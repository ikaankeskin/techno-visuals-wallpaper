import AppKit
import QuartzCore
import ScreenSaver

@objc(TechnoVisualsSaverView)
final class TechnoVisualsSaverView: ScreenSaverView {
    private lazy var scene = WireScene(frames: FrameShapes(bundle: Bundle(for: TechnoVisualsSaverView.self)))
    private var animationTime = CACurrentMediaTime()

    override init?(frame: NSRect, isPreview: Bool) {
        super.init(frame: frame, isPreview: isPreview)
        animationTimeInterval = 1.0 / 30.0
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
        animationTimeInterval = 1.0 / 30.0
    }

    override var isOpaque: Bool { true }

    override func startAnimation() {
        animationTime = CACurrentMediaTime()
        super.startAnimation()
    }

    override func animateOneFrame() {
        needsDisplay = true
    }

    override func draw(_ rect: NSRect) {
        guard let context = NSGraphicsContext.current?.cgContext else { return }
        let elapsed = max(0, CACurrentMediaTime() - animationTime)
        let forms = ["ring", "die", "ellipse", "flower", "block", "star"]
        let form = forms[Int(elapsed / 35) % forms.count]
        scene.paint(bounds, in: context, time: elapsed, form: form, signal: nil)
    }
}
