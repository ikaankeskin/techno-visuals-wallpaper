import Foundation
import WebKit

/// Routes Studio's FLUX controls through the same setup and model selection as the browser app.
final class LocalFlux: NSObject, WKScriptMessageHandlerWithReply {
    private let page: URL
    private let queue = DispatchQueue(label: "com.ikaankeskin.technovisuals.flux", qos: .userInitiated)
    private let savedLog = FileManager.default.homeDirectoryForCurrentUser
        .appendingPathComponent("Library/Logs/Techno Visuals/FLUX.log")
    private var activeAction: String?
    private var activeLog: URL?
    private var cancelledAt: URL?
    private var startedAt: Date?
    private var lastDiagnostics: String?

    init(page: URL) {
        self.page = page.standardizedFileURL
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.standardizedFileURL == page,
              let body = message.body as? [String: Any], let action = body["action"] as? String,
              ["status", "setup", "draw", "console", "cancel"].contains(action) else {
            replyHandler(nil, "Open the built-in Techno Visuals Studio to use FLUX.")
            return
        }
        if action == "console" {
            let log = activeLog.flatMap(readLog) ?? lastDiagnostics ?? readLog(savedLog) ?? ""
            let seconds = startedAt.map { max(0, Int(Date().timeIntervalSince($0))) } ?? 0
            replyHandler(["log": log, "action": activeAction ?? "", "seconds": seconds], nil)
            return
        }
        if action == "cancel" {
            guard let cancelledAt else {
                replyHandler(["cancelled": false], nil)
                return
            }
            do {
                try Data().write(to: cancelledAt)
                replyHandler(["cancelled": true], nil)
            } catch {
                replyHandler(nil, "Could not stop the drawing. " + error.localizedDescription)
            }
            return
        }
        if let running = activeAction {
            if action == "status" {
                let detail = activeLog.flatMap(lastMessage)
                let status = detail ?? (running == "setup" ? "Preparing FLUX…" : "FLUX is drawing…")
                replyHandler(["ready": running == "draw", "busy": true, "detail": status], nil)
            } else {
                replyHandler(nil, "FLUX is already working.")
            }
            return
        }
        let prompt = body["prompt"] as? String ?? ""
        guard action != "draw" || (1...750).contains(prompt.count) else {
            replyHandler(nil, "Enter a shorter FLUX prompt.")
            return
        }

        let files = FileManager.default
        let temp = files.temporaryDirectory.appendingPathComponent("techno-flux-" + UUID().uuidString)
        var log = temp.appendingPathComponent("process.log")
        do {
            try files.createDirectory(at: temp, withIntermediateDirectories: false)
            if action == "draw", prepareSavedLog() {
                log = savedLog
            }
        } catch {
            replyHandler(nil, error.localizedDescription)
            return
        }
        let cancel = action == "draw" ? temp.appendingPathComponent("cancel") : nil
        activeAction = action
        activeLog = action == "status" ? nil : log
        cancelledAt = cancel
        startedAt = Date()
        queue.async { [log] in
            let result = Result { try self.perform(action: action, prompt: prompt, temp: temp, log: log, cancel: cancel) }
            let diagnostics = action == "status" ? nil : self.readLog(log)
            try? files.removeItem(at: temp)
            DispatchQueue.main.async {
                self.activeAction = nil
                self.activeLog = nil
                self.cancelledAt = nil
                self.startedAt = nil
                if let diagnostics { self.lastDiagnostics = diagnostics }
                switch result {
                case .success(let payload): replyHandler(payload, nil)
                case .failure(let error): replyHandler(nil, error.localizedDescription)
                }
            }
        }
    }

    private func prepareSavedLog() -> Bool {
        do {
            try FileManager.default.createDirectory(at: savedLog.deletingLastPathComponent(), withIntermediateDirectories: true)
            try Data().write(to: savedLog, options: .atomic)
            try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: savedLog.path)
            return true
        } catch {
            return false
        }
    }

    private func perform(action: String, prompt: String, temp: URL, log: URL, cancel: URL?) throws -> [String: Any] {
        let script = page.deletingLastPathComponent().appendingPathComponent("start-flux.sh")
        if action == "status" {
            let exit = try run(script, ["--status"], log: log)
            return ["ready": exit == 0, "busy": exit == 3, "resumeOnOpen": exit == 4,
                    "detail": lastMessage(log) ?? ""]
        }
        if action == "setup" {
            guard try run(script, ["--setup-only"], log: log) == 0 else {
                throw FluxError(lastMessage(log) ?? "FLUX setup paused. Choose Resume FLUX setup to continue.")
            }
            return ["ready": true]
        }

        let input = temp.appendingPathComponent("prompt.txt")
        try Data(prompt.utf8).write(to: input)
        let output = temp.appendingPathComponent("drawing.png")
        var arguments = ["--draw", output.path]
        if let cancel { arguments.append(cancel.path) }
        let exit = try run(script, arguments, log: log, input: input)
        if exit == 130 || (cancel.map { FileManager.default.fileExists(atPath: $0.path) } ?? false) {
            return ["cancelled": true]
        }
        guard exit == 0 else {
            if readLog(log)?.contains("[metal::load_device] No Metal device available") == true {
                throw FluxError("FLUX could not access the Mac’s Metal GPU. See the FLUX console.")
            }
            throw FluxError(lastMessage(log) ?? "FLUX could not finish drawing. See the FLUX console.")
        }
        let data = try Data(contentsOf: output)
        return ["png": data.base64EncodedString()]
    }

    private func run(_ script: URL, _ arguments: [String], log: URL, input: URL? = nil) throws -> Int32 {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/bin/bash")
        process.arguments = [script.path] + arguments
        if !FileManager.default.fileExists(atPath: log.path) {
            FileManager.default.createFile(atPath: log.path, contents: nil)
        }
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

    private func readLog(_ log: URL) -> String? {
        guard let handle = try? FileHandle(forReadingFrom: log) else { return nil }
        defer { try? handle.close() }
        guard let end = try? handle.seekToEnd() else { return nil }
        try? handle.seek(toOffset: end > 10000 ? end - 10000 : 0)
        guard let data = try? handle.read(upToCount: 10000) else { return nil }
        return String(decoding: data, as: UTF8.self)
            .replacingOccurrences(of: "\u{001B}\\[[0-?]*[ -/]*[@-~]", with: "", options: .regularExpression)
            .split(whereSeparator: \.isNewline)
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .filter { !$0.isEmpty }
            .joined(separator: "\n")
    }

    private func lastMessage(_ log: URL) -> String? {
        readLog(log)?.split(separator: "\n").last.map { String($0.suffix(350)) }
    }

    private struct FluxError: LocalizedError {
        let message: String
        var errorDescription: String? { message }

        init(_ message: String) { self.message = message }
    }
}
