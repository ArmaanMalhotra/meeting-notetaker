# Week 0 setup checklist (non-programmer edition)

Do these in order. ☐ = to do. Each step says roughly how long it takes. Stuck? Paste the error or a screenshot into Claude Code.

> Check your Mac first: Apple menu → About This Mac (macOS version) and System Settings → General → Storage (free space). The newest Xcode needs a recent macOS and ~40 GB free.
>
> **Shortcut if you'd rather not upgrade macOS yet:** sign in at https://developer.apple.com/download/all with your Apple ID and download **Xcode 26.x**, which still runs on macOS 15.6+.
> - Unzip it into Applications.
> - You still need ~25 GB free.
> - If your iPhone runs a newer iOS than that Xcode knows about, it may refuse to install the app on the phone. If so, do the full upgrade.

> **The free route:** you don't need the $99 Apple Developer Program to run the app on your own iPhone. A free Apple ID works, but the app stops opening after 7 days until you press ▶ in Xcode again. The $99 program is only needed for TestFlight (sharing with others) and the App Store.

## Day 1: accounts and Mac prep

- ☐ *(Optional — only for TestFlight/App Store)* **Enrol in the Apple Developer Program** (15 min, then 1–3 days waiting for approval). Go to https://developer.apple.com/programs/enroll and choose **Individual**, $99/year.
- ☐ **Back up your Mac** with Time Machine (an external drive) before the macOS upgrade.
- ☐ **Free up disk space until you have 60 GB or more free.** Check in System Settings → General → Storage.
  - Easy wins: Photos and videos (move them to iCloud or an external drive), the Downloads folder, the Trash, unused apps, old iPhone backups (Storage → iOS Files).
- ☐ **Upgrade macOS** in System Settings → General → Software Update. Install the newest macOS (27 at the time of writing). Takes 1–2 hours.
- ☐ After the upgrade, turn on **Apple Intelligence & Siri** in System Settings. The app's free on-device AI needs it, including when testing in the simulator.
- ☐ *(Optional)* **Claude plan:** Claude Max ($100/mo) helps for long build sessions with Claude Code.

## Day 2: install the tools

- ☐ **Xcode** (1 hour; it's large). Get it from the Mac App Store. Open it once, accept the licence, and tick **iOS** when it asks which platforms to download.
- ☐ In Xcode, go to Settings → Accounts → **+** and sign in with your Apple ID.
- ☐ In Xcode, go to Settings → Intelligence and allow external agents / Model Context Protocol **"While Xcode is open"**. This lets Claude Code drive Xcode.
- ☐ Open **Terminal** (⌘+Space, type "Terminal"). Paste these one at a time:
  1. Homebrew, a tool installer:
     `/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"`
     Then run the 2–3 "Next steps" lines it prints.
  2. `brew install node gh`
  3. Create a free account at https://github.com, then run `gh auth login`.

## Day 3: connect Claude Code to Xcode

Paste these in Terminal (or ask Claude Code to walk you through them):
- ☐ `claude plugin install xcode@claude-plugins-official`: Apple's official Xcode plugin (skills + build/run/test tools). Accept the prompt.
- ☐ `claude mcp add MobileBuildMCP -s user -- npx -y mobilebuildmcp@latest mcp`: builds, simulator screenshots and phone logs without opening Xcode.
- ☐ Inside Claude Code, type `/plugin marketplace add NSHipster/sosumi.ai`, then `/plugin install sosumi@sosumi-ai`. This gives Claude up-to-date Apple documentation.
- ☐ Restart Claude Code and type `/mcp`. You should see `xcode`, `MobileBuildMCP` and `sosumi`.

## Day 3–4: first app on your iPhone (do this by hand once)

- ☐ Plug your iPhone into the Mac and tap **Trust**.
- ☐ On the iPhone, go to Settings → Privacy & Security → **Developer Mode** → On. The phone restarts.
- ☐ The app is already written. Double-click **`ios/Notepad.xcodeproj`** to open it in Xcode.
- ☐ Set up signing:
  - Click the blue **Notepad** project in the left sidebar, then the **Notepad** target, then **Signing & Capabilities**.
  - Tick "Automatically manage signing" and pick your Team (your name, "Personal Team" is fine).
  - If it complains the bundle identifier is taken, change the last part of it to anything unique.
- ☐ At the top of the window, pick your iPhone as the destination and press **▶**. If the build fails, paste the red errors into Claude Code. Some first-build errors are expected: the iPhone-only code has never been compiled.
  - On the iPhone: Settings → General → VPN & Device Management → trust your developer certificate.
- ☐ 🎉 Your own app on your own phone.

## Prompt lab (can start today, before any of the above)

- ☐ Create an Anthropic Console account. Then either:
  - run `ant auth login` (browser sign-in), **or**
  - create an API key at https://platform.claude.com and add ~$5 of credit.
- ☐ Optional: a Deepgram account (https://deepgram.com, $200 free credit) for transcripts with speaker labels.
- ☐ Follow `prompt-lab/README.md` to enhance your first real recording.

> ⚠️ If Claude Code ever warns that its own login is expiring, run `/login` before continuing. Otherwise it may switch to your Console sign-in and bill the conversation there.

## Before recording anyone

- ☐ Tell people you're recording and taking AI notes. About 11–13 US states require **everyone's** consent.
- ☐ For classes, you need the instructor's permission, and recordings are for personal use only. Some schools (e.g. many law schools) ban recording outright.
