import Foundation

/// One transcript line. `start`/`end` are seconds from the start of the recording.
public struct Segment: Codable, Equatable, Identifiable, Sendable {
    public var idx: Int
    public var start: Double?
    public var end: Double?
    public var speaker: String?
    public var text: String
    public var id: Int { idx }

    public init(idx: Int, start: Double?, end: Double?, speaker: String?, text: String) {
        self.idx = idx; self.start = start; self.end = end; self.speaker = speaker; self.text = text
    }

    public var timestamp: String { Timestamp.format(start) }

    /// One citable block for Claude: "[00:12:34] Speaker 2: text".
    public var blockText: String {
        let prefix = start != nil ? "[\(timestamp)] " : ""
        let who = (speaker?.isEmpty == false) ? "\(speaker!): " : ""
        return prefix + who + text
    }
}

public enum Timestamp {
    public static func format(_ seconds: Double?) -> String {
        guard let seconds = seconds, seconds.isFinite, seconds >= 0 else { return "--:--:--" }
        let s = Int(seconds)
        return String(format: "%02d:%02d:%02d", s / 3600, (s % 3600) / 60, s % 60)
    }

    /// Short form for UI: "4:05" or "1:02:03".
    public static func short(_ seconds: Double?) -> String {
        guard let seconds = seconds, seconds.isFinite, seconds >= 0 else { return "–" }
        let s = Int(seconds)
        return s >= 3600 ? String(format: "%d:%02d:%02d", s / 3600, (s % 3600) / 60, s % 60)
                         : String(format: "%d:%02d", s / 60, s % 60)
    }
}

public struct Meeting: Codable, Equatable, Identifiable, Sendable {
    public var id: String
    public var title: String
    public var startedAt: Date
    public var endedAt: Date?
    public var audioPath: String?     // relative to the app's Recordings directory
    public var language: String?
    public var templateID: String?
    public var trashedAt: Date?

    public init(id: String = UUID().uuidString, title: String, startedAt: Date = Date(), endedAt: Date? = nil,
                audioPath: String? = nil, language: String? = nil, templateID: String? = nil, trashedAt: Date? = nil) {
        self.id = id; self.title = title; self.startedAt = startedAt; self.endedAt = endedAt
        self.audioPath = audioPath; self.language = language; self.templateID = templateID; self.trashedAt = trashedAt
    }

    public var duration: Double? { endedAt.map { $0.timeIntervalSince(startedAt) } }
}

public struct Folder: Codable, Equatable, Identifiable, Hashable, Sendable {
    public var id: String
    public var name: String
    public var colorName: String
    /// For lectures etc.: the user confirmed they have permission to record in this folder.
    public var recordingPermission: Bool

    public init(id: String = UUID().uuidString, name: String, colorName: String = "blue", recordingPermission: Bool = false) {
        self.id = id; self.name = name; self.colorName = colorName; self.recordingPermission = recordingPermission
    }
}

public enum Engine: String, Codable, CaseIterable, Sendable {
    case apple   // on-device Apple Foundation Models (free, private)
    case claude  // Anthropic Claude with the user's own API key
}

/// One stored version of Enhanced notes (regenerating adds a new version).
public struct EnhancedNote: Codable, Equatable, Identifiable, Sendable {
    public var id: String
    public var meetingID: String
    public var templateID: String
    public var engine: Engine
    public var model: String
    public var lines: [NoteLine]
    public var createdAt: Date

    public init(id: String = UUID().uuidString, meetingID: String, templateID: String, engine: Engine,
                model: String, lines: [NoteLine], createdAt: Date = Date()) {
        self.id = id; self.meetingID = meetingID; self.templateID = templateID; self.engine = engine
        self.model = model; self.lines = lines; self.createdAt = createdAt
    }
}

public enum LineKind: String, Codable, Sendable {
    case heading, noted, ai, blank
}

/// A rendered line of Enhanced notes: the user's own (`noted`) or added by AI (`ai`), with citations.
public struct NoteLine: Codable, Equatable, Identifiable, Sendable {
    public var id: Int
    public var kind: LineKind
    public var body: String
    public var level: Int          // heading level (2/3) or indent level for bullets
    public var bullet: Bool
    public var citations: [Int]    // transcript segment indices
    public var flags: [String]     // "restored", "uncited", "claimed-as-user-note", "untagged"

    public init(id: Int, kind: LineKind, body: String, level: Int = 0, bullet: Bool = false,
                citations: [Int] = [], flags: [String] = []) {
        self.id = id; self.kind = kind; self.body = body; self.level = level; self.bullet = bullet
        self.citations = citations; self.flags = flags
    }
}

public struct UserProfile: Codable, Equatable, Sendable {
    public var name: String
    public var role: String
    public var company: String
    public init(name: String = "", role: String = "", company: String = "") {
        self.name = name; self.role = role; self.company = company
    }
    public var isEmpty: Bool { name.isEmpty && role.isEmpty && company.isEmpty }
}
