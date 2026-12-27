<p align="center">
  <img src="assets/op-latest-dark.png" alt="OP — Latest UI (Talk screen with Claude / Antigravity toggle, live particle body, and OP / Work / Board / Agents navigation)" width="360">
</p>

<p align="center">
  <a href="https://github.com/Adityarana002/op-phone-assistant/actions/workflows/ci.yml"><img src="https://github.com/Adityarana002/op-phone-assistant/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/license-MIT-4ade9a" alt="MIT License">
  <img src="https://img.shields.io/badge/server-zero%20npm%20deps-6ea8ff" alt="Zero npm dependencies">
  <img src="https://img.shields.io/badge/android-no%20Gradle%20(~55%20KB)-c0a6ff" alt="No Gradle Android shell">
  <img src="https://img.shields.io/badge/network-Tailscale%20%2B%20127.0.0.1-ffd166" alt="Tailscale + localhost">
</p>

# OP — Local-First Voice & Agent Phone Assistant

**OP** is a private, local-first personal AI assistant that turns an Android phone into a voice-first command console for a Windows laptop running **Claude** and **Antigravity**.

Built with **zero npm dependencies** on the server, **no Gradle** for the Android shell, and a **Canvas particle UI** served live from the laptop over a private **Tailscale** network.

---

## How a Request Works (In 15 Seconds)

<p align="center">
  <img src="assets/op-3-how-it-works.png" alt="How OP fits together" width="100%">
</p>

1. You **speak or type** on your Android phone.
2. The request travels over your private **Tailscale** mesh network to your laptop (`127.0.0.1:8710`).
3. If the office is closed, **`door.js`** (the doorman) wakes it up automatically.
4. **`server.js`** picks the cheapest, fastest lane:
   - **Instant commands** (`instant.js`) — handled locally with **0 AI calls** (e.g., *"stop"*, *"read my to-dos"*).
   - **Small talk** (`light.js`) — routed to a lightweight lane with strict hallucination guards.
   - **Real work** (`router.js`) — sized (`small` / `normal` / `hard` / `toughest`) and run by **Claude**, with automatic failover to **Antigravity** (`agy.js`) if Claude hits its limit.
5. Anything risky (commands, file edits, desktop clicks) **waits for your tap** on an approval card on your phone.

### Safety & Approvals

Every action that changes files, runs commands, or touches your laptop waits for explicit approval on your phone — with one-tap **Stop** always in reach and your `private/` keys folder permanently blocked from AI file tools.

### Living Mood States

<p align="center">
  <img src="assets/op-moods.svg" alt="OP visual mood states" width="100%">
</p>

OP shifts its particle cloud (`app/body.js`) and accent color (`--mood` in `app/style.css`) to match what it is doing — so you can tell its state at a glance without reading logs.

---

## Highlights

- **Zero-dependency Node.js server** (`server/`) — HTTP server, SSE updates, pairing, approval queue, job scheduler, and MCP bridge using only Node.js built-ins.
- **No-Gradle Android shell** (`android/`) — Compiled directly with `aapt2`, `javac`, `d8`, `zipalign`, and `apksigner` into a tiny ~55 KB APK with built-in self-updates.
- **Living particle UI** (`app/`) — Responsive HTML/CSS/JS interface with an animated dot-cloud body (`body.js`) that shifts shape and color by state (`ready`, `listen`, `plan`, `work`, `ask`, `talk`, `done`, `off`). Supports light/dark mode and reduced motion.
- **Dual-AI routing & automatic failover** (`server/router.js`, `server/agy.js`) — Uses Claude by default with automatic task-size routing (`small`, `normal`, `hard`, `toughest`) and hands over to Antigravity (via ACP JSON-RPC) if Claude hits its usage limit.
- **Low-latency small talk & instant commands** (`server/instant.js`, `server/light.js`) — Handles simple commands locally with zero AI calls and routes plain chit-chat to a lightweight lane with strict hallucination guards.
- **Full voice loop (English, Hindi & Hinglish)** — Always-open Android microphone pipe (`Mic.java`) that avoids speech-service chime sounds, paired with a persistent Python `edge_tts` daemon (`server/voice.py`) and on-device TTS fallback.
- **Offline-capable reminders** (`android/.../Reminders.java`, `Plan.java`) — Scheduled natively via Android `AlarmManager` using device-protected storage so reminders fire even after reboot or when the laptop is offline.
- **Approval-gated laptop screen control** (`server/hands.js`, `server/hands.cs`) — C# Windows UI automation compiled on start. Runs inside a sandboxed Chrome profile, blacks out non-approved apps, blocks sensitive fields (passwords/cards/payments), and stops immediately if you touch the mouse/keyboard.
- **Remote lifecycle doorman** (`server/door.js`) — Runs on Windows named pipes so the paired phone can start or restart the office even when it is closed.

---

## Architecture

```mermaid
flowchart LR
    Phone["Android Shell (WebView + Mic + Alarms)"]
    TS["Private Tailscale Network"]
    Door["door.js (Doorman)"]
    Server["server.js (127.0.0.1:8710)"]
    Instant["instant.js / light.js"]
    Router["router.js (Model Sizing)"]
    Claude["Claude CLI + bridge.js (MCP)"]
    Agy["Antigravity CLI (ACP + PreToolUse Hook)"]
    Voice["voice.py (edge-tts daemon)"]
    Hands["hands.cs (Gated UI Automation)"]
    Data["data/ (JSON state) & private/ (keys)"]

    Phone <--> TS <--> Door
    TS <--> Server
    Server --> Instant
    Server --> Router
    Router --> Claude
    Router --> Agy
    Server --> Voice
    Claude --> Hands
    Server <--> Data
```

### Project Layout

```text
.
├── app/                   # Live web UI served directly to the phone
│   ├── index.html         # Screens: Talk, Work, Board, Setup
│   ├── style.css          # Theme tokens, light/dark modes, responsive layout
│   ├── app.js             # State, SSE sync, pairing, approvals, reminders
│   └── body.js            # Animated particle body (Canvas 2D)
├── server/                # Zero-dependency Node.js backend ("the office")
│   ├── server.js          # Main HTTP server, auth, job queue, AI orchestration
│   ├── bridge.js          # MCP tool bridge exposed to Claude / Antigravity
│   ├── door.js            # Background doorman (named pipe + wake/restart)
│   ├── start.js           # CLI helper: start | restart | stop | status
│   ├── router.js          # Task-size to model/effort router
│   ├── light.js           # Fast local router + guarded small-talk lane
│   ├── instant.js         # Zero-AI instant commands
│   ├── agy.js             # Antigravity ACP client with forced approval hook
│   ├── hands.js / .cs     # Approval-gated Windows screen automation
│   ├── reminders.js       # Server-side reminder sync & recurrence
│   ├── voice.py           # Persistent edge-tts audio synthesis daemon
│   ├── find.js            # Auto-locates local Claude CLI installation
│   ├── login.js           # Launches Claude auth login
│   ├── pair.js            # Requests a one-time 10-minute phone pairing code
│   └── *.test.js          # Unit & integration tests (no live AI needed)
├── android/               # Lightweight native Android shell (no Gradle)
│   ├── AndroidManifest.xml
│   ├── build.js           # Builds & signs android/out/op.apk
│   ├── get-tools.js       # Downloads Android build-tools & platform JAR
│   ├── version.json       # APK version code/name
│   ├── src/app/op/phone/  # Main.java, Mic.java, Plan.java, Reminders.java
│   ├── res/               # Adaptive icon, colors, network security config
│   └── test/PlanTest.java # Pure-Java reminder scheduling tests
├── Start OP.cmd           # Windows launcher (starts office via doorman)
├── Close OP.cmd           # Stops office
├── Pair a phone.cmd       # Prints a one-time pairing code
└── Sign in to Claude.cmd  # Opens Claude CLI sign-in
```

---

## Prerequisites

### On your Windows laptop
- **Windows 10/11** (uses PowerShell/CIM for detached startup, named pipes, and C# UI automation).
- **Node.js 18+** (uses built-in `http`, `fs`, `crypto`, `child_process`, and `fetch`).
- **Claude CLI** installed and signed in (`Sign in to Claude.cmd`).
- **Tailscale** installed and signed in on both the laptop and your phone.
- **Optional — Python 3.10+ & `edge-tts`** for neural voice output:
  ```powershell
  pip install edge-tts
  ```
  *(If omitted, OP automatically falls back to the phone's built-in TTS voice.)*
- **Optional — Antigravity CLI (`agy`)** for automatic failover when Claude hits usage limits.
- **Optional — JDK 11+** (only needed if you want to build the Android APK yourself).

### On your Android phone
- **Android 10+** (min SDK 29; Android 13+ recommended for the silent always-open mic pipe).
- **Tailscale** app signed into the same tailnet as your laptop.

---

## Quick Start (Step-by-Step)

### 1. Clone the repository
```powershell
git clone https://github.com/Adityarana002/op-phone-assistant.git
cd op-phone-assistant
```

### 2. Sign in to Claude CLI
Double-click `Sign in to Claude.cmd`, or run:
```powershell
node server/login.js
```
This opens Claude's official sign-in flow in your browser. OP never handles or stores your password.

### 3. Start OP on the laptop
Double-click `Start OP.cmd`, or run:
```powershell
node server/start.js start
```
Other commands:
```powershell
node server/start.js status
node server/start.js restart
node server/start.js stop
```
The server binds strictly to **`127.0.0.1:8710`** (never `0.0.0.0`).

### 4. Expose OP privately over Tailscale
In a terminal on your laptop, use **Tailscale Serve** so only devices in your private tailnet can reach `127.0.0.1:8710`:
```powershell
tailscale serve --bg 8710
```
Check the URL Tailscale assigns to your laptop (e.g. `https://<laptop>.<tailnet>.ts.net` or `http://<laptop>.<tailnet>.ts.net:8710`).

### 5. Build and install the Android app (no Gradle required)
Accept the Android SDK License Agreement (`https://developer.android.com/studio/terms`), then download the official build tools (~125 MB, SHA-1 verified) and build the APK:
```powershell
node android/get-tools.js --licence-accepted
node android/build.js
```
This creates:
- `android/out/op.apk` — install this on your Android phone.
- `private/sign.p12` & `private/sign.txt` — auto-generated signing key (keep these safe and **never commit them**, or Android will reject future in-app updates).

### 6. Pair your phone
1. Open the **OP** app on your phone and enter your laptop's `.ts.net` address (or `http://127.0.0.1:8710` over USB `adb reverse tcp:8710 tcp:8710`).
2. On your laptop, double-click `Pair a phone.cmd` (or run `node server/pair.js`) to generate a one-time pairing code (valid for 10 minutes).
3. Enter the code in the app's pairing screen.

Once paired, saving changes in `app/` updates the phone UI immediately.

---

## How to Use It

- **Talk:** Tap the stage or speak naturally (English, Hindi, or Hinglish). OP routes simple requests instantly, chit-chat to the light lane, and complex work to Claude or Antigravity as background jobs.
- **Work:** View live steps, run queued jobs (up to 3 side by side), answer job questions, or peek at the laptop screen when screen control is active.
- **Board:** Manage to-dos, ideas, reminders, and progress tracking.
- **Setup:** Switch between **Automatic** (Claude with Antigravity failover), **Claude only**, or **Antigravity**, toggle the light chat lane, pick voices, or install APK updates.
- **Approvals:** Sensitive actions (shell commands, file edits, laptop clicks/typing, sending/deleting) require explicit approval from the paired phone.

---

## Environment Variables

All optional — defaults work out of the box:

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `OP_PORT` | `8710` | Local TCP port (`127.0.0.1` only) |
| `OP_DATA` | `./data` | Directory for board, chat, jobs, logs, and AI config |
| `OP_PRIVATE` | `./private` | Directory for device keys and Android signing key |
| `OP_AGENTS` | `./agents` | Optional external agent workspace directory |
| `OP_CLAUDE` | auto-detected | Explicit path to `claude.exe` |
| `OP_AGY` | auto-detected | Explicit path to `agy.exe` |

---

## Running Tests

All server and Android scheduling tests run completely offline with mock agents (zero API/token cost):

```powershell
# Syntax checks for the UI
node --check app/app.js
node --check app/body.js

# Server tests
node server/router.test.js
node server/light.test.js
node server/queue.test.js

# Pure-Java reminder scheduling test
javac -d android/tmp android/src/app/op/phone/Plan.java android/test/PlanTest.java
java -cp android/tmp app.op.phone.PlanTest
```

---

## Security Model

- **Localhost binding only:** `server.js` listens exclusively on `127.0.0.1` and relies on Tailscale's encrypted mesh network for remote access.
- **Device pairing:** One-time 10-minute codes issue per-device tokens stored in `private/devices.json`.
- **Android network policy:** `network.xml` disables cleartext HTTP everywhere except `*.ts.net` and `127.0.0.1`.
- **Forced approval hook for Antigravity:** Runs inside an isolated empty folder (`data/antigravity`) with a `PreToolUse` hook that forces every tool call to ask OP first.
- **Gated desktop automation:** Only Claude jobs can invoke `laptop`; non-approved apps are blacked out in screenshots, password/payment inputs are refused, and physical mouse/keyboard input immediately aborts control.
- **No secrets in repo:** `private/`, `data/`, `android/sdk/`, `android/out/`, and signing keys are excluded via `.gitignore`.

---

## Troubleshooting (Common First-Time Issues)

| Problem | Fix |
| :--- | :--- |
| Phone says it can't reach your laptop | Make sure **Tailscale** is turned on for both devices, and OP is running (`node server/start.js status`). |
| `Pairing code` expired or rejected | Pairing codes last **10 minutes** and work once. Run `Pair a phone.cmd` again for a fresh code. |
| `node android/build.js` can't find `javac` | Install JDK 11+ and set `JAVA_HOME`, or install it under `C:\Program Files\Java\jdk*`. |
| No neural voice output | `voice.py` is optional. Install `pip install edge-tts`, or let OP fall back to your phone's built-in TTS. |
| App says "OP isn't running" | Double-click `Start OP.cmd` (or run `node server/start.js start`). Check the end of `data\server.log` for errors. |

---

## FAQ

### Can this project be deployed to Vercel?
Only the **static frontend (`app/`)** can run on Vercel — **not** the full assistant. `server/` requires a persistent local Windows process to spawn the `claude` / `agy` CLIs, manage local JSON state, run the Python `edge_tts` daemon, compile `hands.cs`, and control desktop apps.

### Should you deploy the live connected app publicly?
**No.** Connecting a publicly reachable deployment to your personal AI subscription or API tokens exposes you to immediate quota drain and serious security risk. The recommended pattern for a portfolio is:
- Keep this repository public with setup docs and screenshots/demo video.
- Optionally deploy a **read-only static demo** of `app/` with mock data (no backend, no tokens, no API calls) if you want an interactive browser link.

---

## Contributing & Roadmap

Contributions, bug reports, and feature ideas are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, checks, and design/security guardrails.

Areas where help is especially welcome:
- Cross-platform server support (macOS / Linux equivalents for `door.js`, `start.js`, and optional desktop control)
- Clean adapters for additional AI CLIs or local models
- More offline unit & integration tests across `server/` and `android/test/`
- UI, voice, and accessibility polish in `app/`
- Clearer onboarding, troubleshooting docs, and screenshots/GIFs

---

## License

[MIT](LICENSE)
