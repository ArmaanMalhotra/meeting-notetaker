// swift-tools-version:5.8
// Core logic for the app: models, storage, Enhance, Ask, clients. No UIKit — builds and is checked on macOS too.
import PackageDescription

let package = Package(
    name: "NotepadCore",
    platforms: [.macOS(.v13), .iOS("17.0")],
    products: [.library(name: "NotepadCore", targets: ["NotepadCore"])],
    targets: [
        .target(name: "NotepadCore", resources: [.copy("Resources")], linkerSettings: [.linkedLibrary("sqlite3")]),
        // No XCTest in Command Line Tools, so checks are a plain executable: `swift run core-checks`
        .executableTarget(name: "core-checks", dependencies: ["NotepadCore"], path: "Sources/CoreChecks"),
    ]
)
