import Foundation

/// What Enhance needs to know about the meeting (mirrors `prompt-lab/prompting.py`).
public struct MeetingContext: Equatable, Sendable {
    public var title: String?
    public var date: Date?
    public var attendees: [String]
    public var profile: UserProfile?
    public init(title: String? = nil, date: Date? = nil, attendees: [String] = [], profile: UserProfile? = nil) {
        self.title = title; self.date = date; self.attendees = attendees; self.profile = profile
    }

    /// "yyyy-MM-dd" in local time, for PostProcess's resolved-date check.
    public var isoDate: String? {
        guard let d = date else { return nil }
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f.string(from: d)
    }

    public var dateString: String? {
        guard let d = date else { return nil }
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd (EEEE)"
        return f.string(from: d)
    }
}

/// An on-device or other text model behind one protocol (Apple Foundation Models in the app, fakes in tests).
public protocol TextModel {
    /// Rough characters that fit in one prompt (Apple's on-device model ≈ 4K tokens ≈ 12K chars incl. output).
    var maxPromptCharacters: Int { get }
    func respond(instructions: String, prompt: String) async throws -> String
}

public enum TextModelError: Error, Equatable { case contextTooLong, unavailable(String) }

public enum EnhancePrompt {
    public static let finalInstruction = "Write the notes now, using the template above. Before you write each [ai] line, find the transcript segment that supports it."

    public static func contextBlock(_ c: MeetingContext) -> String {
        var rows: [String] = []
        if let t = c.title, !t.isEmpty { rows.append("Title: \(t)") }
        if let d = c.dateString { rows.append("Date: \(d)") }
        if !c.attendees.isEmpty { rows.append("Attendees: " + c.attendees.joined(separator: ", ")) }
        if let p = c.profile, !p.isEmpty {
            let who = [("name", p.name), ("role", p.role), ("company", p.company)].filter { !$0.1.isEmpty }
                .map { "\($0.0): \($0.1)" }.joined(separator: ", ")
            rows.append("The user: \(who)")
        }
        return "<meeting_context>\n" + Templates.escape(rows.isEmpty ? "Unknown" : rows.joined(separator: "\n")) + "\n</meeting_context>"
    }

    /// The user-turn content for Claude: transcript document (citations on, cached) + context/notes/template.
    public static func claudeContent(segments: [Segment], notes: String, template: NoteTemplate, context: MeetingContext) -> [[String: Any]] {
        let doc: [String: Any] = [
            "type": "document",
            "source": ["type": "content", "content": segments.map { ["type": "text", "text": $0.blockText] }] as [String: Any],
            "title": "Meeting transcript",
            "citations": ["enabled": true],
            "cache_control": ["type": "ephemeral"],
        ]
        let trimmed = notes.trimmingCharacters(in: .whitespacesAndNewlines)
        let tail = [
            contextBlock(context),
            "<user_notes>\n" + (trimmed.isEmpty ? "(The user wrote no notes.)" : Templates.escape(trimmed)) + "\n</user_notes>",
            Templates.render(template),
            finalInstruction,
        ].joined(separator: "\n\n")
        return [doc, ["type": "text", "text": tail]]
    }
}

public struct EnhanceResult {
    public var lines: [NoteLine]
    public var stats: PostProcess.Stats
    public var model: String
}

/// Enhance with Claude (best quality; needs the user's API key).
public struct ClaudeEnhancer {
    public var client: ClaudeClient
    public init(client: ClaudeClient) { self.client = client }

    public func enhance(segments: [Segment], notes: String, template: NoteTemplate, context: MeetingContext) async throws -> EnhanceResult {
        let content = EnhancePrompt.claudeContent(segments: segments, notes: notes, template: template, context: context)
        let resp = try await client.send(system: Resources.enhanceSystemPrompt, content: content)
        let raw = PostProcess.lines(from: resp.blocks)
        let r = PostProcess.reconcile(raw, userNotes: notes, haveCitations: true, transcript: PostProcess.transcriptText(segments),
                                     meetingDate: context.isoDate)
        return EnhanceResult(lines: r.lines, stats: r.stats, model: resp.model.isEmpty ? client.model : resp.model)
    }
}

/// Enhance with a small on-device model: map (facts per chunk, with timestamps) → reduce (notes).
/// Citations come from the `[HH:MM:SS]` timestamps the model copies; tags are recomputed deterministically.
public struct MapReduceEnhancer {
    public var model: TextModel
    public init(model: TextModel) { self.model = model }

    static let mapInstructions = "You extract facts from part of a meeting transcript. You only use what is in the text you are given."
    static let reduceInstructions = "You write clear, accurate meeting notes. You only use the facts and notes you are given."

    /// Splits transcript lines into chunks of at most `limit` characters, cutting only between lines.
    public static func chunk(_ lines: [String], limit: Int) -> [[String]] {
        var chunks: [[String]] = []
        var current: [String] = []
        var size = 0
        for var line in lines {
            if line.count > limit { line = String(line.prefix(limit)) }
            if size + line.count + 1 > limit && !current.isEmpty {
                chunks.append(current); current = []; size = 0
            }
            current.append(line); size += line.count + 1
        }
        if !current.isEmpty { chunks.append(current) }
        return chunks
    }

    func mapPrompt(_ chunk: [String]) -> String {
        """
        <transcript_part>
        \(chunk.joined(separator: "\n"))
        </transcript_part>
        List the decisions, commitments (who will do what, by when), numbers, names, risks and open questions in this part.
        One per line, as: [HH:MM:SS] fact — copy the timestamp of the line that supports it. Copy names and figures exactly; keep guesses marked as guesses. Skip small talk. At most 12 lines. If nothing matters, write: none
        """
    }

    func reducePrompt(facts: String, notes: String, template: NoteTemplate, context: MeetingContext) -> String {
        let trimmed = notes.trimmingCharacters(in: .whitespacesAndNewlines)
        let sections = template.sections.map { "## \($0.title) — \($0.guidance)" }.joined(separator: "\n")
        return """
        \(EnhancePrompt.contextBlock(context))
        <facts>
        \(facts)
        </facts>
        <user_notes>
        \(trimmed.isEmpty ? "(none)" : trimmed)
        </user_notes>
        Write meeting notes for the user from these facts. Their notes show what they care about: keep every line they wrote, in their words, and put related facts under it.
        Use these sections in order, as "## " headings with exactly these titles:
        \(sections)
        Rules: Markdown bullets only. Each bullet is one short, specific point; end it with the [HH:MM:SS] timestamp of its fact. Never invent names, numbers or dates. If a section has nothing, write "- Nothing noted." No introduction or summary.
        """
    }

    public func enhance(segments: [Segment], notes: String, template: NoteTemplate, context: MeetingContext) async throws -> EnhanceResult {
        let limit = max(2000, model.maxPromptCharacters - 1500)
        var pending = MapReduceEnhancer.chunk(segments.map { $0.blockText }, limit: limit)
        var facts: [String] = []
        while !pending.isEmpty {
            let c = pending.removeFirst()
            do {
                let out = try await model.respond(instructions: MapReduceEnhancer.mapInstructions, prompt: mapPrompt(c))
                facts += out.components(separatedBy: .newlines).map { $0.trimmingCharacters(in: .whitespaces) }
                    .filter { !$0.isEmpty && $0.lowercased() != "none" }
            } catch TextModelError.contextTooLong where c.count > 1 {
                pending.insert(contentsOf: [Array(c[..<(c.count / 2)]), Array(c[(c.count / 2)...])], at: 0)
            }
        }
        // Keep the fact list within budget for the reduce step (drop from the end; earlier = more context).
        var factText = facts.joined(separator: "\n")
        while factText.count > limit, !facts.isEmpty { facts.removeLast(); factText = facts.joined(separator: "\n") }

        let out = try await model.respond(instructions: MapReduceEnhancer.reduceInstructions,
                                          prompt: reducePrompt(facts: factText, notes: notes, template: template, context: context))
        let raw = MapReduceEnhancer.citeTimestamps(out, segments: segments)
        let r = PostProcess.reconcile(raw, userNotes: notes, haveCitations: false, transcript: PostProcess.transcriptText(segments),
                                     meetingDate: context.isoDate)
        return EnhanceResult(lines: r.lines, stats: r.stats, model: "apple-on-device")
    }

    /// Turns "[00:12:34]" markers into citations (nearest segment at or before that time) and strips them.
    static func citeTimestamps(_ text: String, segments: [Segment]) -> [PostProcess.RawLine] {
        let pattern = try! NSRegularExpression(pattern: "\\[(\\d{1,2}):(\\d{2}):(\\d{2})\\]")
        return text.components(separatedBy: .newlines).map { line in
            let ns = line as NSString
            var cites = Set<Int>()
            for m in pattern.matches(in: line, range: NSRange(location: 0, length: ns.length)) {
                let h = Double(ns.substring(with: m.range(at: 1))) ?? 0
                let mi = Double(ns.substring(with: m.range(at: 2))) ?? 0
                let s = Double(ns.substring(with: m.range(at: 3))) ?? 0
                let t = h * 3600 + mi * 60 + s
                if let seg = segments.last(where: { ($0.start ?? -1) <= t + 0.5 }) { cites.insert(seg.idx) }
            }
            let stripped = pattern.stringByReplacingMatches(in: line, range: NSRange(location: 0, length: ns.length), withTemplate: "")
                .replacingOccurrences(of: "\\s+$", with: "", options: .regularExpression)
            return PostProcess.RawLine(stripped, cites)
        }
    }
}
