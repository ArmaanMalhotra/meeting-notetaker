import Foundation
// Used ONLY by scripts/check-core.sh (plain swiftc build without SwiftPM). SwiftPM and Xcode generate
// their own `Bundle.module`; this stand-in points at the package's source folder instead.
extension Bundle {
    static let module: Bundle = {
        guard let p = ProcessInfo.processInfo.environment["NOTEPADCORE_RESOURCES"], let b = Bundle(path: p) else {
            fatalError("Set NOTEPADCORE_RESOURCES to Packages/NotepadCore/Sources/NotepadCore")
        }
        return b
    }()
}
