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
    public static let order = ["general", "one_on_one", "standup", "team_sync", "customer_discovery",
                               "sales_call", "hiring_interview", "lecture"]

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

    /// Picks a template from words in the meeting title ("general" if nothing matches).
    public static func autoSelect(title: String) -> String {
        let t = title.lowercased()
        var best = "general"
        var bestHits = 0
        for tpl in all where tpl.id != "general" {
            let hits = tpl.autoSelectHints.filter { t.contains($0) }.count
            if hits > bestHits { best = tpl.id; bestHits = hits }
        }
        return best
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
