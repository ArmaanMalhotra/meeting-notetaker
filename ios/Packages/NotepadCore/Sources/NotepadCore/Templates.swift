import Foundation

/// A note template. The JSON files are copied from `prompt-lab/templates` (the source of truth)
/// by `ios/scripts/sync-prompts.sh`.
public struct NoteTemplate: Codable, Equatable, Identifiable, Hashable, Sendable {
    public struct Section: Codable, Equatable, Hashable, Sendable {
        public var title: String
        public var guidance: String
    }
    public var id: String
    public var name: String
    public var purpose: String
    public var sections: [Section]
    public var autoSelectHints: [String]

    enum CodingKeys: String, CodingKey {
        case id, name, purpose, sections
        case autoSelectHints = "auto_select_hints"
    }
}

public enum Resources {
    static func url(_ name: String, _ ext: String, _ subdir: String) -> URL? {
        Bundle.module.url(forResource: name, withExtension: ext, subdirectory: subdir)
    }

    public static var enhanceSystemPrompt: String {
        guard let u = url("enhance_system", "md", "Resources"), let s = try? String(contentsOf: u) else {
            fatalError("enhance_system.md missing from the NotepadCore bundle")
        }
        return s.trimmingCharacters(in: .whitespacesAndNewlines)
    }
}

public enum Templates {
    /// Display order in the template picker.
    public static let order = ["general", "one_on_one", "standup", "team_sync", "project_kickoff", "brainstorm",
                               "retrospective", "customer_discovery", "sales_call", "customer_checkin", "investor_pitch", "hiring_interview",
                               "board_meeting", "coffee_chat", "lecture", "seminar", "interview_podcast", "appointment"]

    public static let all: [NoteTemplate] = {
        let decoder = JSONDecoder()
        let loaded = order.compactMap { id -> NoteTemplate? in
            guard let u = Resources.url(id, "json", "Resources/templates"), let d = try? Data(contentsOf: u) else { return nil }
            return try? decoder.decode(NoteTemplate.self, from: d)
        }
        return loaded
    }()

    public static func template(_ id: String?) -> NoteTemplate {
        all.first { $0.id == id } ?? all.first { $0.id == "general" } ?? all[0]
    }

    /// Seconds of transcript that auto-select looks at.
    public static let transcriptStartSeconds = 180.0

    /// Whole-word (or phrase) match allowing a plural "s". Same rule as `has_hint` in prompt-lab/templates.py.
    static func hasHint(_ text: String, _ hint: String) -> Bool {
        let isWordChar: (Character) -> Bool = { $0.isLetter || $0.isNumber }
        var from = text.startIndex
        while from < text.endIndex, let r = text.range(of: hint, range: from..<text.endIndex) {
            let beforeOK = r.lowerBound == text.startIndex || !isWordChar(text[text.index(before: r.lowerBound)])
            var end = r.upperBound
            if end < text.endIndex && text[end] == "s" { end = text.index(after: end) }
            let afterOK = end == text.endIndex || !isWordChar(text[end])
            if beforeOK && afterOK { return true }
            from = text.index(after: r.lowerBound)
        }
        return false
    }

    /// Picks a template from the meeting title and the first few minutes of transcript.
    /// Same rules as `auto_select` in prompt-lab/templates.py (shared cases: prompt-lab/tests/autoselect_vectors.json):
    /// each matched hint scores its word count, title matches count 3x, a score of 2+ is needed,
    /// ties go to the alphabetically first id, and "general" if nothing matches.
    public static func autoSelect(title: String, transcriptStart: String = "") -> String {
        let t = title.lowercased(), x = transcriptStart.lowercased()
        var best = "general"
        var bestScore = 0
        for tpl in all.sorted(by: { $0.id < $1.id }) where tpl.id != "general" {
            var score = 0
            for raw in tpl.autoSelectHints {
                let h = raw.lowercased()
                let w = h.split(separator: " ").count
                if hasHint(t, h) { score += 3 * w }
                if hasHint(x, h) { score += w }
            }
            if score > bestScore { best = tpl.id; bestScore = score }
        }
        return bestScore >= 2 ? best : "general"
    }

    /// The text of the first few minutes (or first 40 lines if there are no timestamps).
    public static func transcriptStart(_ segments: [Segment]) -> String {
        segments.enumerated().filter { i, s in s.start.map { $0 < transcriptStartSeconds } ?? (i < 40) }
            .map { $0.element.text }.joined(separator: " ")
    }

    static func escape(_ s: String) -> String {
        s.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;").replacingOccurrences(of: "\"", with: "&quot;")
    }

    /// Same rendering as `prompt-lab/templates.py`.
    public static func render(_ t: NoteTemplate) -> String {
        var lines = ["<template name=\"\(escape(t.name))\">", "<purpose>\(escape(t.purpose))</purpose>"]
        for s in t.sections { lines.append("<section title=\"\(escape(s.title))\">\(escape(s.guidance))</section>") }
        lines.append("</template>")
        return lines.joined(separator: "\n")
    }
}
