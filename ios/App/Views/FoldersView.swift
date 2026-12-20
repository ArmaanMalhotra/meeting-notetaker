import NotepadCore
import SwiftUI

struct FoldersView: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.dismiss) private var dismiss
    @State private var editing: Folder?

    var body: some View {
        List {
            ForEach(model.folders) { f in
                Button { editing = f } label: {
                    HStack {
                        Circle().fill(Palette.color(f.colorName)).frame(width: 12, height: 12)
                        Text(f.name).foregroundColor(.primary)
                        Spacer()
                        if f.recordingPermission { Image(systemName: "checkmark.shield").foregroundColor(.secondary) }
                    }
                }
                .swipeActions {
                    Button(role: .destructive) { model.deleteFolder(f.id) } label: { Label("Delete", systemImage: "trash") }
                }
            }
            Button { editing = Folder(name: "") } label: { Label("New folder", systemImage: "plus") }
        }
        .navigationTitle("Folders")
        .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        .sheet(item: $editing) { f in NavigationStack { FolderEditor(folder: f) } }
    }
}

struct FolderEditor: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.dismiss) private var dismiss
    @State var folder: Folder

    var body: some View {
        Form {
            TextField("Name (e.g. Customer calls, ECON 101)", text: $folder.name)
            Picker("Colour", selection: $folder.colorName) {
                ForEach(Palette.names, id: \.self) { n in
                    Label(n.capitalized, systemImage: "circle.fill").foregroundColor(Palette.color(n)).tag(n)
                }
            }
            Section {
                Toggle("I have permission to record here", isOn: $folder.recordingPermission)
            } footer: {
                Text("For classes: most universities only allow recording with the instructor's permission. Folders with “lecture” in the name show a reminder until this is on.")
            }
        }
        .navigationTitle(folder.name.isEmpty ? "New folder" : folder.name)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
            ToolbarItem(placement: .confirmationAction) {
                Button("Save") { model.saveFolder(folder); dismiss() }
                    .disabled(folder.name.trimmingCharacters(in: .whitespaces).isEmpty)
            }
        }
    }
}
