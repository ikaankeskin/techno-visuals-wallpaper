import Foundation
import WebKit

/// The bundled Studio can use the same offline checkpoint as the browser app.
final class LocalFlux: NSObject, WKScriptMessageHandlerWithReply {
    private let page: URL
    private let queue = DispatchQueue(label: "com.ikaankeskin.technovisuals.flux", qos: .userInitiated)
    private var working = false

    init(page: URL) {
        self.page = page.standardizedFileURL
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.standardizedFileURL == page,
              let body = message.body as? [String: Any], let action = body["action"] as? String,
              ["status", "setup", "draw"].contains(action) else {
            replyHandler(nil, "Open the built-in Techno Visuals Studio to use FLUX.")
            return
        }
        guard !working else {
            replyHandler(nil, "FLUX is already working.")
            return
        }
        let prompt = body["prompt"] as? String ?? ""
        guard action != "draw" || (1...750).contains(prompt.count) else {
            replyHandler(nil, "Enter a shorter FLUX prompt.")
            return
        }
        working = true
        queue.async {
            let result = Result { try self.perform(action: action, prompt: prompt) }
            DispatchQueue.main.async {
                self.working = false
                switch result {
                case .success(let payload): replyHandler(payload, nil)
                case .failure(let error): replyHandler(nil, error.localizedDescription)
                }
            }
        }
    }

    private func perform(action: String, prompt: String) throws -> [String: Any] {
        let files = FileManager.default
        let home = files.homeDirectoryForCurrentUser
        let env = ProcessInfo.processInfo.environment
        func override(_ key: String, default defaultPath: String) -> URL {
            if let path = env[key], !path.isEmpty {
                return URL(fileURLWithPath: NSString(string: path).expandingTildeInPath)
            }
            return home.appendingPathComponent(defaultPath)
        }
        let model = override("TECHNO_MODEL_DIR", default: "Models/FLUX.2-klein-4B-MLX").appendingPathComponent("8bit")
        let runtime = override("TECHNO_FLUX_RUNTIME", default: ".local/share/techno-visuals/flux").appendingPathComponent("bin")
        let python = runtime.appendingPathComponent("python")
        let generator = runtime.appendingPathComponent("mflux-generate-flux2")
        let folder = page.deletingLastPathComponent()
        let script = folder.appendingPathComponent("flux_server.py")
        let temp = files.temporaryDirectory.appendingPathComponent("techno-flux-" + UUID().uuidString)
        try files.createDirectory(at: temp, withIntermediateDirectories: false)
        defer { try? files.removeItem(at: temp) }

        let log = temp.appendingPathComponent("process.log")
        if action == "setup" {
            let setup = folder.appendingPathComponent("start-flux.sh")
            guard try run(URL(fileURLWithPath: "/bin/bash"), [setup.path, "--setup-only"], log: log) == 0 else {
                throw FluxError("Setup could not finish. " + lastMessage(log))
            }
            return ["ready": true]
        }

        let hasRuntime = files.isExecutableFile(atPath: python.path) && files.isExecutableFile(atPath: generator.path)
        if action == "status" {
            let ready = hasRuntime
                ? try run(python, [script.path, "--model", model.path, "--check-model"], log: log) == 0
                : false
            return ["ready": ready]
        }
        guard hasRuntime else { throw FluxError("Choose Set up FLUX first.") }

        let input = temp.appendingPathComponent("prompt.txt")
        try Data(prompt.utf8).write(to: input)
        let output = temp.appendingPathComponent("drawing.png")
        let args = [script.path, "--generator", generator.path, "--model", model.path, "--draw", output.path]
        guard try run(python, args, log: log, input: input) == 0 else {
            throw FluxError(lastMessage(log))
        }
        let data = try Data(contentsOf: output)
        return ["png": data.base64EncodedString()]
    }

    private func run(_ executable: URL, _ arguments: [String], log: URL, input: URL? = nil) throws -> Int32 {
        let process = Process()
        process.executableURL = executable
        process.arguments = arguments
        FileManager.default.createFile(atPath: log.path, contents: nil)
        let output = try FileHandle(forWritingTo: log)
        defer { try? output.close() }
        let source = try input.map { try FileHandle(forReadingFrom: $0) }
        defer { try? source?.close() }
        process.standardOutput = output
        process.standardError = output
        process.standardInput = source ?? FileHandle.nullDevice
        try process.run()
        process.waitUntilExit()
        return process.terminationStatus
    }

    private func lastMessage(_ log: URL) -> String {
        let detail = (try? String(contentsOf: log, encoding: .utf8))?.split(whereSeparator: \.isNewline).last
        if let detail, !detail.isEmpty { return String(detail.suffix(350)) }
        return "FLUX did not complete on this Mac."
    }

    private struct FluxError: LocalizedError {
        let message: String
        var errorDescription: String? { message }

        init(_ message: String) { self.message = message }
    }
}
