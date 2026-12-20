import Foundation

/// Crash safety for recordings. While recording, audio is written as numbered 60-second segment files
/// (`<id>/seg-0001.caf` …) and a small JSON journal (`<id>/journal.json`) is rewritten every few seconds
/// with the live transcript and the user's notes. If the app is killed, `RecordingJournal.orphans` finds
/// unfinished recordings on next launch so they can be recovered — at most the last few seconds are lost.
public struct RecordingJournal: Codable, Equatable {
    public var meetingID: String
    public var title: String
    public var startedAt: Date
    public var updatedAt: Date
    public var segments: [Segment]
    public var notes: String
    public var finished: Bool

    public init(meetingID: String, title: String, startedAt: Date) {
        self.meetingID = meetingID; self.title = title; self.startedAt = startedAt; self.updatedAt = startedAt
        self.segments = []; self.notes = ""; self.finished = false
    }

    public static func directory(for meetingID: String, in root: URL) -> URL {
        root.appendingPathComponent(meetingID, isDirectory: true)
    }

    public static func segmentURL(_ n: Int, meetingID: String, in root: URL) -> URL {
        directory(for: meetingID, in: root).appendingPathComponent(String(format: "seg-%04d.caf", n))
    }

    public func write(in root: URL) throws {
        let dir = RecordingJournal.directory(for: meetingID, in: root)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let enc = JSONEncoder(); enc.dateEncodingStrategy = .secondsSince1970
        try enc.encode(self).write(to: dir.appendingPathComponent("journal.json"), options: .atomic)
    }

    public static func read(meetingID: String, in root: URL) -> RecordingJournal? {
        let url = directory(for: meetingID, in: root).appendingPathComponent("journal.json")
        guard let d = try? Data(contentsOf: url) else { return nil }
        let dec = JSONDecoder(); dec.dateDecodingStrategy = .secondsSince1970
        return try? dec.decode(RecordingJournal.self, from: d)
    }

    /// Audio segment files for a recording, in order.
    public static func segmentFiles(meetingID: String, in root: URL) -> [URL] {
        let dir = directory(for: meetingID, in: root)
        let files = (try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)) ?? []
        return files.filter { $0.lastPathComponent.hasPrefix("seg-") && $0.pathExtension == "caf" }
            .sorted { $0.lastPathComponent < $1.lastPathComponent }
    }

    /// Unfinished recordings left behind by a crash or force-quit (excluding the one currently recording).
    public static func orphans(in root: URL, excluding active: String? = nil) -> [RecordingJournal] {
        let dirs = (try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)) ?? []
        return dirs.compactMap { d -> RecordingJournal? in
            guard d.lastPathComponent != active, let j = read(meetingID: d.lastPathComponent, in: root), !j.finished else { return nil }
            return j
        }.sorted { $0.startedAt < $1.startedAt }
    }

    /// Every journal on disk, finished or not. A *finished* journal whose folder still exists means the
    /// transcript and notes were saved but the audio merge never completed (e.g. the app was killed mid-merge).
    public static func all(in root: URL) -> [RecordingJournal] {
        let dirs = (try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)) ?? []
        return dirs.compactMap { read(meetingID: $0.lastPathComponent, in: root) }.sorted { $0.startedAt < $1.startedAt }
    }

    public static func cleanUp(meetingID: String, in root: URL) {
        try? FileManager.default.removeItem(at: directory(for: meetingID, in: root))
    }
}

/// Where API keys live. The app uses the Keychain; tests use memory.
public protocol KeyStore: AnyObject {
    func get(_ name: String) -> String?
    func set(_ value: String?, for name: String)
}

public final class MemoryKeyStore: KeyStore {
    var values: [String: String] = [:]
    public init() {}
    public func get(_ name: String) -> String? { values[name] }
    public func set(_ value: String?, for name: String) { values[name] = value }
}

public enum KeyName {
    public static let claude = "claude_api_key"
    public static let deepgram = "deepgram_api_key"
}
