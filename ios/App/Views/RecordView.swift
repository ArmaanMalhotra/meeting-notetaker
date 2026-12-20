import NotepadCore
import SwiftUI

/// The recording screen: live transcript on top, your rough notes below, big pause/stop at the thumb.
struct RecordView: View {
    @EnvironmentObject var model: AppModel
    @EnvironmentObject var recorder: AudioRecorder
    @EnvironmentObject var transcriber: LiveTranscriber
    let folderID: String?
    let onFinish: (String?) -> Void

    @State private var title = ""
    @State private var started = false
    @State private var starting = false
    @State private var showConsent = false
    @AppStorage("consentReminder") private var consentReminder = true
    @FocusState private var notesFocused: Bool

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                if started { recordingContent } else { startContent }
            }
            .navigationTitle(started ? "Recording" : "New recording")
            .inlineNavigationTitle()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    if !started { Button("Cancel") { onFinish(nil) } }
                }
            }
        }
        // RootView's alert can't show while this full-screen view covers it, so show errors here too.
        .alert("Something went wrong", isPresented: Binding(get: { model.errorMessage != nil }, set: { if !$0 { model.errorMessage = nil } })) {
            Button("OK", role: .cancel) { model.errorMessage = nil }
        } message: {
            Text(model.errorMessage ?? "")
        }
        .onAppear {
            // Re-entering while a recording is running (e.g. from the home screen button).
            if model.isRecording { started = true }
        }
    }

    // MARK: before starting

    private var startContent: some View {
        Form {
            Section("Title (optional)") {
                TextField("e.g. Weekly sync with Priya", text: $title)
            }
            if model.folderPermissionMissing(folderID) {
                Section {
                    Label("This looks like a lecture folder. Make sure you have the instructor's permission to record.", systemImage: "exclamationmark.triangle")
                        .foregroundColor(.orange)
                }
            }
            Section {
                Button {
                    if consentReminder { showConsent = true } else { begin() }
                } label: {
                    HStack { Spacer(); Label(starting ? "Starting…" : "Start recording", systemImage: "record.circle").font(.headline); Spacer() }
                }
                .disabled(starting)
            } footer: {
                Text("Recording keeps going when the screen locks. Audio stays on this iPhone.")
            }
        }
        .alert("Did everyone agree to be recorded?", isPresented: $showConsent) {
            Button("Yes, start") { begin() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Many places require everyone's consent before recording a conversation. A simple “I'm recording this to take notes — OK?” works.")
        }
    }

    private func begin() {
        starting = true
        Task {
            let id = await model.startRecording(title: title, folderID: folderID)
            starting = false
            if id != nil { started = true; notesFocused = true }
        }
    }

    // MARK: while recording

    private var recordingContent: some View {
        VStack(spacing: 0) {
            header
            Divider()
            transcriptView.frame(maxHeight: .infinity)
            Divider()
            notesEditor.frame(height: 220)
            controls
        }
    }

    private var header: some View {
        HStack(spacing: 12) {
            Circle().fill(recorder.state == .recording ? Color.red : Color.orange).frame(width: 10, height: 10)
            Text(Timestamp.short(recorder.elapsed)).font(.system(.title2, design: .monospaced).weight(.semibold))
            LevelMeter(level: recorder.level)
            Spacer()
            VStack(alignment: .trailing, spacing: 2) {
                Text(stateText).font(.caption.weight(.semibold)).foregroundColor(recorder.state == .recording ? .red : .orange)
                Text(recorder.inputName).font(.caption2).foregroundColor(.secondary)
            }
        }
        .padding()
    }

    private var stateText: String {
        switch recorder.state {
        case .recording: return "Recording"
        case .paused: return "Paused"
        case .interrupted: return "Interrupted — resuming…"
        case .idle: return "Stopped"
        }
    }

    private var transcriptView: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    if let msg = transcriber.statusMessage {
                        Text(msg).font(.footnote).foregroundColor(.secondary)
                    }
                    ForEach(transcriber.segments.suffix(80)) { s in
                        Text(s.text).font(.callout).foregroundColor(.secondary)
                    }
                    if !transcriber.volatileText.isEmpty {
                        Text(transcriber.volatileText).font(.callout).foregroundColor(.secondary.opacity(0.6))
                    }
                    Color.clear.frame(height: 1).id("bottom")
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding()
            }
            .onChange(of: transcriber.volatileText) { _ in withAnimation { proxy.scrollTo("bottom") } }
        }
    }

    private var notesEditor: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("My notes").font(.caption.weight(.semibold)).foregroundColor(.secondary).padding(.horizontal).padding(.top, 8)
            TextEditor(text: $model.liveNotes)
                .focused($notesFocused)
                .font(.body)
                .padding(.horizontal, 12)
        }
    }

    private var controls: some View {
        HStack(spacing: 16) {
            Button {
                if recorder.state == .recording { recorder.pause() } else { recorder.resume() }
            } label: {
                Label(recorder.state == .recording ? "Pause" : "Resume", systemImage: recorder.state == .recording ? "pause.fill" : "play.fill")
                    .frame(maxWidth: .infinity).padding(.vertical, 14)
                    .background(RoundedRectangle(cornerRadius: 14).fill(Color.gray.opacity(0.15)))
            }
            .buttonStyle(.plain)
            Button {
                let id = model.stopRecording()
                onFinish(id)
            } label: {
                Label("Stop", systemImage: "stop.fill")
                    .frame(maxWidth: .infinity).padding(.vertical, 14)
                    .background(RoundedRectangle(cornerRadius: 14).fill(Color.red))
                    .foregroundColor(.white)
            }
            .buttonStyle(.plain)
        }
        .font(.headline)
        .padding()
    }
}

struct LevelMeter: View {
    let level: Float
    var body: some View {
        HStack(spacing: 2) {
            ForEach(0..<12, id: \.self) { i in
                RoundedRectangle(cornerRadius: 1)
                    .fill(Float(i) / 12 < level ? Color.green : Color.gray.opacity(0.25))
                    .frame(width: 4, height: 6 + CGFloat(i))
            }
        }
        .accessibilityHidden(true)
    }
}
