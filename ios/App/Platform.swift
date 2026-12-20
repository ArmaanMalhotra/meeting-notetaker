import SwiftUI

// The app only ships on iOS. The `#else` branches exist so `scripts/typecheck-app.sh` can typecheck
// every view on a Mac that has only the Command Line Tools (macOS SDK, no iOS SDK). They are never shipped.

#if os(iOS)
import UIKit

struct ShareSheet: UIViewControllerRepresentable {
    let items: [Any]
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: items, applicationActivities: nil)
    }
    func updateUIViewController(_ vc: UIActivityViewController, context: Context) {}
}

func copyToPasteboard(_ text: String) { UIPasteboard.general.string = text }

extension View {
    func inlineNavigationTitle() -> some View { navigationBarTitleDisplayMode(.inline) }
    func fullScreenSheet<Content: View>(isPresented: Binding<Bool>, onDismiss: (() -> Void)? = nil,
                                        @ViewBuilder content: @escaping () -> Content) -> some View {
        fullScreenCover(isPresented: isPresented, onDismiss: onDismiss, content: content)
    }
}

#else
import AppKit

struct ShareSheet: View {
    let items: [Any]
    var body: some View { Text("Share is iOS-only") }
}

func copyToPasteboard(_ text: String) {
    NSPasteboard.general.clearContents()
    NSPasteboard.general.setString(text, forType: .string)
}

extension View {
    func inlineNavigationTitle() -> some View { self }
    func fullScreenSheet<Content: View>(isPresented: Binding<Bool>, onDismiss: (() -> Void)? = nil,
                                        @ViewBuilder content: @escaping () -> Content) -> some View {
        sheet(isPresented: isPresented, onDismiss: onDismiss, content: content)
    }
}
#endif
