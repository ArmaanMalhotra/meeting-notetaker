import AVFoundation
import Foundation
import NotepadCore
import Speech

/// Live, on-device transcription with Apple's Speech framework (SFSpeechRecognizer).
/// Recognition tasks are restarted every ~50 s (long tasks degrade), and each final result is split
/// into sentence-sized `Segment`s timed against the recording clock.
final class LiveTranscriber: ObservableObject {
    @Published private(set) var segments: [Segment] = []
    @Published private(set) var volatileText = ""
    @Published private(set) var available = true
    @Published private(set) var statusMessage: String?

    /// Returns the current recording time in seconds (audio written so far).
    var clock: () -> TimeInterval = { 0 }

    private let recognizer: SFSpeechRecognizer?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var taskStart: TimeInterval = 0
    private var restartTimer: Timer?
    private var running = false
    private var generation = 0
    private let lock = NSLock()

    init(locale: Locale = Locale.current) {
        recognizer = SFSpeechRecognizer(locale: locale) ?? SFSpeechRecognizer(locale: Locale(identifier: "en-US"))
    }

    static func requestPermission() async -> Bool {
        await withCheckedContinuation { c in
            SFSpeechRecognizer.requestAuthorization { c.resume(returning: $0 == .authorized) }
        }
    }

    /// Clears everything from the previous recording.
    func reset() {
        generation += 1
        task?.cancel(); task = nil
        lock.lock(); request = nil; lock.unlock()
        segments = []; volatileText = ""; statusMessage = nil; available = true
    }

    func start(existing: [Segment] = []) {
        segments = existing
        // Privacy: only ever transcribe on the device. Server-based recognition would send audio to Apple,
        // which the app promises not to do. Without on-device support we record audio only.
        guard let r = recognizer, r.isAvailable, r.supportsOnDeviceRecognition else {
            available = false
            statusMessage = "Live transcript isn't available on this iPhone for your language (it only runs on-device, for privacy). Audio is still recorded — you can transcribe it afterwards with Deepgram from the meeting's ••• menu."
            return
        }
        running = true
        startTask()
        restartTimer = Timer.scheduledTimer(withTimeInterval: 50, repeats: true) { [weak self] _ in self?.rotate() }
    }

    /// Feed microphone buffers (called from the audio thread).
    func append(_ buffer: AVAudioPCMBuffer) {
        lock.lock(); let r = request; lock.unlock()
        r?.append(buffer)
    }

    /// Ends recognition, waits briefly for the last result, then calls `completion` with the final segments.
    func stop(completion: (([Segment]) -> Void)? = nil) {
        running = false
        restartTimer?.invalidate(); restartTimer = nil
        lock.lock(); let r = request; lock.unlock()
        r?.endAudio()
        let gen = generation
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in
            // A new recording started meanwhile: don't touch its task or segments.
            guard let self = self, self.generation == gen else { return }
            self.task?.cancel(); self.task = nil
            self.commitVolatile()
            completion?(self.segments)
        }
    }

    private func startTask() {
        guard running, let recognizer = recognizer else { return }
        let req = SFSpeechAudioBufferRecognitionRequest()
        req.shouldReportPartialResults = true
        req.requiresOnDeviceRecognition = true   // private + no time limit (start() checked support)
        req.addsPunctuation = true
        lock.lock(); request = req; lock.unlock()
        taskStart = clock()
        let start = taskStart
        let gen = generation
        task = recognizer.recognitionTask(with: req) { [weak self] result, error in
            guard let self = self else { return }
            if let result = result {
                DispatchQueue.main.async {
                    guard self.generation == gen else { return }   // late result from a previous recording
                    if result.isFinal {
                        self.commit(result.bestTranscription, offset: start)
                        self.volatileText = ""
                    } else {
                        self.volatileText = result.bestTranscription.formattedString
                    }
                }
            }
            if error != nil, result == nil {
                // e.g. silence timeouts — just start a fresh task while still recording
                // Wait a second so a recognizer that fails instantly (offline, no on-device model) can't spin.
                DispatchQueue.main.asyncAfter(deadline: .now() + 1) { if self.running && self.request === req { self.rotate() } }
            }
        }
    }

    /// Finish the current task (its final result is committed) and start a new one.
    private func rotate() {
        guard running else { return }
        lock.lock(); let old = request; lock.unlock()
        old?.endAudio()
        startTask()
    }

    private func commitVolatile() {
        let t = volatileText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return }
        segments.append(Segment(idx: segments.count, start: taskStart, end: clock(), speaker: nil, text: t))
        volatileText = ""
    }

    /// Split a final transcription into sentences using word timings.
    private func commit(_ t: SFTranscription, offset: TimeInterval) {
        var words: [SFTranscriptionSegment] = []
        func flush() {
            guard let first = words.first, let last = words.last else { return }
            let text = words.map { $0.substring }.joined(separator: " ")
            segments.append(Segment(idx: segments.count, start: offset + first.timestamp,
                                    end: offset + last.timestamp + last.duration, speaker: nil, text: text))
            words = []
        }
        for w in t.segments {
            words.append(w)
            if let c = w.substring.last, ".?!".contains(c) { flush() } else if words.count >= 40 { flush() }
        }
        flush()
        if t.segments.isEmpty {
            let s = t.formattedString.trimmingCharacters(in: .whitespacesAndNewlines)
            if !s.isEmpty { segments.append(Segment(idx: segments.count, start: offset, end: clock(), speaker: nil, text: s)) }
        }
    }
}
