import AVFoundation
import Foundation

/// Plays a meeting's recording; tapping a citation or transcript line seeks here.
final class AudioPlayer: ObservableObject {
    @Published private(set) var isPlaying = false
    @Published private(set) var currentTime: TimeInterval = 0
    @Published private(set) var duration: TimeInterval = 0
    @Published var rate: Float = 1.0 { didSet { player?.rate = rate } }

    private var player: AVAudioPlayer?
    private var timer: Timer?

    func load(_ url: URL?) {
        stop()
        guard let url = url, FileManager.default.fileExists(atPath: url.path) else { player = nil; duration = 0; return }
        player = try? AVAudioPlayer(contentsOf: url)
        player?.enableRate = true
        player?.prepareToPlay()
        duration = player?.duration ?? 0
        currentTime = 0
    }

    var hasAudio: Bool { player != nil }

    func toggle() { isPlaying ? pause() : play() }

    func play() {
        guard let p = player else { return }
        #if os(iOS)
        // Never switch categories while a recording is running: .playback would cut off the microphone.
        let session = AVAudioSession.sharedInstance()
        if session.category != .playAndRecord {
            try? session.setCategory(.playback, mode: .spokenAudio)
            try? session.setActive(true)
        }
        #endif
        p.rate = rate
        p.play()
        isPlaying = true
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in
            guard let self = self, let p = self.player else { return }
            self.currentTime = p.currentTime
            if !p.isPlaying { self.isPlaying = false; self.timer?.invalidate() }
        }
    }

    func pause() { player?.pause(); isPlaying = false; timer?.invalidate() }

    func stop() { player?.stop(); isPlaying = false; timer?.invalidate(); currentTime = 0 }

    /// Jump to a moment (a second early, so the sentence isn't clipped) and play.
    func seek(to seconds: TimeInterval, autoplay: Bool = true) {
        guard let p = player else { return }
        p.currentTime = max(0, min(seconds - 1, p.duration))
        currentTime = p.currentTime
        if autoplay { play() }
    }

    func skip(_ delta: TimeInterval) { seek(to: (player?.currentTime ?? 0) + delta + 1, autoplay: isPlaying) }
}
