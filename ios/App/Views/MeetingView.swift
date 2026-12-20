import NotepadCore
import SwiftUI

/// One meeting: Enhanced notes (your lines dark, AI lines grey, tap a chip to hear that moment),
/// your raw notes, and the transcript, with an audio player docked at the bottom.
struct MeetingView: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.dismiss) private var dismiss
    let meetingID: String

    enum Tab: String, CaseIterable { case notes = "Notes", mine = "My notes", transcript = "Transcript" }

    @StateObject private var player = AudioPlayer()
    @State private var tab: Tab = .notes
    @State private var meeting: Meeting?
    @State private var notes = ""
    @State private var segments: [Segment] = []
    @State private var enhanced: EnhancedNote?
    @State private var versions: [EnhancedNote] = []
    @State private var working: String?
    @State private var templateID = "general"
    @State private var title = ""
    @State private var showFolders = false
    @State private var showAsk = false
    @State private var showDelete = false
    @State private var pendingConsent: String?
    @State private var renameSpeaker: String?
    @State private var newSpeakerName = ""
    @State private var shareItems: [Any]?
    @State private var notesDirty = false          // only write notes the user actually edited here
    @State private var saveTask: Task<Void, Never>?
    @State private var afterConsent: (() -> Void)?

    var body: some View {
        VStack(spacing: 0) {
            Picker("View", selection: $tab) {
                ForEach(Tab.allCases, id: \.self) { Text($0.rawValue).tag($0) }
            }
            .pickerStyle(.segmented)
            .padding([.horizontal, .top])

            Group {
                switch tab {
                case .notes: notesTab
                case .mine: myNotesTab
                case .transcript: transcriptTab
                }
            }
            .frame(maxHeight: .infinity)

            if player.hasAudio { PlayerBar(player: player) }
        }
        .navigationTitle(meeting?.title ?? "")
        .inlineNavigationTitle()
        .toolbar { toolbar }
        .onAppear(perform: load)
        .onChange(of: model.meetings) { _ in refresh() }   // final transcript + audio arrive a few seconds after Stop
        .onDisappear {
            player.stop(); saveNotes()
            if let m = meeting, title != m.title { model.rename(meetingID, to: title) }
        }
        .sheet(isPresented: $showFolders) { NavigationStack { FolderPicker(meetingID: meetingID) } }
        .sheet(isPresented: $showAsk) { NavigationStack { AskView(scopeFolderID: nil, scopeMeetingID: meetingID) } }
        .sheet(isPresented: Binding(get: { shareItems != nil }, set: { if !$0 { shareItems = nil } })) {
            ShareSheet(items: shareItems ?? [])
        }
        .confirmationDialog("Move to trash?", isPresented: $showDelete, titleVisibility: .visible) {
            Button("Move to trash", role: .destructive) { model.trash(meetingID); dismiss() }
        }
        .alert(consentTitle, isPresented: Binding(get: { pendingConsent != nil }, set: { if !$0 { pendingConsent = nil } })) {
            Button("Allow") { grantConsent() }
            Button("Not now", role: .cancel) { pendingConsent = nil; afterConsent = nil }
        } message: {
            Text(consentMessage)
        }
        .alert("Rename speaker", isPresented: Binding(get: { renameSpeaker != nil }, set: { if !$0 { renameSpeaker = nil } })) {
            TextField("Name", text: $newSpeakerName)
            Button("Rename everywhere") {
                if let from = renameSpeaker, !newSpeakerName.isEmpty {
                    try? model.store.renameSpeaker(from, to: newSpeakerName, in: meetingID)
                    load()
                }
                renameSpeaker = nil
            }
            Button("Cancel", role: .cancel) { renameSpeaker = nil }
        }
    }

    // MARK: data

    private func load() {
        meeting = try? model.store.meeting(meetingID)
        if !notesDirty { notes = (try? model.store.userNotes(meetingID)) ?? "" }
        segments = (try? model.store.segments(meetingID)) ?? []
        versions = (try? model.store.enhancedNotes(meetingID)) ?? []
        enhanced = try? model.store.latestEnhanced(meetingID)
        if let m = meeting {
            title = m.title
            templateID = enhanced?.templateID ?? model.templateFor(m).id
            if !player.hasAudio { player.load(model.audioURL(m)) }
        }
    }

    /// Picks up data that changed elsewhere (final transcript lines, merged audio) without touching edits.
    private func refresh() {
        guard let m = try? model.store.meeting(meetingID) else { return }
        meeting = m
        segments = (try? model.store.segments(meetingID)) ?? segments
        if !player.hasAudio, m.audioPath != nil { player.load(model.audioURL(m)) }
    }

    private func saveNotes() {
        saveTask?.cancel()
        guard meeting != nil, notesDirty else { return }
        try? model.store.saveUserNotes(notes, for: meetingID)
        notesDirty = false
    }

    /// Debounced: rebuilding the search index on every keystroke would make typing lag.
    private func scheduleSave() {
        notesDirty = true
        saveTask?.cancel()
        saveTask = Task { @MainActor in
            try? await Task.sleep(nanoseconds: 800_000_000)
            if !Task.isCancelled { saveNotes() }
        }
    }

    private func run(_ label: String, _ job: @escaping () async throws -> Void) {
        working = label
        Task {
            do { try await job() } catch let AppModel.AIError.needsConsent(provider) {
                afterConsent = { run(label, job) }      // continue automatically once the user allows it
                pendingConsent = provider
            } catch {
                model.errorMessage = error.localizedDescription
            }
            working = nil
            load()
        }
    }

    private func enhance() {
        saveNotes()
        let t = templateID
        run("Enhancing…") { try await model.enhance(meetingID: meetingID, templateID: t) }
    }

    // MARK: consent (App Store guideline 5.1.2(i))

    private var consentTitle: String { "Send this meeting to \(pendingConsent ?? "")?" }
    private var consentMessage: String {
        if pendingConsent == "Deepgram" {
            return "Your audio recording will be uploaded to Deepgram to make a transcript with speaker labels. Deepgram's API terms say it isn't used to train their models by default. You can turn this off in Settings."
        }
        return "Your transcript and notes will be sent to Anthropic's Claude API to write your enhanced notes. Anthropic doesn't train on API data by default. You can turn this off in Settings."
    }

    private func grantConsent() {
        if pendingConsent == "Deepgram" { model.deepgramConsent = true } else { model.claudeConsent = true }
        pendingConsent = nil
        let next = afterConsent; afterConsent = nil
        next?()
    }

    // MARK: notes tab

    @ViewBuilder private var notesTab: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                enhanceBar
                if let e = enhanced {
                    EnhancedNoteView(note: e, segments: segments) { idx in
                        if let s = segments.first(where: { $0.idx == idx }), let t = s.start { player.seek(to: t) }
                    }
                    Text("Dark text is yours. Grey text was added by \(e.engine == .claude ? "Claude" : "Apple Intelligence") — check it against the transcript.")
                        .font(.caption).foregroundColor(.secondary).padding(.top, 8)
                } else if working == nil {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("No enhanced notes yet").font(.headline)
                        Text("Enhance turns your rough notes and the transcript into full notes. Your own lines stay as you wrote them.")
                            .foregroundColor(.secondary)
                    }
                    .padding(.top, 8)
                }
            }
            .padding()
        }
    }

    private var enhanceBar: some View {
        HStack(spacing: 10) {
            Menu {
                Picker("Template", selection: $templateID) {
                    ForEach(Templates.all) { Text($0.name).tag($0.id) }
                }
            } label: {
                Label(Templates.template(templateID).name, systemImage: "doc.text")
                    .font(.subheadline)
                    .padding(.horizontal, 10).padding(.vertical, 8)
                    .background(Capsule().fill(Color.gray.opacity(0.15)))
            }
            Spacer()
            if let w = working {
                ProgressView().padding(.trailing, 4)
                Text(w).font(.subheadline).foregroundColor(.secondary)
            } else {
                Button(action: enhance) {
                    Label(enhanced == nil ? "Enhance" : "Regenerate", systemImage: "sparkles")
                        .font(.subheadline.weight(.semibold))
                        .padding(.horizontal, 14).padding(.vertical, 8)
                        .background(Capsule().fill(Color.accentColor))
                        .foregroundColor(.white)
                }
                .buttonStyle(.plain)
            }
        }
    }

    // MARK: my notes tab

    private var myNotesTab: some View {
        TextEditor(text: $notes)
            .font(.body)
            .padding(.horizontal, 12)
            .onChange(of: notes) { _ in if notes != ((try? model.store.userNotes(meetingID)) ?? "") || notesDirty { scheduleSave() } }
            .overlay(alignment: .topLeading) {
                if notes.isEmpty {
                    Text("Your rough notes. Enhance keeps every line you write here.")
                        .foregroundColor(.secondary).padding(.horizontal, 17).padding(.top, 8).allowsHitTesting(false)
                }
            }
    }

    // MARK: transcript tab

    private var transcriptTab: some View {
        List {
            if segments.isEmpty {
                Text("No transcript. If live transcription wasn't available, you can make one with Deepgram from the ••• menu.")
                    .foregroundColor(.secondary)
            }
            ForEach(segments) { s in
                Button {
                    if let t = s.start { player.seek(to: t) }
                } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(spacing: 6) {
                            Text(Timestamp.short(s.start)).font(.caption.monospacedDigit()).foregroundColor(.accentColor)
                            if let sp = s.speaker { Text(sp).font(.caption.weight(.semibold)).foregroundColor(.secondary) }
                        }
                        Text(s.text).foregroundColor(.primary)
                    }
                }
                .buttonStyle(.plain)
                .contextMenu {
                    if let sp = s.speaker {
                        Button { newSpeakerName = ""; renameSpeaker = sp } label: { Label("Rename “\(sp)”", systemImage: "person.text.rectangle") }
                    }
                    Button { copyToPasteboard(s.text) } label: { Label("Copy", systemImage: "doc.on.doc") }
                }
            }
        }
        .listStyle(.plain)
    }

    // MARK: toolbar

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        ToolbarItem(placement: .primaryAction) {
            Menu {
                Button { showAsk = true } label: { Label("Ask about this meeting", systemImage: "sparkle.magnifyingglass") }
                Button { shareItems = [model.markdown(for: meetingID)] } label: { Label("Share notes as text", systemImage: "square.and.arrow.up") }
                Button {
                    if let url = model.exportMarkdownFile(for: meetingID) { shareItems = [url] }
                } label: { Label("Export Markdown file", systemImage: "doc.richtext") }
                if let m = meeting, let url = model.audioURL(m), FileManager.default.fileExists(atPath: url.path) {
                    Button { shareItems = [url] } label: { Label("Share audio", systemImage: "waveform") }
                    Button {
                        run("Transcribing with Deepgram…") { try await model.retranscribeWithDeepgram(meetingID: meetingID) }
                    } label: { Label("Transcribe with speaker labels (Deepgram)", systemImage: "person.2.wave.2") }
                }
                Button { showFolders = true } label: { Label("Folders…", systemImage: "folder") }
                if versions.count > 1 {
                    Menu("Earlier versions") {
                        ForEach(versions) { v in
                            Button("\(Templates.template(v.templateID).name) · \(v.createdAt.formatted(date: .abbreviated, time: .shortened))") { enhanced = v }
                        }
                    }
                }
                Divider()
                Button(role: .destructive) { showDelete = true } label: { Label("Move to trash", systemImage: "trash") }
            } label: { Image(systemName: "ellipsis.circle") }
            .accessibilityLabel("More")
        }
        ToolbarItem(placement: .principal) {
            TextField("Title", text: $title, onCommit: { model.rename(meetingID, to: title); load() })
                .font(.headline).multilineTextAlignment(.center)
        }
    }
}

/// Renders Enhanced notes line by line.
struct EnhancedNoteView: View {
    let note: EnhancedNote
    let segments: [Segment]
    let onCite: (Int) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(note.lines) { line in row(line) }
        }
        .textSelection(.enabled)
    }

    @ViewBuilder private func row(_ line: NoteLine) -> some View {
        switch line.kind {
        case .blank:
            Color.clear.frame(height: 4)
        case .heading:
            Text(line.body).font(line.level <= 2 ? .title3.bold() : .headline).padding(.top, 8)
        case .noted, .ai:
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                if line.bullet { Text("•").foregroundColor(line.kind == .ai ? .secondary : .primary) }
                VStack(alignment: .leading, spacing: 4) {
                    Text(line.body)
                        .foregroundColor(line.kind == .ai ? .secondary : .primary)
                        .fontWeight(line.kind == .noted ? .medium : .regular)
                    if !line.citations.isEmpty || line.flags.contains("restored") || line.flags.contains("uncited")
                        || line.flags.contains("unsupported") {
                        chips(line)
                    }
                }
            }
            .padding(.leading, CGFloat(line.level) * 16)
        }
    }

    private func chips(_ line: NoteLine) -> some View {
        HStack(spacing: 6) {
            ForEach(line.citations.prefix(4), id: \.self) { idx in
                Button { onCite(idx) } label: {
                    Label(Timestamp.short(segments.first { $0.idx == idx }?.start), systemImage: "play.fill")
                        .font(.caption2.monospacedDigit())
                        .padding(.horizontal, 6).padding(.vertical, 2)
                        .background(Capsule().fill(Color.accentColor.opacity(0.12)))
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Play from \(Timestamp.short(segments.first { $0.idx == idx }?.start))")
            }
            if line.flags.contains("uncited") && line.kind == .ai {
                Text("no source").font(.caption2).foregroundColor(.orange)
            }
            if line.flags.contains("restored") {
                Text("from your notes").font(.caption2).foregroundColor(.secondary)
            }
            if line.flags.contains("unsupported") && line.kind == .ai {
                // A number, date or owner that isn't in the transcript or the user's notes (untested on device).
                Text("check").font(.caption2.bold()).foregroundColor(.orange)
                    .accessibilityLabel("Mentions a detail that isn't in the transcript. Double-check it.")
            }
        }
    }
}

struct PlayerBar: View {
    @ObservedObject var player: AudioPlayer

    var body: some View {
        VStack(spacing: 6) {
            Slider(value: Binding(get: { player.currentTime }, set: { player.seek(to: $0, autoplay: player.isPlaying) }),
                   in: 0...max(player.duration, 1))
            HStack {
                Text(Timestamp.short(player.currentTime)).font(.caption.monospacedDigit())
                Spacer()
                Button { player.skip(-15) } label: { Image(systemName: "gobackward.15") }.accessibilityLabel("Back 15 seconds")
                Button { player.toggle() } label: {
                    Image(systemName: player.isPlaying ? "pause.circle.fill" : "play.circle.fill").font(.title)
                }
                .accessibilityLabel(player.isPlaying ? "Pause" : "Play")
                .padding(.horizontal, 12)
                Button { player.skip(15) } label: { Image(systemName: "goforward.15") }.accessibilityLabel("Forward 15 seconds")
                Spacer()
                Menu {
                    ForEach([0.75, 1.0, 1.25, 1.5, 2.0], id: \.self) { r in
                        Button("\(r, specifier: "%.2g")×") { player.rate = Float(r) }
                    }
                } label: {
                    Text("\(Double(player.rate), specifier: "%.2g")×").font(.caption.monospacedDigit())
                }
            }
            .buttonStyle(.plain)
        }
        .padding(.horizontal).padding(.vertical, 8)
        .background(.bar)
    }
}

/// Choose which folders a meeting is in.
struct FolderPicker: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.dismiss) private var dismiss
    let meetingID: String
    @State private var selected: Set<String> = []

    var body: some View {
        List {
            if model.folders.isEmpty { Text("No folders yet — create one from the home screen.").foregroundColor(.secondary) }
            ForEach(model.folders) { f in
                Button {
                    if selected.contains(f.id) { selected.remove(f.id) } else { selected.insert(f.id) }
                } label: {
                    HStack {
                        Circle().fill(Palette.color(f.colorName)).frame(width: 10, height: 10)
                        Text(f.name).foregroundColor(.primary)
                        Spacer()
                        if selected.contains(f.id) { Image(systemName: "checkmark").foregroundColor(.accentColor) }
                    }
                }
            }
        }
        .navigationTitle("Folders")
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button("Done") { model.setFolders(selected, for: meetingID); dismiss() }
            }
        }
        .onAppear { selected = (try? model.store.folderIDs(for: meetingID)) ?? [] }
    }
}
