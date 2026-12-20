# Your tasklist: the steps only a human can do

Claude wrote and tested everything that can be done without your accounts, your password or your phone. What's left needs you, because it involves an Apple ID, an admin password, a physical iPhone, or money.

Total time: about half a day, mostly waiting for downloads. Cost: $0 to run on your own phone. Detailed click-by-click help is in [SETUP_CHECKLIST.md](SETUP_CHECKLIST.md).

## Must do: get it onto your iPhone (free)

1. ☐ **Free up disk space** to at least 40 GB free (60 GB is comfortable).
   - Check in System Settings → General → Storage.
2. ☐ **Get Xcode.** Pick one:
   - **Recommended:** upgrade macOS (System Settings → General → Software Update; needs your Mac password), then install Xcode from the Mac App Store.
   - **Faster:** download Xcode 26.x from https://developer.apple.com/download/all. It runs on macOS 15.6 or later.
   - Either way: open Xcode once, accept the licence, and tick **iOS**.
3. ☐ **Sign in to Xcode** with your Apple ID: Xcode → Settings → Accounts → **+**. A free account works.
4. ☐ **Prepare the iPhone:**
   - Plug it in and tap **Trust**.
   - Turn on Settings → Privacy & Security → **Developer Mode**. The phone restarts.
5. ☐ **Open the app in Xcode:**
   - Double-click `ios/Notepad.xcodeproj`.
   - In Signing & Capabilities, tick *Automatically manage signing* and choose your team.
   - Pick your iPhone at the top and press **▶**.
   - On the phone: Settings → General → VPN & Device Management → trust yourself as a developer.
6. ☐ **If the build shows red errors, paste them into Claude Code.** This is the one part that couldn't be tested here: the iPhone-only code has never been through Xcode. Expect a round or two of fixes.

## Should do: turn on the good AI (≈ a few cents per meeting)

7. ☐ **Anthropic (Claude) key:**
   - Make an account at https://platform.claude.com and add ~$5 credit.
   - Create an API key and paste it into the app under Settings → Claude.
   - Switch "AI engine" to Claude.
   - For the prompt-lab on your Mac, `ant auth login` signs in without a key.
8. ☐ *(Optional)* **Deepgram key** for "Speaker 1 / Speaker 2" labels. New accounts at https://deepgram.com get free credit. Paste it into Settings → Speaker labels.
9. ☐ *(Optional, free)* For on-device AI with no key, turn on **Apple Intelligence** on an iPhone that supports it (iPhone 15 Pro or newer, iOS 26+).

## Test it for real (only a phone can do this)

10. ☐ Record a 2-minute test and tap **Enhance**. Then check:
    - Your lines are dark and the AI lines grey.
    - Tapping a ▶ chip plays that moment.
11. ☐ **Reliability tests.** Note anything that breaks and tell Claude Code:
    - Lock the screen for 10 minutes while recording.
    - Take a phone call mid-recording.
    - Put AirPods in and out.
    - Force-quit the app mid-recording, then reopen it. You should see a "Recovered 1 recording" banner.

### Known gaps to check on the phone (tell Claude Code if you hit them)
- **Older iOS:** on iOS 17 or 18, if the app crashes immediately at launch with "Library not loaded: FoundationModels", ask Claude to weak-link that framework.
- **Deepgram:** after re-transcribing a meeting with Deepgram, tap **Regenerate**. Old enhanced notes still point at the previous transcript's timestamps.
- **Full storage:** if the phone runs out of space mid-recording, the timer freezes but no warning appears yet.

## Before going public

12. ☐ **Pick a real name.** "Granola" is trademarked. See [NAMING.md](NAMING.md).
    - Then ask Claude Code to rename the app, its bundle ID, the README and the icon.
13. ☐ **Fix the git author.** Commits currently say "Project Owner <owner@example.invalid>". Tell Claude Code which name and email to use (a GitHub "noreply" email keeps yours private).
14. ☐ **GitHub:**
    - Create a free account at https://github.com.
    - Run `brew install gh && gh auth login`.
    - Ask Claude Code to publish the repo. CI will then build the iPhone app on GitHub's Macs automatically.
15. ☐ *(Optional, $99/yr)* **Apple Developer Program** (https://developer.apple.com/programs/enroll, Individual). Only needed to share via TestFlight or publish on the App Store. Without it, apps installed from Xcode stop opening after 7 days until you press ▶ again.
16. ☐ *(If publishing)* A privacy policy URL (Claude Code can write one; host it free on GitHub Pages), screenshots, and App Store review.
