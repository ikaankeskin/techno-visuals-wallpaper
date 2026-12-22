import AppKit
import UniformTypeIdentifiers
import WebKit

/// Saves a completed Studio recording to the destination the user chooses.
final class RecordingExport: NSObject, WKScriptMessageHandlerWithReply {
    private let page: URL
    private var choosingDestination = false
    private var recording: RecordingFile?

    init(page: URL) {
        self.page = page.standardizedFileURL
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.standardizedFileURL == page,
              let body = message.body as? [String: Any], let action = body["action"] as? String else {
            replyHandler(nil, "Open Studio to save the recording.")
            return
        }

        do {
            switch action {
            case "begin":
                guard !choosingDestination, recording == nil, let window = message.webView?.window,
                      let name = body["name"] as? String, let byteCount = body["size"] as? Int, byteCount > 0,
                      name.range(of: #"^techno-visuals-[0-9]{8}-[0-9]{6}\.(mp4|webm)$"#,
                                 options: .regularExpression) != nil,
                      let type = UTType(filenameExtension: (name as NSString).pathExtension) else {
                    throw RecordingExportError("Could not open a save dialog for this recording.")
                }
                chooseDestination(window: window, name: name, type: type, byteCount: byteCount, reply: replyHandler)

            case "append":
                guard let recording else {
                    throw RecordingExportError("The save session ended. Try Save recording again.")
                }
                guard let encoded = body["data"] as? String, encoded.utf8.count <= 524_288,
                      let data = Data(base64Encoded: encoded), !data.isEmpty else {
                    throw RecordingExportError("Studio could not decode a section of this recording.")
                }
                try recording.append(data)
                replyHandler(["ok": true], nil)

            case "finish":
                guard let recording else { throw RecordingExportError("There is no recording to finish saving.") }
                try recording.commit()
                self.recording = nil
                replyHandler(["path": recording.destination.path], nil)

            case "abort":
                recording = nil
                replyHandler(["ok": true], nil)

            default:
                throw RecordingExportError("Unknown recording save action.")
            }
        } catch {
            if action != "begin" { recording = nil }
            replyHandler(nil, error.localizedDescription)
        }
    }

    private func chooseDestination(window: NSWindow, name: String, type: UTType, byteCount: Int,
                                   reply: @escaping (Any?, String?) -> Void) {
        let panel = NSSavePanel()
        let extensionName = (name as NSString).pathExtension
        panel.title = "Save recording"
        panel.nameFieldStringValue = name
        panel.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
        panel.allowedContentTypes = [type]
        panel.canCreateDirectories = true
        choosingDestination = true
        panel.beginSheetModal(for: window) { response in
            self.choosingDestination = false
            guard response == .OK, let destination = panel.url else {
                reply(["cancelled": true], nil)
                return
            }
            guard destination.pathExtension.lowercased() == extensionName else {
                reply(nil, "Use the ." + extensionName + " extension for this recording.")
                return
            }
            do {
                self.recording = try RecordingFile(destination: destination, byteCount: byteCount)
                reply(["ok": true], nil)
            } catch {
                reply(nil, error.localizedDescription)
            }
        }
    }
}

final class RecordingFile {
    let destination: URL
    private let staging: URL
    private let byteCount: Int
    private let replacing: Bool
    private let handle: FileHandle
    private var written = 0

    init(destination: URL, byteCount: Int) throws {
        self.destination = destination
        self.byteCount = byteCount
        let files = FileManager.default
        replacing = files.fileExists(atPath: destination.path)
        staging = destination.deletingLastPathComponent()
            .appendingPathComponent(".techno-visuals-" + UUID().uuidString + ".partial")
        guard files.createFile(atPath: staging.path, contents: nil, attributes: [.posixPermissions: 0o600]) else {
            throw RecordingExportError("Could not open a temporary file in the selected folder.")
        }
        do {
            handle = try FileHandle(forWritingTo: staging)
        } catch {
            try? files.removeItem(at: staging)
            throw error
        }
    }

    deinit {
        try? handle.close()
        try? FileManager.default.removeItem(at: staging)
    }

    func append(_ bytes: Data) throws {
        guard bytes.count <= byteCount - written else {
            throw RecordingExportError("This recording is larger than expected.")
        }
        try handle.write(contentsOf: bytes)
        written += bytes.count
    }

    func commit() throws {
        guard written == byteCount else {
            throw RecordingExportError("The recording transfer is incomplete.")
        }
        try handle.close()
        let files = FileManager.default
        if replacing {
            _ = try files.replaceItemAt(destination, withItemAt: staging)
        } else {
            try files.moveItem(at: staging, to: destination)
        }
    }
}

private struct RecordingExportError: LocalizedError {
    let errorDescription: String?

    init(_ message: String) {
        errorDescription = message
    }
}
