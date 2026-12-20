import Foundation

/// Markdown export (with YAML front matter) — works for Obsidian, Claude Desktop/Code, any editor.
public enum Export {
    public static func filename(for m: Meeting) -> String {
        let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "yyyy-MM-dd HHmm"
        let safe = m.title.components(separatedBy: CharacterSet(charactersIn: "/\\:?%*|\"<>\n")).joined(separator: "-")
            .trimmingCharacters(in: .whitespaces)
        return "\(f.string(from: m.startedAt)) \(safe.isEmpty ? "Meeting" : String(safe.prefix(60)))"
    }

    static func yaml(_ s: String) -> String { "\"" + s.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"") + "\"" }

    public static func markdown(meeting m: Meeting, folders: [String], notes: String, enhanced: EnhancedNote?,
                                segments: [Segment], includeTranscript: Bool = true) -> String {
        let iso = ISO8601DateFormatter()
        var out = ["---", "title: \(yaml(m.title))", "date: \(iso.string(from: m.startedAt))"]
        if let d = m.duration { out.append("duration_minutes: \(Int((d / 60).rounded()))") }
        if !folders.isEmpty { out.append("folders: [" + folders.map(yaml).joined(separator: ", ") + "]") }
        if let e = enhanced { out.append("template: \(e.templateID)"); out.append("ai_engine: \(e.engine.rawValue)") }
        if let a = m.audioPath { out.append("audio: \(yaml(a))") }
        out += ["---", "", "# \(m.title)", ""]
        if let e = enhanced {
            out.append(PostProcess.markdown(e.lines, segments: segments, tagged: false, chips: true))
        }
        let trimmed = notes.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty { out += ["## My notes", "", trimmed, ""] }
        if includeTranscript && !segments.isEmpty {
            out += ["## Transcript", ""]
            out += segments.map { s in "**[\(s.timestamp)]\(s.speaker.map { " \($0)" } ?? "")** \(s.text)" + "  " }
        }
        return out.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines) + "\n"
    }
}
