import Foundation

/// Optional cloud transcription with speaker labels (Deepgram Nova-3, the user's own key).
public struct DeepgramClient {
    public var apiKey: String
    public var session: URLSession
    public init(apiKey: String, session: URLSession = .shared) { self.apiKey = apiKey; self.session = session }

    public static func requestURL(language: String? = nil) -> URL {
        var c = URLComponents(string: "https://api.deepgram.com/v1/listen")!
        var items = [("model", "nova-3"), ("diarize", "true"), ("utterances", "true"), ("smart_format", "true"), ("punctuate", "true")]
        if let l = language { items.append(("language", l)) } else { items.append(("detect_language", "true")) }
        c.queryItems = items.map { URLQueryItem(name: $0.0, value: $0.1) }
        return c.url!
    }

    public func transcribe(fileURL: URL, language: String? = nil) async throws -> [Segment] {
        var req = URLRequest(url: DeepgramClient.requestURL(language: language))
        req.httpMethod = "POST"
        req.timeoutInterval = 900
        req.setValue("Token \(apiKey)", forHTTPHeaderField: "Authorization")
        req.setValue("audio/mp4", forHTTPHeaderField: "Content-Type")
        let (data, resp) = try await session.upload(for: req, fromFile: fileURL)
        let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(code) else {
            throw ClaudeClient.ClientError.http(code, "Deepgram: " + String(decoding: data.prefix(300), as: UTF8.self))
        }
        return try DeepgramClient.parse(data)
    }

    public static func parse(_ data: Data) throws -> [Segment] {
        guard let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let results = obj["results"] as? [String: Any] else { throw ClaudeClient.ClientError.badResponse("Deepgram") }
        var out: [Segment] = []
        for u in (results["utterances"] as? [[String: Any]]) ?? [] {
            let text = ((u["transcript"] as? String) ?? "").trimmingCharacters(in: .whitespaces)
            guard !text.isEmpty else { continue }
            let spk = (u["speaker"] as? Int).map { "Speaker \($0 + 1)" }
            out.append(Segment(idx: out.count, start: u["start"] as? Double, end: u["end"] as? Double, speaker: spk, text: text))
        }
        return out
    }
}
