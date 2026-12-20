import NotepadCore
import SwiftUI

/// Ask a question across meetings (all, one folder, or one meeting). Answers cite numbered sources.
struct AskView: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.dismiss) private var dismiss
    let scopeFolderID: String?
    let scopeMeetingID: String?

    struct Turn: Identifiable { let id = UUID(); let question: String; var answer: Ask.Answer?; var error: String? }

    @State private var question = ""
    @State private var turns: [Turn] = []
    @State private var busy = false
    @State private var needsConsent = false

    private var scopeLabel: String {
        if let id = scopeMeetingID { return (try? model.store.meeting(id))?.title ?? "This meeting" }
        if let f = scopeFolderID, let folder = model.folders.first(where: { $0.id == f }) { return folder.name }
        return "All meetings"
    }

    private var suggestions: [String] {
        scopeMeetingID != nil
            ? ["What did we decide?", "What are my action items?", "What questions are still open?"]
            : ["What did I promise to do this week?", "What have customers said about pricing?", "Summarise my last meeting"]
    }

    var body: some View {
        VStack(spacing: 0) {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    Label(scopeLabel, systemImage: "scope").font(.caption).foregroundColor(.secondary)
                    if turns.isEmpty {
                        ForEach(suggestions, id: \.self) { s in
                            Button { question = s; send() } label: {
                                Text(s).padding(10).frame(maxWidth: .infinity, alignment: .leading)
                                    .background(RoundedRectangle(cornerRadius: 10).fill(Color.gray.opacity(0.12)))
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    ForEach(turns) { t in turnView(t) }
                    if busy { ProgressView("Thinking…") }
                }
                .padding()
            }
            HStack {
                TextField("Ask about your meetings", text: $question, onCommit: send)
                    .textFieldStyle(.roundedBorder)
                Button(action: send) { Image(systemName: "arrow.up.circle.fill").font(.title2) }
                    .disabled(question.trimmingCharacters(in: .whitespaces).isEmpty || busy)
                    .accessibilityLabel("Send")
            }
            .padding()
            .background(.bar)
        }
        .navigationTitle("Ask")
        .inlineNavigationTitle()
        .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } } }
        .alert("Send excerpts to Anthropic (Claude)?", isPresented: $needsConsent) {
            Button("Allow") { model.claudeConsent = true; send() }
            Button("Not now", role: .cancel) {}
        } message: {
            Text("To answer, the most relevant excerpts of your notes and transcripts are sent to Anthropic's Claude API. Anthropic doesn't train on API data by default. You can change this in Settings.")
        }
    }

    private func turnView(_ t: Turn) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(t.question).font(.headline)
            if let e = t.error { Text(e).foregroundColor(.red) }
            if let a = t.answer {
                Text(a.text).textSelection(.enabled)
                if !a.sources.isEmpty {
                    VStack(alignment: .leading, spacing: 6) {
                        ForEach(a.sources, id: \.number) { p in
                            NavigationLink { MeetingView(meetingID: p.meetingID) } label: {
                                HStack(alignment: .top, spacing: 6) {
                                    Text("[\(p.number)]").font(.caption.monospacedDigit()).foregroundColor(.accentColor)
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text("\(p.meetingTitle) · \(p.date.formatted(date: .abbreviated, time: .omitted))\(p.start.map { " · " + Timestamp.short($0) } ?? "")")
                                            .font(.caption.weight(.semibold))
                                        Text(p.text).font(.caption).foregroundColor(.secondary).lineLimit(2)
                                    }
                                }
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(10)
                    .background(RoundedRectangle(cornerRadius: 10).fill(Color.gray.opacity(0.08)))
                }
            }
        }
    }

    private func send() {
        let q = question.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty, !busy else { return }
        let scope: [Meeting]
        if let id = scopeMeetingID {
            scope = [(try? model.store.meeting(id))].compactMap { $0 }
        } else {
            scope = (try? model.store.meetings(folderID: scopeFolderID)) ?? []
        }
        let textModel: TextModel
        do { textModel = try model.askModel() } catch AppModel.AIError.needsConsent {
            needsConsent = true; return
        } catch {
            turns.append(Turn(question: q, answer: nil, error: error.localizedDescription)); question = ""; return
        }
        question = ""
        busy = true
        turns.append(Turn(question: q))
        let index = turns.count - 1
        let store = model.store
        // Retrieval reads the database, so do it here on the main thread; only the model call runs async.
        let passages: [Ask.Passage]
        do {
            passages = try Ask.retrieve(question: q, store: store, meetings: scope,
                                        budgetChars: max(2000, textModel.maxPromptCharacters - 2500))
        } catch {
            turns[index].error = error.localizedDescription; busy = false; return
        }
        Task { @MainActor in
            do {
                let a = try await Ask.answer(question: q, passages: passages, model: textModel)
                turns[index].answer = a
            } catch {
                turns[index].error = error.localizedDescription
            }
            busy = false
        }
    }
}
