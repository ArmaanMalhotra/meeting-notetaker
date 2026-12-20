import NotepadCore
import SwiftUI

struct SettingsView: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.dismiss) private var dismiss
    @State private var claudeKey = ""
    @State private var deepgramKey = ""
    @State private var hasClaudeKey = false
    @State private var hasDeepgramKey = false
    @State private var showTrash = false

    var body: some View {
        Form {
            Section {
                Picker("AI engine", selection: $model.engineRaw) {
                    Text("Apple Intelligence (on this iPhone)").tag(Engine.apple.rawValue)
                    Text("Claude (your API key)").tag(Engine.claude.rawValue)
                }
                .pickerStyle(.inline)
                .labelsHidden()
                if model.engine == .apple, let reason = AppleIntelligence.unavailableReason {
                    Label(reason, systemImage: "exclamationmark.triangle").foregroundColor(.orange).font(.footnote)
                }
            } header: { Text("Enhance & Ask") } footer: {
                Text(model.engine == .apple
                     ? "Free and private: nothing leaves your iPhone. Notes are shorter and simpler than with Claude."
                     : "Best quality. Your transcript and notes are sent to Anthropic only when you tap Enhance or Ask. Costs a few cents per meeting on your own account.")
            }

            Section {
                keyField("Anthropic API key", text: $claudeKey, saved: hasClaudeKey, name: KeyName.claude) { hasClaudeKey = $0 }
                Picker("Model", selection: $model.claudeModel) {
                    Text("Claude Opus 5.5 (best)").tag("claude-opus-5-5")
                    Text("Claude Sonnet 5.5 (faster, cheaper)").tag("claude-sonnet-5-5")
                    Text("Claude Haiku 5.5 (cheapest)").tag("claude-haiku-5-5")
                }
                Toggle("Allow sending to Anthropic", isOn: $model.claudeConsent)
            } header: { Text("Claude") } footer: {
                Text("Get a key at console.anthropic.com → API keys. It's stored in this iPhone's Keychain and never leaves the device except to call Anthropic.")
            }

            Section {
                keyField("Deepgram API key", text: $deepgramKey, saved: hasDeepgramKey, name: KeyName.deepgram) { hasDeepgramKey = $0 }
                Toggle("Allow uploading audio to Deepgram", isOn: $model.deepgramConsent)
            } header: { Text("Speaker labels (optional)") } footer: {
                Text("Deepgram can re-transcribe a recording with “Speaker 1 / Speaker 2” labels. New accounts get free credit at deepgram.com.")
            }

            Section("Notes") {
                Picker("Default template", selection: $model.defaultTemplate) {
                    Text("Pick automatically from the title").tag("auto")
                    ForEach(Templates.all) { Text($0.name).tag($0.id) }
                }
                TextField("Your name", text: $model.profileName)
                TextField("Your role (e.g. Product manager, Student)", text: $model.profileRole)
                TextField("Company or school", text: $model.profileCompany)
            }

            Section {
                Toggle("Remind me to ask for consent", isOn: $model.consentReminder)
            } header: { Text("Recording") } footer: {
                Text("Recording people without permission is illegal in many places. Audio and notes are stored only on this iPhone (and in your iCloud backup, if on). Recordings and Markdown exports appear in the Files app under On My iPhone.")
            }

            Section {
                Button("Trash") { showTrash = true }
            }

            Section("About") {
                Text("Open-source meeting notepad. No accounts, no tracking, no analytics.")
                    .font(.footnote).foregroundColor(.secondary)
            }
        }
        .navigationTitle("Settings")
        .inlineNavigationTitle()
        .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        .onAppear {
            hasClaudeKey = model.claudeKey != nil
            hasDeepgramKey = model.deepgramKey != nil
        }
        .sheet(isPresented: $showTrash) { NavigationStack { TrashView() } }
    }

    private func keyField(_ label: String, text: Binding<String>, saved: Bool, name: String, onChange: @escaping (Bool) -> Void) -> some View {
        HStack {
            if saved {
                Label("\(label) saved", systemImage: "checkmark.seal.fill").foregroundColor(.green)
                Spacer()
                Button("Remove", role: .destructive) { model.keys.set(nil, for: name); onChange(false) }
            } else {
                SecureField(label, text: text)
                    .textContentType(.password)
                    .autocorrectionDisabled()
                Button("Save") {
                    let v = text.wrappedValue.trimmingCharacters(in: .whitespacesAndNewlines)
                    guard !v.isEmpty else { return }
                    model.keys.set(v, for: name); text.wrappedValue = ""; onChange(true)
                }
                .disabled(text.wrappedValue.isEmpty)
            }
        }
    }
}

struct TrashView: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.dismiss) private var dismiss
    @State private var items: [Meeting] = []

    var body: some View {
        List {
            if items.isEmpty { Text("Trash is empty.").foregroundColor(.secondary) }
            ForEach(items) { m in
                VStack(alignment: .leading) {
                    Text(m.title)
                    Text(m.startedAt.formatted(date: .abbreviated, time: .shortened)).font(.caption).foregroundColor(.secondary)
                }
                .swipeActions {
                    Button(role: .destructive) { model.deleteForever(m.id); load() } label: { Label("Delete forever", systemImage: "trash.slash") }
                    Button { model.restore(m.id); load() } label: { Label("Restore", systemImage: "arrow.uturn.backward") }.tint(.blue)
                }
            }
        }
        .navigationTitle("Trash")
        .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        .onAppear(perform: load)
    }

    private func load() { items = (try? model.store.meetings(trashed: true)) ?? [] }
}
