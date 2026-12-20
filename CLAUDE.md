# CLAUDE.md

Read [AGENTS.md](AGENTS.md). It holds the rules for every AI coding agent in this repo. This file adds only notes specific to Claude Code.

- The project owner is **not a programmer**. Explain in plain English what you changed and how to check it. Ask for a screenshot or test output rather than assuming something works.
- Use plan mode for any feature bigger than a one-file fix.
- Commit after each working step with a clear message. Never push to GitHub until the owner has picked a public name (see `docs/NAMING.md`).
- Check any Apple API newer than your training data (iOS 26/27, Xcode 27) with the Sosumi / Apple docs MCP before writing code. Don't trust memory for SpeechAnalyzer, Foundation Models, ActivityKit or App Intents.
- Claude API code (prompt-lab, LLMCloud adapter): model IDs and request shapes come from the `claude-api` skill, never from memory. The default model is `claude-opus-5-5`; the owner can switch it per run.
