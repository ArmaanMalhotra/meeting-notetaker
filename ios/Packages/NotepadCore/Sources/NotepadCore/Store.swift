import Foundation
import SQLite3

/// SQLite storage (system SQLite, no dependencies) with an FTS5 search index.
/// All dates are stored as seconds since 1970. Call from one thread (the app uses the main actor).
public final class Store {
    public enum StoreError: Error, CustomStringConvertible {
        case sqlite(String)
        public var description: String { if case .sqlite(let m) = self { return m }; return "store error" }
    }

    private var db: OpaquePointer?
    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()
    static let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

    /// `path == nil` opens an in-memory database (tests).
    public init(path: String? = nil) throws {
        let flags = SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_FULLMUTEX
        guard sqlite3_open_v2(path ?? ":memory:", &db, flags, nil) == SQLITE_OK else {
            throw StoreError.sqlite("Could not open database")
        }
        try exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;")
        try migrate()
    }

    deinit { sqlite3_close(db) }

    // MARK: - low level

    private func message() -> String { String(cString: sqlite3_errmsg(db)) }

    public func exec(_ sql: String) throws {
        var err: UnsafeMutablePointer<CChar>?
        if sqlite3_exec(db, sql, nil, nil, &err) != SQLITE_OK {
            let m = err.map { String(cString: $0) } ?? message()
            sqlite3_free(err)
            throw StoreError.sqlite(m)
        }
    }

    private enum Value { case text(String?), double(Double?), int(Int) }

    private func prepare(_ sql: String, _ args: [Value]) throws -> OpaquePointer {
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK, let s = stmt else {
            throw StoreError.sqlite("\(message()) — in: \(sql)")
        }
        for (i, a) in args.enumerated() {
            let idx = Int32(i + 1)
            switch a {
            case .text(let v): if let v = v { sqlite3_bind_text(s, idx, v, -1, Store.transient) } else { sqlite3_bind_null(s, idx) }
            case .double(let v): if let v = v { sqlite3_bind_double(s, idx, v) } else { sqlite3_bind_null(s, idx) }
            case .int(let v): sqlite3_bind_int64(s, idx, Int64(v))
            }
        }
        return s
    }

    private func run(_ sql: String, _ args: [Value] = []) throws {
        let s = try prepare(sql, args)
        defer { sqlite3_finalize(s) }
        let rc = sqlite3_step(s)
        guard rc == SQLITE_DONE || rc == SQLITE_ROW else { throw StoreError.sqlite("\(message()) — in: \(sql)") }
    }

    private func query<T>(_ sql: String, _ args: [Value] = [], _ row: (OpaquePointer) throws -> T) throws -> [T] {
        let s = try prepare(sql, args)
        defer { sqlite3_finalize(s) }
        var out: [T] = []
        while true {
            let rc = sqlite3_step(s)
            if rc == SQLITE_ROW { out.append(try row(s)) } else if rc == SQLITE_DONE { break } else {
                throw StoreError.sqlite("\(message()) — in: \(sql)")
            }
        }
        return out
    }

    private static func text(_ s: OpaquePointer, _ i: Int32) -> String? {
        guard sqlite3_column_type(s, i) != SQLITE_NULL, let c = sqlite3_column_text(s, i) else { return nil }
        return String(cString: c)
    }
    private static func double(_ s: OpaquePointer, _ i: Int32) -> Double? {
        sqlite3_column_type(s, i) == SQLITE_NULL ? nil : sqlite3_column_double(s, i)
    }
    private static func date(_ s: OpaquePointer, _ i: Int32) -> Date? {
        double(s, i).map { Date(timeIntervalSince1970: $0) }
    }

    public func transaction(_ body: () throws -> Void) throws {
        try exec("BEGIN")
        do { try body(); try exec("COMMIT") } catch { try? exec("ROLLBACK"); throw error }
    }

    // MARK: - schema

    private func migrate() throws {
        let version = try query("PRAGMA user_version") { Int(sqlite3_column_int($0, 0)) }.first ?? 0
        if version < 1 {
            try exec("""
            CREATE TABLE meeting(id TEXT PRIMARY KEY, title TEXT NOT NULL, started_at REAL NOT NULL, ended_at REAL,
              audio_path TEXT, language TEXT, template_id TEXT, trashed_at REAL);
            CREATE TABLE folder(id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL DEFAULT 'blue',
              recording_permission INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0);
            CREATE TABLE folder_member(folder_id TEXT NOT NULL REFERENCES folder(id) ON DELETE CASCADE,
              meeting_id TEXT NOT NULL REFERENCES meeting(id) ON DELETE CASCADE, PRIMARY KEY(folder_id, meeting_id));
            CREATE TABLE user_notes(meeting_id TEXT PRIMARY KEY REFERENCES meeting(id) ON DELETE CASCADE,
              markdown TEXT NOT NULL, updated_at REAL NOT NULL);
            CREATE TABLE segment(meeting_id TEXT NOT NULL REFERENCES meeting(id) ON DELETE CASCADE, idx INTEGER NOT NULL,
              start REAL, end REAL, speaker TEXT, text TEXT NOT NULL, PRIMARY KEY(meeting_id, idx));
            CREATE TABLE enhanced_note(id TEXT PRIMARY KEY, meeting_id TEXT NOT NULL REFERENCES meeting(id) ON DELETE CASCADE,
              template_id TEXT NOT NULL, engine TEXT NOT NULL, model TEXT NOT NULL, lines_json TEXT NOT NULL, created_at REAL NOT NULL);
            CREATE INDEX enhanced_by_meeting ON enhanced_note(meeting_id, created_at);
            CREATE VIRTUAL TABLE search USING fts5(meeting_id UNINDEXED, title, notes, enhanced, transcript,
              tokenize='unicode61 remove_diacritics 2');
            PRAGMA user_version = 1;
            """)
        }
    }

    // MARK: - meetings

    private func meetingRow(_ s: OpaquePointer) -> Meeting {
        Meeting(id: Store.text(s, 0) ?? "", title: Store.text(s, 1) ?? "", startedAt: Store.date(s, 2) ?? Date(),
                endedAt: Store.date(s, 3), audioPath: Store.text(s, 4), language: Store.text(s, 5),
                templateID: Store.text(s, 6), trashedAt: Store.date(s, 7))
    }
    private let meetingCols = "m.id, m.title, m.started_at, m.ended_at, m.audio_path, m.language, m.template_id, m.trashed_at"

    public func save(_ m: Meeting) throws {
        try run("""
        INSERT INTO meeting(id, title, started_at, ended_at, audio_path, language, template_id, trashed_at)
        VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title, started_at=excluded.started_at,
        ended_at=excluded.ended_at, audio_path=excluded.audio_path, language=excluded.language,
        template_id=excluded.template_id, trashed_at=excluded.trashed_at
        """, [.text(m.id), .text(m.title), .double(m.startedAt.timeIntervalSince1970),
              .double(m.endedAt?.timeIntervalSince1970), .text(m.audioPath), .text(m.language),
              .text(m.templateID), .double(m.trashedAt?.timeIntervalSince1970)])
        try reindex(m.id)
    }

    public func meeting(_ id: String) throws -> Meeting? {
        try query("SELECT \(meetingCols) FROM meeting m WHERE m.id=?", [.text(id)], meetingRow).first
    }

    /// Newest first. `folderID` filters to one folder; trashed meetings only when `trashed` is true.
    public func meetings(folderID: String? = nil, trashed: Bool = false) throws -> [Meeting] {
        let trash = trashed ? "m.trashed_at IS NOT NULL" : "m.trashed_at IS NULL"
        if let f = folderID {
            return try query("""
            SELECT \(meetingCols) FROM meeting m JOIN folder_member fm ON fm.meeting_id=m.id
            WHERE fm.folder_id=? AND \(trash) ORDER BY m.started_at DESC
            """, [.text(f)], meetingRow)
        }
        return try query("SELECT \(meetingCols) FROM meeting m WHERE \(trash) ORDER BY m.started_at DESC", [], meetingRow)
    }

    public func trash(_ id: String, at date: Date = Date()) throws {
        try run("UPDATE meeting SET trashed_at=? WHERE id=?", [.double(date.timeIntervalSince1970), .text(id)])
    }

    public func restore(_ id: String) throws {
        try run("UPDATE meeting SET trashed_at=NULL WHERE id=?", [.text(id)])
    }

    public func deleteForever(_ id: String) throws {
        try transaction {
            try run("DELETE FROM search WHERE meeting_id=?", [.text(id)])
            try run("DELETE FROM meeting WHERE id=?", [.text(id)])
        }
    }

    // MARK: - folders

    public func save(_ f: Folder) throws {
        try run("""
        INSERT INTO folder(id, name, color, recording_permission, position) VALUES(?,?,?,?,
          COALESCE((SELECT MAX(position)+1 FROM folder), 0))
        ON CONFLICT(id) DO UPDATE SET name=excluded.name, color=excluded.color, recording_permission=excluded.recording_permission
        """, [.text(f.id), .text(f.name), .text(f.colorName), .int(f.recordingPermission ? 1 : 0)])
    }

    public func folders() throws -> [Folder] {
        try query("SELECT id, name, color, recording_permission FROM folder ORDER BY position, name") { s in
            Folder(id: Store.text(s, 0) ?? "", name: Store.text(s, 1) ?? "", colorName: Store.text(s, 2) ?? "blue",
                   recordingPermission: sqlite3_column_int(s, 3) != 0)
        }
    }

    public func deleteFolder(_ id: String) throws { try run("DELETE FROM folder WHERE id=?", [.text(id)]) }

    public func folderIDs(for meetingID: String) throws -> Set<String> {
        Set(try query("SELECT folder_id FROM folder_member WHERE meeting_id=?", [.text(meetingID)]) { Store.text($0, 0) ?? "" })
    }

    public func setFolders(_ folderIDs: Set<String>, for meetingID: String) throws {
        try transaction {
            try run("DELETE FROM folder_member WHERE meeting_id=?", [.text(meetingID)])
            for f in folderIDs.sorted() {
                try run("INSERT INTO folder_member(folder_id, meeting_id) VALUES(?,?)", [.text(f), .text(meetingID)])
            }
        }
    }

    // MARK: - notes, transcript, enhanced

    public func userNotes(_ meetingID: String) throws -> String {
        try query("SELECT markdown FROM user_notes WHERE meeting_id=?", [.text(meetingID)]) { Store.text($0, 0) ?? "" }.first ?? ""
    }

    public func saveUserNotes(_ markdown: String, for meetingID: String) throws {
        try run("""
        INSERT INTO user_notes(meeting_id, markdown, updated_at) VALUES(?,?,?)
        ON CONFLICT(meeting_id) DO UPDATE SET markdown=excluded.markdown, updated_at=excluded.updated_at
        """, [.text(meetingID), .text(markdown), .double(Date().timeIntervalSince1970)])
        try reindex(meetingID)
    }

    public func segments(_ meetingID: String) throws -> [Segment] {
        try query("SELECT idx, start, end, speaker, text FROM segment WHERE meeting_id=? ORDER BY idx", [.text(meetingID)]) { s in
            Segment(idx: Int(sqlite3_column_int(s, 0)), start: Store.double(s, 1), end: Store.double(s, 2),
                    speaker: Store.text(s, 3), text: Store.text(s, 4) ?? "")
        }
    }

    public func replaceSegments(_ segs: [Segment], for meetingID: String) throws {
        try transaction {
            try run("DELETE FROM segment WHERE meeting_id=?", [.text(meetingID)])
            for (i, s) in segs.enumerated() {
                try run("INSERT INTO segment(meeting_id, idx, start, end, speaker, text) VALUES(?,?,?,?,?,?)",
                        [.text(meetingID), .int(i), .double(s.start), .double(s.end), .text(s.speaker), .text(s.text)])
            }
        }
        try reindex(meetingID)
    }

    /// Rename a speaker label everywhere in one meeting ("Speaker 2" → "Priya").
    public func renameSpeaker(_ from: String, to: String, in meetingID: String) throws {
        try run("UPDATE segment SET speaker=? WHERE meeting_id=? AND speaker=?", [.text(to), .text(meetingID), .text(from)])
        try reindex(meetingID)
    }

    public func save(_ e: EnhancedNote) throws {
        let json = String(data: try encoder.encode(e.lines), encoding: .utf8) ?? "[]"
        try run("""
        INSERT OR REPLACE INTO enhanced_note(id, meeting_id, template_id, engine, model, lines_json, created_at)
        VALUES(?,?,?,?,?,?,?)
        """, [.text(e.id), .text(e.meetingID), .text(e.templateID), .text(e.engine.rawValue), .text(e.model),
              .text(json), .double(e.createdAt.timeIntervalSince1970)])
        try reindex(e.meetingID)
    }

    /// All versions, newest first.
    public func enhancedNotes(_ meetingID: String) throws -> [EnhancedNote] {
        try query("""
        SELECT id, meeting_id, template_id, engine, model, lines_json, created_at FROM enhanced_note
        WHERE meeting_id=? ORDER BY created_at DESC
        """, [.text(meetingID)]) { s in
            let lines = (try? self.decoder.decode([NoteLine].self, from: Data((Store.text(s, 5) ?? "[]").utf8))) ?? []
            return EnhancedNote(id: Store.text(s, 0) ?? "", meetingID: Store.text(s, 1) ?? "", templateID: Store.text(s, 2) ?? "",
                                engine: Engine(rawValue: Store.text(s, 3) ?? "") ?? .apple, model: Store.text(s, 4) ?? "",
                                lines: lines, createdAt: Store.date(s, 6) ?? Date())
        }
    }

    public func latestEnhanced(_ meetingID: String) throws -> EnhancedNote? { try enhancedNotes(meetingID).first }

    // MARK: - search

    public struct SearchHit: Equatable, Identifiable {
        public var meetingID: String
        public var snippet: String
        public var id: String { meetingID }
    }

    private func reindex(_ meetingID: String) throws {
        guard let m = try meeting(meetingID) else { return }
        let notes = try userNotes(meetingID)
        let enhanced = (try latestEnhanced(meetingID)).map { $0.lines.map { $0.body }.joined(separator: "\n") } ?? ""
        let transcript = try segments(meetingID).map { $0.text }.joined(separator: "\n")
        try run("DELETE FROM search WHERE meeting_id=?", [.text(meetingID)])
        try run("INSERT INTO search(meeting_id, title, notes, enhanced, transcript) VALUES(?,?,?,?,?)",
                [.text(meetingID), .text(m.title), .text(notes), .text(enhanced), .text(transcript)])
    }

    /// Turns free text into a safe FTS5 query: every word must match (prefix match on the last letters).
    static func ftsQuery(_ text: String) -> String? {
        let words = text.lowercased().split(whereSeparator: { !($0.isLetter || $0.isNumber) }).map(String.init)
        guard !words.isEmpty else { return nil }
        return words.map { "\"\($0)\"*" }.joined(separator: " ")
    }

    /// Full-text search over title, your notes, enhanced notes and transcript. Excludes trashed meetings.
    public func search(_ text: String, limit: Int = 50) throws -> [SearchHit] {
        guard let q = Store.ftsQuery(text) else { return [] }
        return try query("""
        SELECT s.meeting_id, snippet(search, -1, '[', ']', '…', 12) FROM search s
        JOIN meeting m ON m.id = s.meeting_id
        WHERE search MATCH ? AND m.trashed_at IS NULL ORDER BY bm25(search) LIMIT ?
        """, [.text(q), .int(limit)]) { s in SearchHit(meetingID: Store.text(s, 0) ?? "", snippet: Store.text(s, 1) ?? "") }
    }
}
