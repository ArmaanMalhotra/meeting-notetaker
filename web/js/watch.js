// Watches a live recording for the two silent failures users complain about most:
// a muted / wrong microphone (no sound at all), and sound with no words coming out of the transcriber.
// Pure logic (no DOM), so it can be tested without a microphone.

export class RecordingWatch {
  /**
   * @param {{silentAfter?: number, noWordsAfter?: number, silentLevel?: number}} opts seconds / meter level (0–1)
   */
  constructor({ silentAfter = 15, noWordsAfter = 90, silentLevel = 0.01 } = {}) {
    Object.assign(this, { silentAfter, noWordsAfter, silentLevel });
    this.reset(0);
  }

  /** Call when recording starts or resumes (pauses don't count as silence). */
  reset(t) { this.lastSound = t; this.lastWords = t; this.state = "ok"; }

  /** A transcript segment (or interim text) arrived. */
  words(t) { this.lastWords = t; }

  /**
   * Feed a meter reading at time t (seconds). Returns "silent" | "no-words" | "ok" when the state changes,
   * or null when it doesn't — so the caller warns once, and clears the warning once.
   */
  level(v, t) {
    if (v > this.silentLevel) this.lastSound = t;
    let next = "ok";
    if (t - this.lastSound >= this.silentAfter) next = "silent";
    else if (t - this.lastWords >= this.noWordsAfter) next = "no-words";
    if (next === this.state) return null;
    this.state = next;
    return next;
  }
}

export const WATCH_MESSAGES = {
  silent: "🎙 Your microphone has been silent for a while. Check it isn't muted and that the right mic is chosen (browser address bar → microphone). The recording is still running.",
  "no-words": "We can hear sound but no words have been transcribed for a while. You can keep going: your audio is being recorded, and when you stop it can be turned into text on this device.",
};
