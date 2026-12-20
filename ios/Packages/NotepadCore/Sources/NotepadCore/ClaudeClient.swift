import Foundation

/// Minimal Claude Messages API client (raw HTTPS; there is no official Swift SDK).
/// The key is the user's own (bring-your-own-key), read from the Keychain by the app.
public struct ClaudeClient {
    public static let defaultModel = "claude-opus-5-5"
    public static let apiVersion = "2026-10-21"
    public static let fallbackBeta = "server-side-fallback-2026-07-01"
    public static let endpoint = URL(string: "https://api.anthropic.com/v1/messages")!

    public enum ClientError: Error, LocalizedError, Equatable {
        case missingKey
        case http(Int, String)
        case refusal(String?)
        case badResponse(String)
        public var errorDescription: String? {
            switch self {
            case .missingKey: return "Add your Claude API key in Settings to use Claude."
            case .http(let code, let msg):
                if code == 401 { return "Claude rejected the API key (401). Check it in Settings." }
                if code == 429 { return "Claude is rate-limiting requests. Try again in a minute." }
                return "Claude error \(code): \(msg)"
            case .refusal(let cat): return "Claude declined this request\(cat.map { " (\($0))" } ?? "")."
            case .badResponse(let m): return "Unexpected response from Claude: \(m)"
            }
        }
    }

    public struct Response {
        public var blocks: [PostProcess.TextBlock]
        public var model: String
        public var stopReason: String?
        public var inputTokens: Int
        public var outputTokens: Int
        public var text: String { blocks.map { $0.text }.joined() }
    }

    public var apiKey: String
    public var model: String
    public var session: URLSession

    public init(apiKey: String, model: String = ClaudeClient.defaultModel, session: URLSession = .shared) {
        self.apiKey = apiKey; self.model = model; self.session = session
    }

    /// Server-side refusal fallback is on by default except for Haiku (which has none).
    func usesFallback() -> Bool { !model.contains("haiku") }

    public func makeRequest(system: String, content: [[String: Any]], maxTokens: Int = 16000,
                            effort: String = "medium") throws -> URLRequest {
        var body: [String: Any] = [
            "model": model,
            "max_tokens": maxTokens,
            "system": system,
            "messages": [["role": "user", "content": content] as [String: Any]],
            "output_config": ["effort": effort],
        ]
        var req = URLRequest(url: ClaudeClient.endpoint)
        req.httpMethod = "POST"
        req.timeoutInterval = 600
        req.setValue("application/json", forHTTPHeaderField: "content-type")
        req.setValue(apiKey, forHTTPHeaderField: "x-api-key")
        req.setValue(ClaudeClient.apiVersion, forHTTPHeaderField: "anthropic-version")
        if usesFallback() {
            body["fallbacks"] = "default"
            req.setValue(ClaudeClient.fallbackBeta, forHTTPHeaderField: "anthropic-beta")
        }
        req.httpBody = try JSONSerialization.data(withJSONObject: body, options: [.sortedKeys])
        return req
    }

    public func send(system: String, content: [[String: Any]], maxTokens: Int = 16000, effort: String = "medium") async throws -> Response {
        guard !apiKey.trimmingCharacters(in: .whitespaces).isEmpty else { throw ClientError.missingKey }
        let req = try makeRequest(system: system, content: content, maxTokens: maxTokens, effort: effort)
        let (data, resp) = try await session.data(for: req)
        let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(code) else {
            let msg = ((try? JSONSerialization.jsonObject(with: data)) as? [String: Any])
                .flatMap { ($0["error"] as? [String: Any])?["message"] as? String } ?? String(decoding: data.prefix(300), as: UTF8.self)
            throw ClientError.http(code, msg)
        }
        return try ClaudeClient.parse(data)
    }

    /// Parses a Messages API response: text blocks + citations (content_block_location → segment indices).
    public static func parse(_ data: Data) throws -> Response {
        guard let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let content = obj["content"] as? [[String: Any]] else {
            throw ClientError.badResponse(String(decoding: data.prefix(200), as: UTF8.self))
        }
        let stop = obj["stop_reason"] as? String
        if stop == "refusal" {
            let cat = (obj["stop_details"] as? [String: Any])?["category"] as? String
            throw ClientError.refusal(cat)
        }
        var blocks: [PostProcess.TextBlock] = []
        for b in content where (b["type"] as? String) == "text" {
            var cited = Set<Int>()
            for c in (b["citations"] as? [[String: Any]]) ?? [] {
                guard (c["type"] as? String) == "content_block_location", let start = c["start_block_index"] as? Int else { continue }
                var end = (c["end_block_index"] as? Int) ?? start + 1
                if end <= start { end = start + 1 }      // end index is exclusive
                cited.formUnion(start..<end)
            }
            blocks.append(PostProcess.TextBlock(text: (b["text"] as? String) ?? "", citedSegments: cited))
        }
        let usage = obj["usage"] as? [String: Any]
        return Response(blocks: blocks, model: (obj["model"] as? String) ?? "", stopReason: stop,
                        inputTokens: (usage?["input_tokens"] as? Int) ?? 0, outputTokens: (usage?["output_tokens"] as? Int) ?? 0)
    }
}
