import NotepadCore
import SwiftUI

@main
struct NotepadApp: App {
    @StateObject private var model = AppModel()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(model)
                .environmentObject(model.recorder)
                .environmentObject(model.transcriber)
        }
    }
}

struct RootView: View {
    @EnvironmentObject var model: AppModel
    @AppStorage("onboarded") private var onboarded = false

    var body: some View {
        NavigationStack {
            HomeView()
        }
        .sheet(isPresented: Binding(get: { !onboarded }, set: { if !$0 { onboarded = true } })) {
            OnboardingView { onboarded = true }
                .interactiveDismissDisabled()
        }
        .alert("Something went wrong", isPresented: Binding(get: { model.errorMessage != nil }, set: { if !$0 { model.errorMessage = nil } })) {
            Button("OK", role: .cancel) { model.errorMessage = nil }
        } message: {
            Text(model.errorMessage ?? "")
        }
    }
}

/// Small shared UI bits.
enum Palette {
    static func color(_ name: String) -> Color {
        switch name {
        case "red": return .red
        case "orange": return .orange
        case "green": return .green
        case "purple": return .purple
        case "pink": return .pink
        case "gray": return .gray
        default: return .blue
        }
    }
    static let names = ["blue", "green", "orange", "red", "purple", "pink", "gray"]
}
