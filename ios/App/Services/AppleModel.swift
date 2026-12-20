import Foundation
import NotepadCore
#if canImport(FoundationModels)
import FoundationModels
#endif

/// Apple's on-device language model (Apple Intelligence, iOS 26+). Free, private, offline.
/// Its context window is small (~4K tokens), so Enhance uses map-reduce with this model.
enum AppleIntelligence {
    /// nil when available, otherwise a human-readable reason.
    static var unavailableReason: String? {
        #if canImport(FoundationModels)
        if #available(iOS 26.0, macOS 26.0, *) {
            switch SystemLanguageModel.default.availability {
            case .available:
                return nil
            case .unavailable(let reason):
                let r = String(describing: reason)
                if r.contains("appleIntelligenceNotEnabled") { return "Turn on Apple Intelligence in Settings to use on-device AI." }
                if r.contains("deviceNotEligible") { return "This iPhone doesn't support Apple Intelligence. Add a Claude key in Settings instead." }
                if r.contains("modelNotReady") { return "Apple Intelligence is still downloading. Try again later." }
                return "Apple Intelligence is unavailable (\(r))."
            }
        }
        return "On-device AI needs iOS 26 or later. Add a Claude key in Settings instead."
        #else
        return "On-device AI needs iOS 26 or later. Add a Claude key in Settings instead."
        #endif
    }

    static func model() throws -> TextModel {
        if let reason = unavailableReason { throw TextModelError.unavailable(reason) }
        #if canImport(FoundationModels)
        if #available(iOS 26.0, macOS 26.0, *) { return AppleTextModel() }
        #endif
        throw TextModelError.unavailable("On-device AI needs iOS 26 or later.")
    }
}

#if canImport(FoundationModels)
@available(iOS 26.0, macOS 26.0, *)
struct AppleTextModel: TextModel {
    /// ~4,096 tokens total per session; leave room for the answer (≈3 chars per token, conservatively).
    var maxPromptCharacters: Int { 7_500 }

    func respond(instructions: String, prompt: String) async throws -> String {
        // A fresh session per prompt keeps each call within the context window.
        let session = LanguageModelSession(instructions: instructions)
        do {
            let response = try await session.respond(to: prompt)
            return response.content
        } catch {
            let d = String(describing: error)
            if d.contains("exceededContextWindowSize") || d.contains("contextSizeExceeded") { throw TextModelError.contextTooLong }
            throw error
        }
    }
}
#endif
