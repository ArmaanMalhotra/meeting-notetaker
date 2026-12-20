import Foundation
import NotepadCore
import SwiftUI

/// App-wide state: storage, settings, recording session, and the Enhance / Ask actions.
@MainActor
final class AppModel: ObservableObject {
    // MARK: storage
    let store: Store
    let keys: KeyStore
    let recordingsDir: URL      // final .m4a files (visible in the Files app)
    let inProgressDir: URL      // segment files + journals while recording

    @Published private(set) var meetings: [Meeting] = []
    @Published private(set) var folders: [Folder] = []
    @Published var selectedFolderID: String?
    @Published var errorMessage: String?
    @Published private(set) var recoveredCount = 0

    // MARK: settings (UserDefaults)
    // willSet makes SwiftUI views refresh: @AppStorage alone doesn't notify an ObservableObject's observers.
    @AppStorage("engine") var engineRaw: String = Engine.apple.rawValue { willSet { objectWillChange.send() } }
    @AppStorage("claudeModel") var claudeModel: String = ClaudeClient.defaultModel { willSet { objectWillChange.send() } }
    @AppStorage("defaultTemplate") var defaultTemplate: String = "auto" { willSet { objectWillChange.send() } }
    @AppStorage("profileName") var profileName: String = "" { willSet { objectWillChange.send() } }
    @AppStorage("profileRole") var profileRole: String = "" { willSet { objectWillChange.send() } }
    @AppStorage("profileCompany") var profileCompany: String = "" { willSet { objectWillChange.send() } }
    @AppStorage("onboarded") var onboarded: Bool = false { willSet { objectWillChange.send() } }
    @AppStorage("consentReminder") var consentReminder: Bool = true { willSet { objectWillChange.send() } }
    @AppStorage("claudeConsent") var claudeConsent: Bool = false { willSet { objectWillChange.send() } }
    @AppStorage("deepgramConsent") var deepgramConsent: Bool = false { willSet { objectWillChange.send() } }

    var engine: Engine {
        get { Engine(rawValue: engineRaw) ?? .apple }
        set { engineRaw = newValue.rawValue }
    }
    var profile: UserProfile { UserProfile(name: profileName, role: profileRole, company: profileCompany) }

    // MARK: recording session
    @Published private(set) var activeMeetingID: String?
    let recorder = AudioRecorder()
    let transcriber = LiveTranscriber()
    private var journal: RecordingJournal?
    private var journalTimer: Timer?
    @Published var liveNotes: String = "" { didSet { journalDirty = true } }
    private var journalDirty = false

    init(store: Store? = nil, keys: KeyStore = KeychainKeyStore()) {
        let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        recordingsDir = docs.appendingPathComponent("Recordings", isDirectory: true)
        inProgressDir = support.appendingPathComponent("InProgress", isDirectory: true)
        for d in [recordingsDir, inProgressDir, support] {
            try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        }
        self.keys = keys
        if let s = store {
            self.store = s
        } else {
            do { self.store = try Store(path: support.appendingPathComponent("notes.sqlite").path) } catch {
                // Never crash on launch: fall back to memory and tell the user.
                self.store = try! Store()
                errorMessage = "Couldn't open your notes database: \(error)"
            }
        }
        recorder.onBuffer = { [weak transcriber] b in transcriber?.append(b) }
        transcriber.clock = { [weak recorder] in recorder?.elapsed ?? 0 }
        recorder.onSegmentRolled = { [weak self] in self?.saveJournal() }
        reload()
        recoverOrphans()
    }

    func reload() {
        do {
            folders = try store.folders()
            if let f = selectedFolderID, !folders.contains(where: { $0.id == f }) { selectedFolderID = nil }
            meetings = try store.meetings(folderID: selectedFolderID)
        } catch { errorMessage = "\(error)" }
    }

    func audioURL(_ m: Meeting) -> URL? { m.audioPath.map { recordingsDir.appendingPathComponent($0) } }

    // MARK: - recording

    var isRecording: Bool { activeMeetingID != nil }

    func startRecording(title: String, folderID: String?) async -> String? {
        guard activeMeetingID == nil else { return activeMeetingID }
        guard await AudioRecorder.requestMicrophonePermission() else {
            errorMessage = "Microphone access is off. Turn it on in Settings › Privacy & Security › Microphone."
            return nil
        }
        let speechOK = await LiveTranscriber.requestPermission()
        let now = Date()
        let defaultTitle = title.isEmpty ? "Meeting \(now.formatted(date: .abbreviated, time: .shortened))" : title
        let m = Meeting(title: defaultTitle, startedAt: now)
        do {
            try store.save(m)
            if let f = folderID { try store.setFolders([f], for: m.id) }
            try recorder.start(meetingID: m.id, root: inProgressDir)
        } catch {
            errorMessage = "Couldn't start recording: \(error.localizedDescription)"
            try? store.deleteForever(m.id)
            return nil
        }
        activeMeetingID = m.id
        liveNotes = ""
        transcriber.reset()          // never carry the previous meeting's lines into this one
        journal = RecordingJournal(meetingID: m.id, title: m.title, startedAt: now)
        saveJournal()
        if speechOK { transcriber.start() }
        journalTimer = Timer.scheduledTimer(withTimeInterval: 10, repeats: true) { [weak self] _ in
            guard let model = self else { return }
            Task { @MainActor in model.saveJournal() }
        }
        reload()
        return m.id
    }

    func saveJournal() {
        guard var j = journal else { return }
        j.segments = transcriber.segments
        j.notes = liveNotes
        j.updatedAt = Date()
        journal = j
        try? j.write(in: inProgressDir)
        journalDirty = false
    }

    /// Stops recording. Transcript + notes are saved to the database *immediately* (so the meeting screen
    /// never shows stale data), the transcriber's last sentence is added ~1.5 s later, and the audio is
    /// merged in the background. Returns the meeting id.
    func stopRecording() -> String? {
        guard let id = activeMeetingID else { return nil }
        journalTimer?.invalidate(); journalTimer = nil
        recorder.stop()
        let segsAtStop = transcriber.segments
        let notes = liveNotes
        activeMeetingID = nil
        if var m = try? store.meeting(id) {
            m.endedAt = Date()
            try? store.save(m)
        }
        try? store.replaceSegments(segsAtStop, for: id)
        try? store.saveUserNotes(notes, for: id)
        // Mark the journal finished: from here on, a crash only needs the audio merge redone, never the notes.
        if var j = journal {
            j.segments = segsAtStop; j.notes = notes; j.finished = true
            try? j.write(in: inProgressDir)
        }
        journal = nil
        transcriber.stop { [weak self] finalSegs in
            // Add the trailing sentence(s) — unless the transcript was changed in the meantime (e.g. Deepgram).
            guard let self = self, finalSegs.count > segsAtStop.count,
                  (try? self.store.segments(id)) == segsAtStop else { return }
            try? self.store.replaceSegments(finalSegs, for: id)
            self.reload()
        }
        mergeAudio(meetingID: id)
        reload()
        return id
    }

    /// Merges the segment files into one .m4a off the main thread (an hour takes a few seconds).
    private func mergeAudio(meetingID: String) {
        guard let m = try? store.meeting(meetingID) else { RecordingJournal.cleanUp(meetingID: meetingID, in: inProgressDir); return }
        // The id suffix keeps two same-titled recordings in the same minute from overwriting each other.
        let fileName = "\(Export.filename(for: m)) \(m.id.prefix(6)).m4a"
        let dest = recordingsDir.appendingPathComponent(fileName)
        let segmentFiles = RecordingJournal.segmentFiles(meetingID: meetingID, in: inProgressDir)
        Task.detached(priority: .userInitiated) {
            let mergeError: Error?
            do { try AudioRecorder.merge(segmentFiles, into: dest); mergeError = nil } catch { mergeError = error }
            await MainActor.run { self.completeMerge(meetingID: meetingID, fileName: fileName, error: mergeError) }
        }
    }

    private func completeMerge(meetingID: String, fileName: String, error: Error?) {
        let dest = recordingsDir.appendingPathComponent(fileName)
        guard var m = try? store.meeting(meetingID) else {
            // Deleted while merging: remove what we just wrote.
            try? FileManager.default.removeItem(at: dest)
            RecordingJournal.cleanUp(meetingID: meetingID, in: inProgressDir)
            return
        }
        if let e = error {
            // Keep the raw segments so the merge is retried on next launch.
            errorMessage = "The audio couldn't be saved yet (\(e.localizedDescription)). Your transcript and notes are safe; the app will retry next launch."
            return
        }
        m.audioPath = fileName       // re-read above, so only the audio link changes
        try? store.save(m)
        RecordingJournal.cleanUp(meetingID: meetingID, in: inProgressDir)
        reload()
    }

    /// On launch: rebuild recordings interrupted by a crash or force-quit, and finish any pending audio merges.
    func recoverOrphans() {
        var recovered = 0
        for j in RecordingJournal.all(in: inProgressDir) where j.meetingID != activeMeetingID {
            let existing = try? store.meeting(j.meetingID)
            if j.finished {
                // Notes were saved; only the merge is missing (or the meeting was deleted).
                if let m = existing, m.audioPath == nil { mergeAudio(meetingID: j.meetingID) }
                else { RecordingJournal.cleanUp(meetingID: j.meetingID, in: inProgressDir) }
                continue
            }
            // Killed mid-recording: the journal holds the latest transcript + notes.
            var m = existing ?? Meeting(id: j.meetingID, title: j.title, startedAt: j.startedAt)
            if m.endedAt == nil {
                let seconds = j.segments.last?.end ?? j.segments.last?.start
                    ?? Double(RecordingJournal.segmentFiles(meetingID: j.meetingID, in: inProgressDir).count) * AudioRecorder.segmentSeconds
                m.endedAt = m.startedAt.addingTimeInterval(seconds)
            }
            try? store.save(m)
            if ((try? store.segments(j.meetingID)) ?? []).isEmpty { try? store.replaceSegments(j.segments, for: j.meetingID) }
            if ((try? store.userNotes(j.meetingID)) ?? "").isEmpty { try? store.saveUserNotes(j.notes, for: j.meetingID) }
            var done = j; done.finished = true
            try? done.write(in: inProgressDir)
            mergeAudio(meetingID: j.meetingID)
            recovered += 1
        }
        recoveredCount = recovered
    }

    // MARK: - meetings & folders

    func rename(_ id: String, to title: String) {
        guard var m = try? store.meeting(id), !title.isEmpty else { return }
        m.title = title
        try? store.save(m); reload()
    }

    func trash(_ id: String) { try? store.trash(id); reload() }
    func restore(_ id: String) { try? store.restore(id); reload() }

    func deleteForever(_ id: String) {
        if let m = try? store.meeting(id), let url = audioURL(m) { try? FileManager.default.removeItem(at: url) }
        try? store.deleteForever(id); reload()
    }

    func saveFolder(_ f: Folder) { try? store.save(f); reload() }
    func deleteFolder(_ id: String) { try? store.deleteFolder(id); reload() }

    func setFolders(_ ids: Set<String>, for meetingID: String) { try? store.setFolders(ids, for: meetingID); reload() }

    func folderPermissionMissing(_ folderID: String?) -> Bool {
        guard let f = folderID, let folder = folders.first(where: { $0.id == f }) else { return false }
        return !folder.recordingPermission && folder.name.lowercased().contains("lecture")
    }

    // MARK: - AI

    var claudeKey: String? { keys.get(KeyName.claude) }
    var deepgramKey: String? { keys.get(KeyName.deepgram) }

    enum AIError: LocalizedError {
        case needsConsent(String)
        var errorDescription: String? { if case .needsConsent(let p) = self { return "Allow sending to \(p) first." }; return nil }
    }

    func templateFor(_ m: Meeting) -> NoteTemplate {
        if let t = m.templateID { return Templates.template(t) }
        guard defaultTemplate == "auto" else { return Templates.template(defaultTemplate) }
        let start = Templates.transcriptStart((try? store.segments(m.id)) ?? [])
        return Templates.template(Templates.autoSelect(title: m.title, transcriptStart: start))
    }

    /// Runs Enhance with the chosen engine and stores a new version.
    func enhance(meetingID: String, templateID: String) async throws {
        guard let m = try store.meeting(meetingID) else { return }
        let segs = try store.segments(meetingID)
        let notes = try store.userNotes(meetingID)
        guard !segs.isEmpty || !notes.isEmpty else {
            throw TextModelError.unavailable("There's no transcript or notes to enhance yet.")
        }
        let template = Templates.template(templateID)
        let context = MeetingContext(title: m.title, date: m.startedAt, attendees: [], profile: profile.isEmpty ? nil : profile)
        let result: EnhanceResult
        let usedEngine: Engine
        if engine == .claude {
            guard let key = claudeKey else { throw ClaudeClient.ClientError.missingKey }
            guard claudeConsent else { throw AIError.needsConsent("Anthropic (Claude)") }
            result = try await ClaudeEnhancer(client: ClaudeClient(apiKey: key, model: claudeModel))
                .enhance(segments: segs, notes: notes, template: template, context: context)
            usedEngine = .claude
        } else {
            result = try await MapReduceEnhancer(model: try AppleIntelligence.model())
                .enhance(segments: segs, notes: notes, template: template, context: context)
            usedEngine = .apple
        }
        try store.save(EnhancedNote(meetingID: meetingID, templateID: templateID, engine: usedEngine, model: result.model, lines: result.lines))
        // Re-read: the audio merge, a rename or a move may have happened during the (long) AI call.
        if var fresh = try store.meeting(meetingID) {
            fresh.templateID = templateID
            try store.save(fresh)
        }
        reload()
    }

    func askModel() throws -> TextModel {
        if engine == .claude {
            guard let key = claudeKey else { throw ClaudeClient.ClientError.missingKey }
            guard claudeConsent else { throw AIError.needsConsent("Anthropic (Claude)") }
            return ClaudeTextModel(client: ClaudeClient(apiKey: key, model: claudeModel))
        }
        return try AppleIntelligence.model()
    }

    /// Re-transcribe a recording with Deepgram (speaker labels). Replaces the transcript.
    func retranscribeWithDeepgram(meetingID: String) async throws {
        guard let key = deepgramKey else { throw TextModelError.unavailable("Add a Deepgram key in Settings first.") }
        guard deepgramConsent else { throw AIError.needsConsent("Deepgram") }
        guard let m = try store.meeting(meetingID), let url = audioURL(m) else {
            throw TextModelError.unavailable("This meeting has no audio file.")
        }
        let segs = try await DeepgramClient(apiKey: key).transcribe(fileURL: url)
        guard !segs.isEmpty else { throw TextModelError.unavailable("Deepgram returned an empty transcript.") }
        try store.replaceSegments(segs, for: meetingID)
        reload()
    }

    func markdown(for meetingID: String) -> String {
        guard let m = try? store.meeting(meetingID) else { return "" }
        let names = ((try? store.folderIDs(for: meetingID)) ?? []).compactMap { id in folders.first { $0.id == id }?.name }
        return Export.markdown(meeting: m, folders: names, notes: (try? store.userNotes(meetingID)) ?? "",
                               enhanced: try? store.latestEnhanced(meetingID), segments: (try? store.segments(meetingID)) ?? [])
    }

    /// Writes the meeting as a .md file into the app's Documents (visible in Files / Obsidian via Files).
    func exportMarkdownFile(for meetingID: String) -> URL? {
        guard let m = try? store.meeting(meetingID) else { return nil }
        let dir = recordingsDir.deletingLastPathComponent().appendingPathComponent("Notes", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let url = dir.appendingPathComponent("\(Export.filename(for: m)).md")
        do { try markdown(for: meetingID).write(to: url, atomically: true, encoding: .utf8); return url } catch { return nil }
    }
}
