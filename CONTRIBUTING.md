# Contributing to OP

Thanks for helping make OP better! This project intentionally stays **lightweight and dependency-minimal** (zero npm packages on the server, no Gradle on Android).

## Ways to Contribute

- **Cross-platform support:** macOS / Linux equivalents for `door.js`, `start.js`, and optional desktop control.
- **More AI backends:** Clean adapters alongside Claude (`server/find.js`) and Antigravity (`server/agy.js`).
- **UI & accessibility polish:** Improvements to `app/` (keep touch targets ≥ 44 px, contrast ≥ 4.5:1, light + dark mode, reduced-motion support).
- **Tests & reliability:** More offline tests for `server/` and `android/test/`.
- **Docs & onboarding:** Clearer setup guides, troubleshooting tips, and screenshots.

## Local Development Setup

You don't need Claude, Antigravity, or Tailscale just to work on the UI or run unit tests.

```powershell
# 1. Fork and clone
git clone https://github.com/<your-username>/op-phone-assistant.git
cd op-phone-assistant

# 2. Create a feature branch
git checkout -b feat/your-feature-name
```

To run the full app locally, follow the Quick Start in [README.md](README.md).

## Running Checks Before Opening a PR

```powershell
# UI syntax checks
node --check app/app.js
node --check app/body.js

# Server tests (offline, zero token cost)
node server/router.test.js
node server/light.test.js

# Android reminder scheduling test (JDK 11+)
javac -d android/tmp android/src/app/op/phone/Plan.java android/test/PlanTest.java
java -cp android/tmp app.op.phone.PlanTest
```

On Windows, you can also run `node server/queue.test.js` to verify job queueing with a mock agent.

## Design & Security Guardrails

Please preserve these invariants in pull requests:

1. **Localhost binding:** `server.js` must stay bound to `127.0.0.1` only.
2. **No silent approvals:** Don't bypass phone pairing, the approval flow, or Antigravity's `PreToolUse` forced-ask hook (`server/agy.js`).
3. **Desktop safety (`hands.js` / `hands.cs`):** Keep non-approved app blackout, sensitive-field blocking, and mouse/keyboard abort intact.
4. **No secrets or personal data:** Never commit `private/`, `data/`, signing keys, API keys, or APKs.
5. **Keep it lean:** Avoid adding heavy npm dependencies or Gradle unless there is a clear, discussed reason.
6. **UI essentials:** Keep `works()`, `connect()`, the pairing form, and approval cards functional in `app/app.js`.

## Pull Request Process

1. Open an issue first for large changes or architecture shifts.
2. Keep PRs focused and small — one feature or fix per PR.
3. Explain **what changed**, **why**, and **how you tested it** (include screenshots/GIFs for UI changes).
4. Make sure CI passes before requesting review.
