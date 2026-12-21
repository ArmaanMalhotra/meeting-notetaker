import Foundation

/// Action items pulled out of a meeting's enhanced notes (or, before Enhance, the user's own "- [ ] …" /
/// "TODO: …" lines). Deterministic, no AI. Port of web/js/actions.js; both are checked against the shared
/// vectors in web/tests/actions_vectors.json (CoreChecks + the web tests). Change them together.
public enum ActionItems {
    public struct Parsed: Equatable, Sendable {
        public var text: String
        public var owner: String?
        public var due: String?
        public init(text: String, owner: String? = nil, due: String? = nil) { self.text = text; self.owner = owner; self.due = due }
    }

    public struct Item: Equatable, Sendable, Identifiable {
        /// "<meetingID>:<hash>": stable across reloads, so a "done" tick can be stored by id (same as the web).
        public var id: String
        public var text: String
        public var owner: String?
        public var due: String?
        public var source: String      // "ai" or "noted"
        public var citations: [Int]    // transcript segment indices
    }

    /// One line of notes, in the same shape as the web demo's (heading bodies include their "#"s).
    public struct Line: Sendable {
        public var kind: String        // heading | noted | ai | blank
        public var body: String
        public var indented: Bool
        public var citations: [Int]
        public init(kind: String, body: String, indented: Bool = false, citations: [Int] = []) {
            self.kind = kind; self.body = body; self.indented = indented; self.citations = citations
        }
    }

    // MARK: patterns (same as actions.js)

    static func re(_ p: String, caseInsensitive: Bool = true) -> NSRegularExpression {
        try! NSRegularExpression(pattern: p, options: caseInsensitive ? [.caseInsensitive] : [])
    }
    static let section = re("^(?:.*?(?:&|\\band)\\s+)?(action items?|next steps?|commitments?|follow[- ]?ups?|to-?dos?|tasks?|changes we'?ll make)\\b")
    static let noOwner = re("^(owner unclear|unclear|unassigned|tbd|tbc|\\?+|someone|nobody|n/a|none)$")
    static let nothing = re("^(none|nothing(?: noted)?|no action items?(?: noted)?|n/a|—|-)\\.?$")
    static let days = "(?:mon|tues|wednes|thurs|fri|satur|sun)day"
    static let months = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?"
    static let dueWords = "(?:today|tonight|tomorrow|eod|eow|end of (?:the )?(?:day|week|month|quarter)|next week|this week|next month|\(days)|(?:next |this )\(days)|\(months) \\d{1,2}(?:st|nd|rd|th)?|\\d{1,2} \(months)|\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?|\\d{4}-\\d{2}-\\d{2}|q[1-4])"
    static let dueParen = re("\\s*\\((?:by |due |before )?([^()]{2,40})\\)\\s*\\.?$")
    static let dueTail = re("\\s*[,—–-]?\\s*\\b(?:by|due|before)\\s+(\(dueWords))\\.?$")
    static let dueWhole = re("^\(dueWords)$")
    static let asapLike = re("^(asap|next meeting)$")
    static let ownerSplit = re("^([^:]{1,40}?)\\s*(?::|—|–)\\s+(.+)$", caseInsensitive: false)
    static let notAName = re("^(decision|note|update|question|risk|context|status|re)$")
    static let startsUpper = re("^[\\p{Lu}@]", caseInsensitive: false)
    static let checkbox = re("^\\[[ xX]\\]\\s*", caseInsensitive: false)
    static let todoPrefix = re("^(todo|to-do|action( item)?)\\s*[:\\-–]\\s*")
    static let ownerOnly = re("^([^:]{1,40}):\\s*$", caseInsensitive: false)
    static let noteTask = re("^\\s*(?:[-*•]\\s*)?(\\[ \\]\\s*.+|(?:todo|to-do|action(?: item)?)\\s*[:\\-–]\\s*.+)$")
    static let bold = re("\\*\\*(.+?)\\*\\*", caseInsensitive: false)
    static let italic = re("(^|\\s)\\*(.+?)\\*", caseInsensitive: false)
    static let nonWord = re("[^\\p{L}\\p{N}]+", caseInsensitive: false)
    static let trailingPunct = re("[\\s.;,]+$", caseInsensitive: false)

    static func ns(_ s: String) -> NSRange { NSRange(s.startIndex..., in: s) }
    static func test(_ r: NSRegularExpression, _ s: String) -> Bool { r.firstMatch(in: s, range: ns(s)) != nil }
    static func replace(_ r: NSRegularExpression, _ s: String, _ t: String) -> String { r.stringByReplacingMatches(in: s, range: ns(s), withTemplate: t) }
    static func group(_ m: NSTextCheckingResult, _ i: Int, _ s: String) -> String? {
        guard let r = Range(m.range(at: i), in: s) else { return nil }
        return String(s[r])
    }
    static func trim(_ s: String) -> String { s.trimmingCharacters(in: .whitespacesAndNewlines) }

    static func stripMarkdown(_ s: String) -> String {
        trim(replace(italic, replace(bold, s, "$1"), "$1$2").replacingOccurrences(of: "`", with: ""))
    }

    /// Lower case, Markdown and punctuation removed: the key used to spot duplicates and build ids.
    public static func normalise(_ s: String) -> String {
        trim(replace(nonWord, stripMarkdown(s).lowercased(), " "))
    }

    /// FNV-1a over UTF-16 code units, base 36: identical to the web demo, so ids match across platforms.
    static func hash(_ s: String) -> String {
        var h: UInt32 = 0x811c9dc5
        for u in s.utf16 { h ^= UInt32(u); h = h &* 0x01000193 }
        return String(h, radix: 36)
    }

    // MARK: parse

    /// Split "Priya: send the deck (by Friday)" into owner / task / due. "Owner unclear" → no owner.
    public static func parse(_ raw: String) -> Parsed {
        var text = trim(replace(todoPrefix, replace(checkbox, stripMarkdown(raw), ""), ""))
        var owner: String? = nil, due: String? = nil
        if let m = ownerSplit.firstMatch(in: text, range: ns(text)), let w = group(m, 1, text), let rest = group(m, 2, text) {
            let who = trim(w)
            let words = who.split(whereSeparator: { $0.isWhitespace })
            if test(noOwner, who) { text = rest }
            else if words.count <= 4, who.rangeOfCharacter(from: CharacterSet(charactersIn: ".?!")) == nil,
                    test(startsUpper, who), !test(notAName, who) { owner = who; text = rest }
        }
        var tookParen = false
        if let p = dueParen.firstMatch(in: text, range: ns(text)), let innerRaw = group(p, 1, text), let whole = Range(p.range, in: text) {
            let inner = trim(innerRaw)
            if test(dueWhole, inner) || innerRaw.rangeOfCharacter(from: .decimalDigits) != nil || test(asapLike, inner) {
                due = inner; text = trim(String(text[..<whole.lowerBound])); tookParen = true
            }
        }
        if !tookParen, let t = dueTail.firstMatch(in: text, range: ns(text)), let d = group(t, 1, text), let whole = Range(t.range, in: text) {
            due = trim(d); text = trim(String(text[..<whole.lowerBound]))
        }
        return Parsed(text: replace(trailingPunct, text, ""), owner: owner, due: due)
    }

    // MARK: extract

    static func headingLevel(_ body: String) -> Int { let n = body.prefix(while: { $0 == "#" }).count; return n == 0 ? 2 : n }
    static func headingText(_ body: String) -> String { stripMarkdown(String(body.drop(while: { $0 == "#" })).trimmingCharacters(in: .whitespaces)) }

    /// Action items in one meeting: items under "Action items" / "Next steps" / … headings of the enhanced
    /// notes (with "- Priya:" + indented tasks), or, if there are no enhanced notes, the user's checkboxes/TODOs.
    public static func extract(lines: [Line], notes: String, segmentCount: Int, meetingID: String) -> [Item] {
        var out: [Item] = []
        var seen = Set<String>()
        func add(_ raw: String, _ citations: [Int], _ source: String, _ ownerHint: String? = nil) {
            var item = parse(raw)
            if item.text.isEmpty || test(nothing, item.text) { return }
            if item.owner == nil, let hint = ownerHint { item.owner = hint }
            let key = normalise(item.text)
            if key.isEmpty || seen.contains(key) { return }
            seen.insert(key)
            out.append(Item(id: "\(meetingID):\(hash(key))", text: item.text, owner: item.owner, due: item.due, source: source,
                            citations: citations.filter { $0 >= 0 && $0 < segmentCount }))
        }

        if !lines.isEmpty {
            var inSection = 0              // heading level of the current action section; 0 = not in one
            var parentOwner: String? = nil // "- Priya:" followed by indented tasks
            for l in lines {
                if l.kind == "heading" {
                    let lvl = headingLevel(l.body)
                    if test(section, headingText(l.body)) { inSection = lvl; parentOwner = nil }
                    else if inSection > 0 && lvl <= inSection { inSection = 0 }
                    continue
                }
                if inSection == 0 || l.kind == "blank" { continue }
                let body = trim(l.body)
                if !l.indented {
                    let plain = stripMarkdown(body)
                    if let m = ownerOnly.firstMatch(in: plain, range: ns(plain)), let who = group(m, 1, plain) {
                        let w = trim(who)
                        parentOwner = test(noOwner, w) ? nil : w
                        continue
                    }
                    parentOwner = nil
                    add(body, l.citations, l.kind)
                } else if let p = parentOwner {
                    add(body, l.citations, l.kind, p)
                }
            }
        } else {
            for line in notes.components(separatedBy: "\n") {
                if let m = noteTask.firstMatch(in: line, range: ns(line)), let task = group(m, 1, line) { add(task, [], "noted") }
            }
        }
        return out
    }

    /// Convenience for the app's stored notes.
    public static func extract(noteLines: [NoteLine], notes: String, segmentCount: Int, meetingID: String) -> [Item] {
        let lines = noteLines.map { l in
            Line(kind: l.kind.rawValue, body: l.body, indented: l.kind != .heading && l.level > 0, citations: l.citations)
        }
        return extract(lines: lines, notes: notes, segmentCount: segmentCount, meetingID: meetingID)
    }
}
