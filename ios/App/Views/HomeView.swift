import NotepadCore
import SwiftUI

struct HomeView: View {
    @EnvironmentObject var model: AppModel
    @State private var query = ""
    @State private var hits: [Store.SearchHit] = []
    @State private var showRecorder = false
    @State private var showSettings = false
    @State private var showAsk = false
    @State private var showFolders = false
    @State private var openMeetingID: String?

    var body: some View {
        List {
            if model.recoveredCount > 0 {
                Section {
                    Label("Recovered \(model.recoveredCount) recording(s) that were interrupted.", systemImage: "arrow.uturn.backward.circle")
                        .foregroundColor(.orange)
                }
            }
            if !query.isEmpty {
                searchResults
            } else if model.meetings.isEmpty {
                emptyState
            } else {
                ForEach(groupedByDay, id: \.0) { day, items in
                    Section(day) {
                        ForEach(items) { m in
                            NavigationLink(value: m.id) { MeetingRow(meeting: m) }
                                .swipeActions {
                                    Button(role: .destructive) { model.trash(m.id) } label: { Label("Trash", systemImage: "trash") }
                                }
                        }
                    }
                }
            }
        }
        .navigationTitle(model.selectedFolderID.flatMap { id in model.folders.first { $0.id == id }?.name } ?? "Meetings")
        .navigationDestination(for: String.self) { id in MeetingView(meetingID: id) }
        .searchable(text: $query, prompt: "Search notes and transcripts")
        .onChange(of: query) { q in hits = (try? model.store.search(q)) ?? [] }
        .safeAreaInset(edge: .top) { folderChips }
        .safeAreaInset(edge: .bottom) { bottomBar }
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button { showSettings = true } label: { Image(systemName: "gearshape") }
                    .accessibilityLabel("Settings")
            }
        }
        .sheet(isPresented: $showSettings) { NavigationStack { SettingsView() } }
        .sheet(isPresented: $showAsk) { NavigationStack { AskView(scopeFolderID: model.selectedFolderID, scopeMeetingID: nil) } }
        .sheet(isPresented: $showFolders) { NavigationStack { FoldersView() } }
        .fullScreenSheet(isPresented: $showRecorder, onDismiss: { model.reload() }) {
            RecordView(folderID: model.selectedFolderID) { finishedID in
                showRecorder = false
                if let id = finishedID {
                    // Notes + transcript are already saved; open once the cover has finished dismissing.
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { openMeetingID = id }
                }
            }
        }
        .navigationDestination(isPresented: Binding(get: { openMeetingID != nil }, set: { if !$0 { openMeetingID = nil } })) {
            if let id = openMeetingID { MeetingView(meetingID: id) }
        }
    }

    private var groupedByDay: [(String, [Meeting])] {
        let cal = Calendar.current
        var order: [String] = []
        var groups: [String: [Meeting]] = [:]
        for m in model.meetings {
            let key: String
            if cal.isDateInToday(m.startedAt) { key = "Today" }
            else if cal.isDateInYesterday(m.startedAt) { key = "Yesterday" }
            else { key = m.startedAt.formatted(date: .complete, time: .omitted) }
            if groups[key] == nil { order.append(key) }
            groups[key, default: []].append(m)
        }
        return order.map { ($0, groups[$0] ?? []) }
    }

    @ViewBuilder private var searchResults: some View {
        if hits.isEmpty {
            Text("No matches for “\(query)”").foregroundColor(.secondary)
        }
        ForEach(hits) { hit in
            if let m = try? model.store.meeting(hit.meetingID) {
                NavigationLink(value: m.id) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(m.title).font(.headline)
                        Text(highlighted(hit.snippet)).font(.subheadline).foregroundColor(.secondary).lineLimit(3)
                    }
                }
            }
        }
    }

    /// Search snippets mark matches with [ ]; render them bold.
    private func highlighted(_ snippet: String) -> AttributedString {
        var out = AttributedString()
        var bold = false
        var buf = ""
        func flush() {
            var a = AttributedString(buf)
            if bold { a.font = .subheadline.bold() }
            out += a; buf = ""
        }
        for ch in snippet {
            if ch == "[" { flush(); bold = true } else if ch == "]" { flush(); bold = false } else { buf.append(ch) }
        }
        flush()
        return out
    }

    private var emptyState: some View {
        VStack(spacing: 12) {
            Image(systemName: "waveform.and.mic").font(.system(size: 44)).foregroundColor(.accentColor)
            Text("No meetings yet").font(.title3.bold())
            Text("Tap Record when a conversation starts. Type rough notes while it transcribes, then Enhance them into full notes.")
                .multilineTextAlignment(.center).foregroundColor(.secondary)
        }
        .frame(maxWidth: .infinity).padding(.vertical, 40)
        .listRowBackground(Color.clear)
    }

    private var folderChips: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                chip("All", color: .accentColor, selected: model.selectedFolderID == nil) { model.selectedFolderID = nil; model.reload() }
                ForEach(model.folders) { f in
                    chip(f.name, color: Palette.color(f.colorName), selected: model.selectedFolderID == f.id) {
                        model.selectedFolderID = f.id; model.reload()
                    }
                }
                Button { showFolders = true } label: { Image(systemName: "folder.badge.plus") }
                    .padding(.horizontal, 6)
                    .accessibilityLabel("Manage folders")
            }
            .padding(.horizontal).padding(.vertical, 6)
        }
        .background(.bar)
    }

    private func chip(_ title: String, color: Color, selected: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title).font(.subheadline.weight(.medium))
                .padding(.horizontal, 12).padding(.vertical, 6)
                .background(Capsule().fill(selected ? color.opacity(0.2) : Color.gray.opacity(0.12)))
                .foregroundColor(selected ? color : .primary)
        }
        .buttonStyle(.plain)
    }

    private var bottomBar: some View {
        HStack(spacing: 12) {
            Button { showRecorder = true } label: {
                Label(model.isRecording ? "Recording…" : "Record", systemImage: model.isRecording ? "waveform" : "record.circle")
                    .font(.headline).frame(maxWidth: .infinity).padding(.vertical, 14)
                    .background(RoundedRectangle(cornerRadius: 16).fill(Color.red))
                    .foregroundColor(.white)
            }
            .buttonStyle(.plain)
            Button { showAsk = true } label: {
                Label("Ask", systemImage: "sparkle.magnifyingglass")
                    .font(.headline).padding(.vertical, 14).padding(.horizontal, 18)
                    .background(RoundedRectangle(cornerRadius: 16).fill(Color.gray.opacity(0.15)))
            }
            .buttonStyle(.plain)
        }
        .padding(.horizontal).padding(.top, 8).padding(.bottom, 4)
        .background(.bar)
    }
}

struct MeetingRow: View {
    @EnvironmentObject var model: AppModel
    let meeting: Meeting

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(meeting.title).font(.headline).lineLimit(2)
            HStack(spacing: 8) {
                Text(meeting.startedAt.formatted(date: .omitted, time: .shortened))
                if let d = meeting.duration { Text("· \(Timestamp.short(d))") }
                if meeting.id == model.activeMeetingID { Text("· recording").foregroundColor(.red) }
                if (try? model.store.latestEnhanced(meeting.id)) != nil {
                    Image(systemName: "sparkles").foregroundColor(.accentColor).accessibilityLabel("Enhanced")
                }
            }
            .font(.caption).foregroundColor(.secondary)
        }
        .padding(.vertical, 2)
    }
}
