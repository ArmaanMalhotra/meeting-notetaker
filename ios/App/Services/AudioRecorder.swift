import AVFoundation
import Foundation
import NotepadCore

/// Records the microphone to crash-safe 60-second PCM segment files, then merges them into one .m4a.
///
/// Design (see docs/ARCHITECTURE.md):
/// - Built-in mic preferred (AirPods only hear the wearer in a room).
/// - Pause keeps the engine running and simply drops samples — iOS won't let a background app restart
///   the mic, so this is what makes resume-from-lock-screen work.
/// - Phone calls / Siri interrupt: we pause, then retry resuming with backoff when the interruption ends.
/// - Route changes (AirPods in/out) reinstall the tap.
/// - Each segment is a separate .caf, so a crash loses at most the segment being written.
final class AudioRecorder: ObservableObject {
    enum State: Equatable { case idle, recording, paused, interrupted }

    @Published private(set) var state: State = .idle
    @Published private(set) var level: Float = 0          // 0…1, for the meter
    @Published private(set) var inputName: String = ""
    @Published private(set) var elapsed: TimeInterval = 0  // seconds of audio written

    /// Native-format buffers for the live transcriber (called on the audio thread).
    var onBuffer: ((AVAudioPCMBuffer) -> Void)?
    /// Called when a new 60 s segment starts (e.g. to save the journal).
    var onSegmentRolled: (() -> Void)?

    static let fileFormat = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16_000, channels: 1, interleaved: true)!
    static let segmentSeconds: Double = 60

    private var engine = AVAudioEngine()   // recreated per recording and after a media-services reset
    private let ioQueue = DispatchQueue(label: "recorder.io")
    private var converter: AVAudioConverter?
    private var file: AVAudioFile?
    private var segmentIndex = 0
    private var framesInSegment: AVAudioFramePosition = 0
    private var framesTotal: AVAudioFramePosition = 0
    private var dropping = false   // paused: keep the mic open, drop samples
    private var pausedBeforeInterruption = false
    private var root: URL = URL(fileURLWithPath: NSTemporaryDirectory())
    private var meetingID = ""
    private var observers: [NSObjectProtocol] = []

    // MARK: - permissions

    static func requestMicrophonePermission() async -> Bool {
        #if os(iOS)
        return await AVAudioApplication.requestRecordPermission()   // iOS 17+ (our minimum)
        #else
        return true
        #endif
    }

    // MARK: - control

    func start(meetingID: String, root: URL) throws {
        guard state == .idle else { return }
        self.meetingID = meetingID
        self.root = root
        segmentIndex = 0; framesInSegment = 0; framesTotal = 0; elapsed = 0; dropping = false
        engine = AVAudioEngine()   // a fresh engine picks up the current hardware format
        try FileManager.default.createDirectory(at: RecordingJournal.directory(for: meetingID, in: root), withIntermediateDirectories: true)
        try configureSession()
        try openNextSegment()
        try installTapAndStart()
        observe()
        state = .recording
    }

    func pause() {
        guard state == .recording else { return }
        dropping = true
        state = .paused
    }

    func resume() {
        if state == .paused { dropping = false; state = .recording; return }
        if state == .interrupted { pausedBeforeInterruption = false; tryResumeAfterInterruption(attempt: 0) }
    }

    /// Stops and returns the segment files written (in order).
    @discardableResult
    func stop() -> [URL] {
        guard state != .idle else { return [] }
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
        ioQueue.sync { self.file = nil }
        observers.forEach { NotificationCenter.default.removeObserver($0) }
        observers = []
        #if os(iOS)
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        #endif
        state = .idle
        level = 0
        return RecordingJournal.segmentFiles(meetingID: meetingID, in: root)
    }

    // MARK: - setup

    private func configureSession() throws {
        #if os(iOS)
        let s = AVAudioSession.sharedInstance()
        try s.setCategory(.playAndRecord, mode: .default, options: [.allowBluetoothA2DP, .defaultToSpeaker])
        if let builtIn = s.availableInputs?.first(where: { $0.portType == .builtInMic }) {
            try? s.setPreferredInput(builtIn)
        }
        try? s.setPrefersNoInterruptionsFromSystemAlerts(true)
        try s.setActive(true)
        inputName = s.currentRoute.inputs.first?.portName ?? "Microphone"
        #else
        inputName = "Microphone"
        #endif
    }

    private func installTapAndStart() throws {
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { throw RecorderError.noInput }
        input.removeTap(onBus: 0)      // remove the old tap before swapping the converter it uses
        converter = AVAudioConverter(from: format, to: AudioRecorder.fileFormat)
        input.installTap(onBus: 0, bufferSize: 4096, format: format) { [weak self] buffer, _ in
            self?.handle(buffer)
        }
        engine.prepare()
        try engine.start()
    }

    private func openNextSegment() throws {
        segmentIndex += 1
        framesInSegment = 0
        let url = RecordingJournal.segmentURL(segmentIndex, meetingID: meetingID, in: root)
        let f = AudioRecorder.fileFormat
        file = try AVAudioFile(forWriting: url, settings: f.settings, commonFormat: .pcmFormatInt16, interleaved: true)
    }

    // MARK: - audio thread

    private func handle(_ buffer: AVAudioPCMBuffer) {
        if dropping { DispatchQueue.main.async { self.level = 0 }; return }
        onBuffer?(buffer)
        let rms = AudioRecorder.rms(buffer)
        guard let converter = converter else { return }
        let ratio = AudioRecorder.fileFormat.sampleRate / buffer.format.sampleRate
        let capacity = AVAudioFrameCount(Double(buffer.frameLength) * ratio) + 1024
        guard let out = AVAudioPCMBuffer(pcmFormat: AudioRecorder.fileFormat, frameCapacity: capacity) else { return }
        var fed = false
        var error: NSError?
        converter.convert(to: out, error: &error) { _, status in
            if fed { status.pointee = .noDataNow; return nil }
            fed = true
            status.pointee = .haveData
            return buffer
        }
        guard error == nil, out.frameLength > 0 else { return }
        ioQueue.async { self.write(out) }
        DispatchQueue.main.async { self.level = min(1, rms * 8) }
    }

    private func write(_ out: AVAudioPCMBuffer) {
        guard let file = file else { return }
        do {
            try file.write(from: out)
            framesInSegment += AVAudioFramePosition(out.frameLength)
            framesTotal += AVAudioFramePosition(out.frameLength)
            let seconds = Double(framesTotal) / AudioRecorder.fileFormat.sampleRate
            DispatchQueue.main.async { self.elapsed = seconds }
            if Double(framesInSegment) >= AudioRecorder.segmentSeconds * AudioRecorder.fileFormat.sampleRate {
                self.file = nil                       // closes and finalizes the segment
                try openNextSegment()
                DispatchQueue.main.async { self.onSegmentRolled?() }
            }
        } catch {
            NSLog("Recorder write failed: \(error)")
        }
    }

    static func rms(_ buffer: AVAudioPCMBuffer) -> Float {
        guard let data = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return 0 }
        var sum: Float = 0
        let n = Int(buffer.frameLength)
        for i in stride(from: 0, to: n, by: 4) { sum += data[i] * data[i] }
        return sqrt(sum / Float(max(1, n / 4)))
    }

    // MARK: - interruptions & route changes

    private func observe() {
        let nc = NotificationCenter.default
        observers.append(nc.addObserver(forName: .AVAudioEngineConfigurationChange, object: nil, queue: .main) { [weak self] note in
            guard let self = self, self.state == .recording || self.state == .paused,
                  (note.object as? AVAudioEngine) === self.engine else { return }
            do {
                try self.installTapAndStart()      // AirPods in/out, etc.
            } catch {
                // Never show "Recording" while nothing is captured: treat it like an interruption and retry.
                self.enterInterrupted()
                self.tryResumeAfterInterruption(attempt: 1)
            }
            self.refreshInputName()
        })
        #if os(iOS)
        observers.append(nc.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
            guard let self = self, self.state != .idle,
                  let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
                  let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }
            if type == .began {
                self.enterInterrupted()
            } else {
                self.tryResumeAfterInterruption(attempt: 0)
            }
        })
        observers.append(nc.addObserver(forName: AVAudioSession.mediaServicesWereResetNotification, object: nil, queue: .main) { [weak self] _ in
            guard let self = self, self.state != .idle else { return }
            self.enterInterrupted()
            // Apple: after a media-services reset, all audio objects must be recreated.
            self.engine.inputNode.removeTap(onBus: 0)
            self.engine = AVAudioEngine()
            try? self.configureSession()
            self.tryResumeAfterInterruption(attempt: 0)
        })
        observers.append(nc.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main) { [weak self] _ in
            self?.refreshInputName()
        })
        #endif
    }

    /// Remember whether the user had paused, so a phone call ending never silently resumes recording.
    private func enterInterrupted() {
        if state != .interrupted { pausedBeforeInterruption = (state == .paused) }
        state = .interrupted
    }

    private func refreshInputName() {
        #if os(iOS)
        inputName = AVAudioSession.sharedInstance().currentRoute.inputs.first?.portName ?? "Microphone"
        #endif
    }

    /// Calls don't always send an "ended" event with shouldResume, so retry a few times with backoff.
    private func tryResumeAfterInterruption(attempt: Int) {
        let delays: [Double] = [0, 0.5, 1.5, 3, 6]
        guard state == .interrupted, attempt < delays.count else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + delays[attempt]) { [weak self] in
            guard let self = self, self.state == .interrupted else { return }
            do {
                #if os(iOS)
                try AVAudioSession.sharedInstance().setActive(true)
                #endif
                if !self.engine.isRunning { try self.installTapAndStart() }
                self.dropping = self.pausedBeforeInterruption
                self.state = self.pausedBeforeInterruption ? .paused : .recording
            } catch {
                self.tryResumeAfterInterruption(attempt: attempt + 1)
            }
        }
    }

    enum RecorderError: LocalizedError {
        case noInput
        var errorDescription: String? { "No microphone input is available." }
    }

    // MARK: - finishing

    /// Merges segment files into one AAC .m4a (≈ 15 MB/hour). Unreadable (crash-truncated) segments are skipped.
    static func merge(_ segments: [URL], into dest: URL) throws {
        try? FileManager.default.removeItem(at: dest)
        let settings: [String: Any] = [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 16_000,
                                       AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 32_000]
        var writer: AVAudioFile?
        for url in segments {
            guard let reader = try? AVAudioFile(forReading: url), reader.length > 0 else { continue }
            if writer == nil {
                writer = try AVAudioFile(forWriting: dest, settings: settings, commonFormat: .pcmFormatFloat32, interleaved: false)
            }
            guard let buf = AVAudioPCMBuffer(pcmFormat: reader.processingFormat, frameCapacity: 16_000 * 10) else { continue }
            while reader.framePosition < reader.length {
                do { try reader.read(into: buf) } catch { break }
                if buf.frameLength == 0 { break }
                try writer?.write(from: buf)
            }
        }
        if writer == nil { throw RecorderError.noInput }
    }
}
