import Foundation
import NotepadCore

// A tiny test runner: Command Line Tools ship no XCTest, so `swift run core-checks` runs these and
// exits non-zero on failure (CI runs the same command).

var failures = 0
var passed = 0
var currentTest = ""

func check(_ cond: @autoclosure () -> Bool, _ msg: @autoclosure () -> String = "", file: StaticString = #file, line: UInt = #line) {
    if cond() { passed += 1 } else { failures += 1; print("  ✗ [\(currentTest)] line \(line): \(msg())") }
}
func equal<T: Equatable>(_ a: T, _ b: T, _ msg: String = "", line: UInt = #line) {
    check(a == b, "\(msg) expected \(b), got \(a)", line: line)
}
func test(_ name: String, _ body: () throws -> Void) {
    currentTest = name
    do { try body() } catch { failures += 1; print("  ✗ [\(name)] threw \(error)") }
}
func asyncTest(_ name: String, _ body: @escaping () async throws -> Void) {
    currentTest = name
    let sem = DispatchSemaphore(value: 0)
    Task { do { try await body() } catch { failures += 1; print("  ✗ [\(name)] threw \(error)") }; sem.signal() }
    sem.wait()
}

let fixtures = URL(fileURLWithPath: #file).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    .appendingPathComponent("Fixtures")

// MARK: - Parity with prompt-lab/postprocess.py

struct ParityFile: Decodable {
    struct Block: Decodable { var text: String; var cited: [Int] }
    struct Case: Decodable {
        var name: String; var notes: String; var meeting_date: String?; var blocks: [Block]
        var expected_markdown: String; var expected_user_lines: [String]; var expected_stats: [String: Int]
        var expected_flags: [[String]]
    }
    var segments: [Segment]
    var cases: [Case]
}

test("unsupported details (same cases as Python)") {
    let t = "Speaker 1: Launch moves to January 20th. Marcus will fix the crash by Friday.\nSpeaker 2: We have twelve testers and a 1.8 percent crash rate. Budget is 10K."
    equal(PostProcess.unsupportedDetails("Launch on Jan 20", transcript: t), [])
    equal(PostProcess.unsupportedDetails("Launch on Jan 23", transcript: t), ["23"])
    equal(PostProcess.unsupportedDetails("12 testers, 1.8% crash rate", transcript: t), [])
    equal(PostProcess.unsupportedDetails("Budget $15K", transcript: t), ["15"])
    equal(PostProcess.unsupportedDetails("Due Thursday", transcript: t), ["d:thursday"])
    equal(PostProcess.unsupportedDetails("Ship by March 3", transcript: t), ["3", "m:mar"])
    equal(PostProcess.unsupportedDetails("May we ship?", transcript: t), [])
    equal(PostProcess.unsupportedDetails("Budget $15K", transcript: t, notes: "budget 15K?"), [])
    equal(PostProcess.unsupportedDetails("Sam: fix crash", transcript: t, checkOwner: true), ["owner:Sam"])
    equal(PostProcess.unsupportedDetails("Marcus: fix crash (by Friday)", transcript: t, checkOwner: true), [])
    equal(PostProcess.unsupportedDetails("Sam: fix crash", transcript: t), [])
}

test("resolved dates aren't flagged (same cases as Python/JS)") {
    let t = "Speaker 2: I'll fix the Android login crash by this Friday.\nSpeaker 1: See you tomorrow."
    equal(PostProcess.unsupportedDetails("Fix crash (by Friday 18 Dec)", transcript: t, meetingDate: "2026-12-15"), [])
    equal(PostProcess.unsupportedDetails("Fix crash (by Friday, December 18th, 2026)", transcript: t, meetingDate: "2026-12-15"), [])
    equal(PostProcess.unsupportedDetails("Call on 16 Dec", transcript: t, meetingDate: "2026-12-15"), [])
    equal(PostProcess.unsupportedDetails("Fix crash (by Friday 18 Dec)", transcript: t), ["18", "m:dec"])
    equal(PostProcess.unsupportedDetails("Ship on 19 Dec", transcript: t, meetingDate: "2026-12-15"), ["19", "m:dec"])
    equal(PostProcess.unsupportedDetails("Fix crash (by 18)", transcript: t, meetingDate: "2026-12-15"), ["18"])
    equal(PostProcess.unsupportedDetails("Ship 18 Dec", transcript: t, meetingDate: "2026-02-30"), ["18", "m:dec"])
    equal(PostProcess.resolvedDates("see you tomorrow", meetingDate: "2026-12-31").map { "\($0.day) \($0.month) \($0.year)" },
          ["31 m:dec 2026", "1 m:jan 2027"])
    check(PostProcess.detailTokens("by 18 Dec").contains("m:dec"), "month abbreviation after a number")
}

struct ActionVectors: Decodable {
    struct P: Decodable { var raw: String; var expected: E }
    struct E: Decodable { var text: String; var owner: String?; var due: String? }
    struct L: Decodable { var kind: String; var body: String; var indent: Bool; var citations: [Int] }
    struct X: Decodable { var text: String; var owner: String?; var due: String?; var source: String; var citations: [Int]; var id: String }
    struct C: Decodable { var name: String; var segment_count: Int; var notes: String; var lines: [L]; var expected: [X] }
    var parse: [P]
    var extract: [C]
}

test("action items match the web demo (shared vectors)") {
    let root = fixtures.deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    let v = try JSONDecoder().decode(ActionVectors.self, from: Data(contentsOf: root.appendingPathComponent("web/tests/actions_vectors.json")))
    check(v.parse.count >= 5 && v.extract.count >= 2, "need action vectors")
    for c in v.parse {
        let p = ActionItems.parse(c.raw)
        equal([p.text, p.owner ?? "nil", p.due ?? "nil"], [c.expected.text, c.expected.owner ?? "nil", c.expected.due ?? "nil"], "parse: \(c.raw)")
    }
    for c in v.extract {
        let lines = c.lines.map { ActionItems.Line(kind: $0.kind, body: $0.body, indented: $0.indent, citations: $0.citations) }
        let got = ActionItems.extract(lines: lines, notes: c.notes, segmentCount: c.segment_count, meetingID: "m1")
        equal(got.map { "\($0.id)|\($0.text)|\($0.owner ?? "nil")|\($0.due ?? "nil")|\($0.source)|\($0.citations)" },
              c.expected.map { "\($0.id)|\($0.text)|\($0.owner ?? "nil")|\($0.due ?? "nil")|\($0.source)|\($0.citations)" },
              "extract: \(c.name)")
    }
    // The app's stored NoteLine shape converts the same way (indent level > 0 = nested task).
    let stored = [NoteLine(id: 0, kind: .heading, body: "## Action items", level: 2),
                  NoteLine(id: 1, kind: .ai, body: "Dana:", bullet: true),
                  NoteLine(id: 2, kind: .ai, body: "send screens", level: 1, bullet: true, citations: [0])]
    equal(ActionItems.extract(noteLines: stored, notes: "", segmentCount: 1, meetingID: "m").map { $0.owner ?? "nil" }, ["Dana"], "NoteLine conversion")
}

test("parity with Python post-processing") {
    let data = try Data(contentsOf: fixtures.appendingPathComponent("parity.json"))
    let p = try JSONDecoder().decode(ParityFile.self, from: data)
    check(p.cases.count >= 3, "need parity cases")
    for c in p.cases {
        let blocks = c.blocks.map { PostProcess.TextBlock(text: $0.text, citedSegments: Set($0.cited)) }
        let r = PostProcess.reconcile(PostProcess.lines(from: blocks), userNotes: c.notes,
                                      transcript: PostProcess.transcriptText(p.segments), meetingDate: c.meeting_date)
        equal(r.lines.map { $0.flags }, c.expected_flags, "\(c.name) flags")
        equal(PostProcess.userNoteLines(c.notes), c.expected_user_lines, "\(c.name) user lines")
        let md = PostProcess.markdown(r.lines, segments: p.segments)
        if md != c.expected_markdown { print("--- \(c.name) Swift:\n\(md)--- Python:\n\(c.expected_markdown)") }
        equal(md, c.expected_markdown, "\(c.name) markdown")
        let s = r.stats
        let got: [String: Int] = ["user_lines": s.userLines, "user_lines_preserved": s.userLinesPreserved,
                                  "user_lines_restored": s.userLinesRestored, "noted_lines": s.notedLines, "ai_lines": s.aiLines,
                                  "ai_uncited": s.aiUncited, "ai_unsupported": s.aiUnsupported, "retagged_ai_to_noted": s.retaggedAIToNoted,
                                  "retagged_noted_to_ai": s.retaggedNotedToAI]
        equal(got, c.expected_stats, "\(c.name) stats")
    }
}

test("tokens and coverage") {
    equal(PostProcess.tokens("The budget is $10K!"), ["budget", "10k"])
    check(PostProcess.coverage(userLine: "budget 10K", outLine: "Budget: $10K approved") == 1.0)
    check(PostProcess.coverage(userLine: "crash rate", outLine: "nothing related") == 0)
}

// MARK: - Templates & prompt

test("templates load from bundle") {
    equal(Templates.all.count, 18, "template count")
    equal(Templates.autoSelect(title: "Daily standup"), "standup")
    equal(Templates.transcriptStart([Segment(idx: 0, start: 10, end: nil, speaker: nil, text: "a"),
                                     Segment(idx: 1, start: 200, end: nil, speaker: nil, text: "b")]), "a")
    check(Resources.enhanceSystemPrompt.contains("senior note-taker"), "system prompt loaded")
    check(Templates.render(Templates.template("team_sync")).contains("<section title=\"Status by project\">"))
}

test("templates match prompt-lab (single source of truth)") {
    let lab = fixtures.deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        .deletingLastPathComponent().appendingPathComponent("prompt-lab")
    if FileManager.default.fileExists(atPath: lab.path) {
        let a = try String(contentsOf: lab.appendingPathComponent("prompts/enhance_system.md")).trimmingCharacters(in: .whitespacesAndNewlines)
        equal(Resources.enhanceSystemPrompt, a, "enhance_system.md out of sync — run ios/scripts/sync-prompts.sh")
        let labIDs = try FileManager.default.contentsOfDirectory(atPath: lab.appendingPathComponent("templates").path)
            .filter { $0.hasSuffix(".json") }.map { String($0.dropLast(5)) }.sorted()
        equal(Templates.order.sorted(), labIDs, "Templates.order must list every prompt-lab template")
        // Template auto-select: shared cases with Python and the web demo.
        struct Vectors: Decodable { struct Case: Decodable { let title: String; let transcript: String; let expected: String }; let cases: [Case] }
        let v = try JSONDecoder().decode(Vectors.self, from: Data(contentsOf: lab.appendingPathComponent("tests/autoselect_vectors.json")))
        check(v.cases.count >= 20, "auto-select vectors loaded")
        for c in v.cases { equal(Templates.autoSelect(title: c.title, transcriptStart: c.transcript), c.expected, "auto-select: \(c.title) / \(c.transcript.prefix(30))") }
        for t in Templates.all {
            let d = try Data(contentsOf: lab.appendingPathComponent("templates/\(t.id).json"))
            equal(try JSONDecoder().decode(NoteTemplate.self, from: d), t, "\(t.id).json out of sync — run ios/scripts/sync-prompts.sh")
        }
    }
}

test("Claude request shape") {
    let segs = [Segment(idx: 0, start: 4, end: 9, speaker: "Speaker 1", text: "Hello"),
                Segment(idx: 1, start: 9, end: nil, speaker: nil, text: "Second")]
    let content = EnhancePrompt.claudeContent(segments: segs, notes: "budget <10K>", template: Templates.template("general"),
                                              context: MeetingContext(title: "Sync", date: Date(timeIntervalSince1970: 1_797_000_000), attendees: ["Priya"]))
    let client = ClaudeClient(apiKey: "test-key")
    let req = try client.makeRequest(system: "SYS", content: content)
    equal(req.value(forHTTPHeaderField: "anthropic-version"), "2026-10-21")
    equal(req.value(forHTTPHeaderField: "anthropic-beta"), "server-side-fallback-2026-07-01")
    equal(req.value(forHTTPHeaderField: "x-api-key"), "test-key")
    let body = try JSONSerialization.jsonObject(with: req.httpBody!) as! [String: Any]
    equal(body["model"] as? String, "claude-opus-5-5")
    equal(body["fallbacks"] as? String, "default")
    check(body["temperature"] == nil, "no sampling params")
    let msg = (body["messages"] as! [[String: Any]])[0]["content"] as! [[String: Any]]
    let doc = msg[0]
    equal((doc["citations"] as? [String: Bool])?["enabled"], true)
    equal((doc["cache_control"] as? [String: String])?["type"], "ephemeral")
    let blocks = (doc["source"] as! [String: Any])["content"] as! [[String: String]]
    equal(blocks.map { $0["text"]! }, ["[00:00:04] Speaker 1: Hello", "[00:00:09] Second"])
    let tail = msg[1]["text"] as! String
    check(tail.contains("budget &lt;10K&gt;") && tail.contains("Attendees: Priya") && tail.hasSuffix(EnhancePrompt.finalInstruction))
    // Haiku: no fallback
    let h = try ClaudeClient(apiKey: "k", model: "claude-haiku-5-5").makeRequest(system: "s", content: content)
    check(h.value(forHTTPHeaderField: "anthropic-beta") == nil)
}

test("Claude response parsing") {
    let json = """
    {"model":"claude-opus-5-5","stop_reason":"end_turn","usage":{"input_tokens":10,"output_tokens":5},
     "content":[{"type":"thinking","thinking":""},
      {"type":"text","text":"- [ai] Beta at "},
      {"type":"text","text":"412 testers","citations":[{"type":"content_block_location","start_block_index":10,"end_block_index":12,"document_index":0,"cited_text":"x"}]},
      {"type":"text","text":"\\n"}]}
    """
    let r = try ClaudeClient.parse(Data(json.utf8))
    equal(r.blocks.count, 3)
    equal(r.blocks[1].citedSegments, [10, 11])
    equal(r.text, "- [ai] Beta at 412 testers\n")
    let refusal = #"{"stop_reason":"refusal","stop_details":{"category":"cyber"},"content":[]}"#
    do { _ = try ClaudeClient.parse(Data(refusal.utf8)); check(false, "refusal should throw") }
    catch let e as ClaudeClient.ClientError { equal(e, .refusal("cyber")) }
}

// MARK: - Store

test("store CRUD, folders, search, trash") {
    let s = try Store()
    var m = Meeting(title: "Launch planning sync", startedAt: Date(timeIntervalSince1970: 1_797_000_000))
    try s.save(m)
    try s.saveUserNotes("budget 10K\ncrash rate", for: m.id)
    try s.replaceSegments([Segment(idx: 0, start: 0, end: 3, speaker: "Speaker 1", text: "Finance approved fifteen thousand"),
                           Segment(idx: 1, start: 3, end: 6, speaker: "Speaker 2", text: "Kubernetes migration next week")], for: m.id)
    let f = Folder(name: "Work", recordingPermission: true)
    try s.save(f)
    try s.setFolders([f.id], for: m.id)
    equal(try s.folders().map { $0.name }, ["Work"])
    equal(try s.folderIDs(for: m.id), [f.id])
    equal(try s.meetings(folderID: f.id).map { $0.id }, [m.id])
    equal(try s.search("kubernetes").map { $0.meetingID }, [m.id], "search transcript")
    equal(try s.search("budg").map { $0.meetingID }, [m.id], "prefix search notes")
    equal(try s.search("launch sync").count, 1, "search title")
    equal(try s.search("nonexistentword").count, 0)
    equal(try s.search("\"); DROP TABLE meeting; --").count, 0, "query is sanitized")
    let e = EnhancedNote(meetingID: m.id, templateID: "general", engine: .claude, model: "x",
                         lines: [NoteLine(id: 0, kind: .ai, body: "Budget approved: $15K", citations: [0])])
    try s.save(e)
    equal(try s.latestEnhanced(m.id)?.lines.first?.citations, [0])
    equal(try s.search("approved").count, 1, "search enhanced")
    try s.renameSpeaker("Speaker 2", to: "Marcus", in: m.id)
    equal(try s.segments(m.id).map { $0.speaker ?? "" }, ["Speaker 1", "Marcus"])
    m.title = "Renamed"; try s.save(m)
    equal(try s.meeting(m.id)?.title, "Renamed")
    try s.trash(m.id)
    equal(try s.meetings().count, 0); equal(try s.meetings(trashed: true).count, 1)
    equal(try s.search("kubernetes").count, 0, "trashed hidden from search")
    try s.restore(m.id); equal(try s.meetings().count, 1)
    try s.deleteForever(m.id); equal(try s.meetings().count + (try s.meetings(trashed: true)).count, 0)
    equal(try s.segments(m.id).count, 0, "cascade delete")
}

test("store persists to disk") {
    let path = NSTemporaryDirectory() + "notepad-\(UUID().uuidString).sqlite"
    do { let s = try Store(path: path); try s.save(Meeting(title: "Persisted")) }
    let s2 = try Store(path: path)
    equal(try s2.meetings().map { $0.title }, ["Persisted"])
    try? FileManager.default.removeItem(atPath: path)
}

// MARK: - Map-reduce (on-device path) with a fake model

final class FakeModel: TextModel {
    var maxPromptCharacters: Int
    var calls: [(String, String)] = []
    var failLongerThan: Int?
    init(max: Int) { maxPromptCharacters = max }
    func respond(instructions: String, prompt: String) async throws -> String {
        if let limit = failLongerThan, prompt.count > limit { throw TextModelError.contextTooLong }
        calls.append((instructions, prompt))
        if prompt.contains("<transcript_part>") {
            return prompt.contains("fifteen thousand") ? "[00:01:33] Launch budget approved at $15K\n[00:00:32] Launch moved to Jan 20" : "none"
        }
        return "## Decisions\n- Launch moved to Jan 20 [00:00:32]\n## Action items\n- Nothing noted.\n- budget 10K: transcript says $15K [00:01:33]"
    }
}

asyncTest("map-reduce enhancer") {
    let segs = (0..<60).map { i in
        Segment(idx: i, start: Double(i) * 8, end: nil, speaker: "Speaker \(i % 3 + 1)",
                text: i == 11 ? "Finance approved fifteen thousand for the launch" : "Filler line number \(i) with some words to make it longer")
    }
    let model = FakeModel(max: 3500)
    let r = try await MapReduceEnhancer(model: model).enhance(segments: segs, notes: "budget 10K", template: Templates.template("general"),
                                                               context: MeetingContext(title: "Sync"))
    check(model.calls.count >= 3, "several map calls + reduce, got \(model.calls.count)")
    let noted = r.lines.first { $0.kind == .noted }
    check(noted?.body.contains("budget 10K") == true, "user line kept as noted")
    let launch = r.lines.first { $0.body.hasPrefix("Launch moved") }
    equal(launch?.citations, [4], "timestamp 00:00:32 → segment 4")
    check(launch?.body.contains("[00:") == false, "timestamps stripped")
    equal(r.stats.userLinesRestored, 0)
}

asyncTest("map-reduce halves chunks when context is exceeded") {
    let segs = (0..<40).map { Segment(idx: $0, start: Double($0), end: nil, speaker: nil, text: String(repeating: "word ", count: 20)) }
    let model = FakeModel(max: 4000); model.failLongerThan = 2000
    _ = try await MapReduceEnhancer(model: model).enhance(segments: segs, notes: "", template: Templates.template("general"), context: MeetingContext())
    check(model.calls.allSatisfy { $0.1.count <= 2000 }, "all accepted prompts fit")
}

test("chunker cuts between lines") {
    let chunks = MapReduceEnhancer.chunk(["aaaa", "bbbb", "cccc"], limit: 10)
    equal(chunks, [["aaaa", "bbbb"], ["cccc"]])
}

// MARK: - Ask

asyncTest("ask retrieves, cites and renumbers") {
    let s = try Store()
    let m1 = Meeting(title: "Launch sync", startedAt: Date(timeIntervalSince1970: 1_797_000_000))
    let m2 = Meeting(title: "Design review", startedAt: Date(timeIntervalSince1970: 1_797_100_000))
    try s.save(m1); try s.save(m2)
    try s.replaceSegments([Segment(idx: 0, start: 93, end: nil, speaker: "Priya", text: "Finance approved fifteen thousand for the launch budget")], for: m1.id)
    try s.replaceSegments([Segment(idx: 0, start: 5, end: nil, speaker: "Dana", text: "The onboarding screens use the new colours")], for: m2.id)
    let passages = try Ask.retrieve(question: "What was the launch budget?", store: s, meetings: [m1, m2])
    equal(passages.first?.meetingID, m1.id, "best passage from the launch meeting")
    equal(passages.first?.start, 93)
    final class Answerer: TextModel {
        var maxPromptCharacters: Int { 20000 }
        func respond(instructions: String, prompt: String) async throws -> String { "The budget is $15K [1] [7]." }
    }
    let a = try await Ask.answer(question: "What was the launch budget?", store: s, meetings: [m1, m2], model: Answerer())
    equal(a.text, "The budget is $15K [1].", "invented [7] removed")
    equal(a.sources.count, 1)
}

test("renumber orders by first use") {
    let p = (1...3).map { Ask.Passage(number: $0, meetingID: "m", meetingTitle: "T", date: Date(), segmentIdx: nil, start: nil, text: "x") }
    let a = Ask.renumber("A [3]. B [1]. C [3].", passages: p)
    equal(a.text, "A [1]. B [2]. C [1].")
    equal(a.sources.map { $0.number }, [1, 2])
}

// MARK: - Export, Deepgram, Journal

test("markdown export") {
    let m = Meeting(title: "Sync: Q1/Q2", startedAt: Date(timeIntervalSince1970: 1_797_000_000), endedAt: Date(timeIntervalSince1970: 1_797_001_800))
    let e = EnhancedNote(meetingID: m.id, templateID: "general", engine: .apple, model: "x",
                         lines: [NoteLine(id: 0, kind: .heading, body: "## Decisions", level: 2),
                                 NoteLine(id: 1, kind: .noted, body: "Launch Jan 20", bullet: true, citations: [0])])
    let segs = [Segment(idx: 0, start: 32, end: nil, speaker: "Priya", text: "Move to the 20th")]
    let md = Export.markdown(meeting: m, folders: ["Work"], notes: "launch?", enhanced: e, segments: segs)
    check(md.hasPrefix("---\ntitle: \"Sync: Q1/Q2\"\n"), md)
    check(md.contains("duration_minutes: 30") && md.contains("folders: [\"Work\"]"))
    check(md.contains("- Launch Jan 20 [00:00:32]") && md.contains("## My notes") && md.contains("**[00:00:32] Priya** Move to the 20th"))
    check(!Export.filename(for: m).contains("/"), "filename safe")
}

test("deepgram parsing") {
    let json = #"{"results":{"utterances":[{"start":1.5,"end":3,"speaker":0,"transcript":"Hi"},{"start":3.2,"end":5,"speaker":1,"transcript":" "},{"start":5.2,"end":6,"speaker":1,"transcript":"Hello"}]}}"#
    let segs = try DeepgramClient.parse(Data(json.utf8))
    equal(segs.map { $0.speaker ?? "" }, ["Speaker 1", "Speaker 2"])
    equal(segs.map { $0.idx }, [0, 1])
    check(DeepgramClient.requestURL().absoluteString.contains("diarize=true"))
}

test("recording journal recovery") {
    let root = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("rec-\(UUID().uuidString)")
    var j = RecordingJournal(meetingID: "abc", title: "Crashed meeting", startedAt: Date())
    j.notes = "my notes"; j.segments = [Segment(idx: 0, start: 0, end: 2, speaker: nil, text: "hello")]
    try j.write(in: root)
    try Data([1, 2, 3]).write(to: RecordingJournal.segmentURL(2, meetingID: "abc", in: root))
    try Data([1]).write(to: RecordingJournal.segmentURL(1, meetingID: "abc", in: root))
    var done = RecordingJournal(meetingID: "fin", title: "Done", startedAt: Date()); done.finished = true
    try done.write(in: root)
    let orphans = RecordingJournal.orphans(in: root)
    equal(orphans.map { $0.meetingID }, ["abc"])
    equal(orphans.first?.notes, "my notes")
    equal(RecordingJournal.segmentFiles(meetingID: "abc", in: root).map { $0.lastPathComponent }, ["seg-0001.caf", "seg-0002.caf"])
    equal(RecordingJournal.orphans(in: root, excluding: "abc").count, 0)
    equal(Set(RecordingJournal.all(in: root).map { $0.meetingID }), ["abc", "fin"])   // finished-but-unmerged is still listed
    RecordingJournal.cleanUp(meetingID: "abc", in: root)
    equal(RecordingJournal.orphans(in: root).count, 0)
    try? FileManager.default.removeItem(at: root)
}

test("timestamps") {
    equal(Timestamp.format(3723), "01:02:03"); equal(Timestamp.short(65), "1:05"); equal(Timestamp.short(nil), "–")
}

print(failures == 0 ? "✅ core-checks: \(passed) checks passed" : "❌ core-checks: \(failures) failed, \(passed) passed")
exit(failures == 0 ? 0 : 1)
