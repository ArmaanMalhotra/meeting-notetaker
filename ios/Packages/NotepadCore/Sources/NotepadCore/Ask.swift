import Foundation

/// "Ask" across your meetings: keyword retrieval (FTS-style scoring) → top passages within a budget →
/// answer with [n] citations → invented citation numbers removed. Modelled on Yogurt's LocalAsk.
public enum Ask {
    public struct Passage: Equatable {
        public var number: Int
        public var meetingID: String
        public var meetingTitle: String
        public var date: Date
        public var segmentIdx: Int?     // nil when the passage comes from notes
        public var start: Double?
        public var text: String

        public init(number: Int, meetingID: String, meetingTitle: String, date: Date, segmentIdx: Int? = nil, start: Double? = nil, text: String) {
            self.number = number; self.meetingID = meetingID; self.meetingTitle = meetingTitle; self.date = date
            self.segmentIdx = segmentIdx; self.start = start; self.text = text
        }
    }

    public struct Answer: Equatable {
        public var text: String
        public var sources: [Passage]
    }

    static let stop: Set<String> = Set("""
    a an the and or of to in on for with at by is are was were be it this that as from we i you they he she our what who when where why how did do does about any all my me us our there their them have has had will would should could can
    """.split(whereSeparator: { $0 == " " || $0 == "\n" }).map(String.init))

    static func terms(_ question: String) -> [String] {
        question.lowercased().split(whereSeparator: { !($0.isLetter || $0.isNumber) }).map(String.init)
            .filter { !stop.contains($0) && $0.count > 1 }
            .map { $0.count > 4 && $0.hasSuffix("s") ? String($0.dropLast()) : $0 }   // crude plural stemming
    }

    struct Candidate { var meeting: Meeting; var segmentIdx: Int?; var start: Double?; var text: String }

    /// Score passages from the given meetings and keep the best within `budgetChars`.
    public static func retrieve(question: String, store: Store, meetings: [Meeting], budgetChars: Int = 14000, maxPassages: Int = 14) throws -> [Passage] {
        let ts = terms(question)
        var candidates: [Candidate] = []
        for m in meetings {
            if let e = try store.latestEnhanced(m.id) {
                let body = e.lines.filter { $0.kind != .blank }.map { $0.body }.joined(separator: "\n")
                for piece in split(body, size: 1000) { candidates.append(Candidate(meeting: m, segmentIdx: nil, start: nil, text: piece)) }
            }
            let notes = try store.userNotes(m.id)
            if !notes.isEmpty { candidates.append(Candidate(meeting: m, segmentIdx: nil, start: nil, text: "Your notes: " + notes)) }
            // transcript windows of ~1000 chars, keeping the first segment's time for the citation
            var buf = ""; var firstIdx: Int?; var firstStart: Double?
            for s in try store.segments(m.id) {
                if firstIdx == nil { firstIdx = s.idx; firstStart = s.start }
                buf += (s.speaker.map { "\($0): " } ?? "") + s.text + "\n"
                if buf.count >= 1000 {
                    candidates.append(Candidate(meeting: m, segmentIdx: firstIdx, start: firstStart, text: buf)); buf = ""; firstIdx = nil
                }
            }
            if !buf.isEmpty { candidates.append(Candidate(meeting: m, segmentIdx: firstIdx, start: firstStart, text: buf)) }
        }
        let scored = candidates.map { c -> (Candidate, Double) in
            let lower = c.text.lowercased()
            var score = 0.0
            for t in ts where lower.contains(t) { score += 1 + Double(lower.components(separatedBy: t).count - 2) * 0.1 }
            if c.segmentIdx == nil { score *= 1.2 }   // notes are denser than transcript
            return (c, score)
        }
        // With no matching words (e.g. "summarize my week"), fall back to the newest notes.
        let ranked = ts.isEmpty || scored.allSatisfy({ $0.1 == 0 })
            ? scored.filter { $0.0.segmentIdx == nil }
            : scored.filter { $0.1 > 0 }.sorted { $0.1 > $1.1 }
        var out: [Passage] = []
        var used = 0
        for (c, _) in ranked {
            if out.count >= maxPassages || used + c.text.count > budgetChars { continue }
            used += c.text.count
            out.append(Passage(number: out.count + 1, meetingID: c.meeting.id, meetingTitle: c.meeting.title,
                               date: c.meeting.startedAt, segmentIdx: c.segmentIdx, start: c.start, text: c.text))
        }
        return out
    }

    static func split(_ text: String, size: Int) -> [String] {
        var out: [String] = []; var cur = ""
        for line in text.components(separatedBy: "\n") {
            if cur.count + line.count > size && !cur.isEmpty { out.append(cur); cur = "" }
            cur += line + "\n"
        }
        if !cur.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { out.append(cur) }
        return out
    }

    public static let instructions = """
    You answer questions about the person's own meetings, using only the numbered sources given. After each fact, put the number of the source it came from in square brackets, like [2]. Use only the numbers given. If the sources don't contain the answer, say you couldn't find it in their notes. Be brief and specific.
    """

    public static func prompt(question: String, passages: [Passage], today: Date = Date()) -> String {
        let f = DateFormatter(); f.dateStyle = .medium
        let src = passages.map { p in
            let when = p.start.map { " at \(Timestamp.short($0)) into the meeting" } ?? " (notes)"
            return "[\(p.number)] \(p.meetingTitle) — \(f.string(from: p.date))\(when)\n\(p.text)"
        }.joined(separator: "\n\n")
        return "Today is \(f.string(from: today)).\n<sources>\n\(src)\n</sources>\nQuestion: \(question)"
    }

    /// Drops citation numbers that don't exist and renumbers the rest in order of first use.
    public static func renumber(_ text: String, passages: [Passage]) -> Answer {
        let re = try! NSRegularExpression(pattern: "\\[(\\d+)\\]")
        let ns = text as NSString
        var mapping: [Int: Int] = [:]
        var used: [Passage] = []
        var result = ""
        var last = 0
        for m in re.matches(in: text, range: NSRange(location: 0, length: ns.length)) {
            result += ns.substring(with: NSRange(location: last, length: m.range.location - last))
            let n = Int(ns.substring(with: m.range(at: 1))) ?? -1
            if let p = passages.first(where: { $0.number == n }) {
                if mapping[n] == nil { mapping[n] = used.count + 1; var q = p; q.number = used.count + 1; used.append(q) }
                result += "[\(mapping[n]!)]"
            }
            last = m.range.location + m.range.length
        }
        result += ns.substring(from: last)
        result = result.replacingOccurrences(of: " +([.,;])", with: "$1", options: .regularExpression)
        return Answer(text: result.trimmingCharacters(in: .whitespacesAndNewlines), sources: used)
    }

    public static func answer(question: String, store: Store, meetings: [Meeting], model: TextModel) async throws -> Answer {
        let passages = try retrieve(question: question, store: store, meetings: meetings,
                                    budgetChars: max(2000, model.maxPromptCharacters - 2500))
        return try await answer(question: question, passages: passages, model: model)
    }

    /// Answer from already-retrieved passages (lets the app do the database read on its own thread).
    public static func answer(question: String, passages initial: [Passage], model: TextModel) async throws -> Answer {
        var passages = initial
        if passages.isEmpty { return Answer(text: "I couldn't find anything about that in your notes.", sources: []) }
        while true {
            do {
                let out = try await model.respond(instructions: instructions, prompt: prompt(question: question, passages: passages))
                return renumber(out, passages: passages)
            } catch TextModelError.contextTooLong where passages.count > 1 {
                passages = Array(passages.prefix(passages.count / 2))
            }
        }
    }
}

/// Lets Claude serve as a `TextModel` for Ask (and anything else that needs plain text).
public struct ClaudeTextModel: TextModel {
    public var client: ClaudeClient
    public init(client: ClaudeClient) { self.client = client }
    public var maxPromptCharacters: Int { 400_000 }
    public func respond(instructions: String, prompt: String) async throws -> String {
        try await client.send(system: instructions, content: [["type": "text", "text": prompt]], maxTokens: 4000).text
    }
}
