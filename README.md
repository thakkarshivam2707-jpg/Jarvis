# JARVIS — AI-Powered Desktop Operating Agent

> Production-oriented Windows desktop operating agent built with Tauri (Rust), React + TypeScript, and a local Python AI/Vision runtime.

**Status:** Phases 0–12 + Global Windows Gesture Control Complete

---

## How to Use Hand Gestures & Air Mouse (Step-by-Step Guide)

Think of your webcam like a magic invisible mouse pad in the air! You do **not** need to touch your mouse or keyboard—just hold one hand about **an arm's length (30–60 cm)** in front of your camera where your room is bright enough to see your fingers clearly.

### Step 1 — Turn On Your Magic Camera (Takes 10 Seconds)
1. Open JARVIS and click **Live Camera** in the left menu.
2. Click the blue **Start Local Camera** button. Your browser will ask to use your webcam—click **Allow**.
3. Make sure the button next to it turns **green** and says **`Gesture Dispatch: Armed`**. (If it does not say Armed, click it once!)
4. **(Do this once!)** Hold all 5 fingers open and flat toward the camera (like giving a high-five), keep your hand still for 1 second, and click **Calibrate Span**. It will collect 12 quick snapshots of your hand and remember your hand size automatically next time!

---

### Step 2 — Learn the Hand Signs (Just Like Playing Simon Says!)

For **every** hand sign, hold your hand shape steady for a brief moment (about a blink of an eye—around 0.15 seconds) so JARVIS knows you meant it and didn't just sneeze or wave by mistake!

| Hand Sign | How to Make Your Fingers | What It Does | Kid-Friendly Tip |
| :--- | :--- | :--- | :--- |
| ☝️ **Air Mouse** *(Move Cursor)* | Stick **ONLY your #1 (index) finger** up like you're pointing at a star. Tuck your other fingers down gently. | Moves the mouse pointer smoothly across your screen! | Imagine drawing on an invisible chalkboard in front of you. Move your hand inside the dashed cyan box on screen! |
| 🤏 **Pinch** *(Left Click)* | Touch the tip of your **Thumb + Index finger** together like making an **"OK"** pinch or picking up a tiny crumb. | **Left Clicks** wherever your cursor is pointing! | Aim with ☝️ first, then touch Thumb + Index together fast and open back up to click! |
| 🤏⏳ **Pinch & Hold** *(Drag & Drop)* | Touch your **Thumb + Index finger** together and **keep them touching** for ~0.3 seconds, then move your hand! | **Holds the mouse button down** so you can drag windows or highlight text. Open your fingers to drop! | Just like pinching a puzzle piece, carrying it across the table, and letting go! |
| 🤏🤏 **Double Pinch** *(Double Click)* | Pinch Thumb + Index twice fast (*tap-tap*!). | **Double Clicks** to open files or folders! | Like knocking twice quickly with your thumb and pointer finger. |
| 👌 **Middle Pinch** *(Right Click)* | Touch your **Thumb + Middle (tallest) finger** together while keeping your **Index finger pointing up**! | **Right Clicks** to open the menu! | Keep your #1 pointer finger tall in the air while your thumb touches your tall middle finger. |
| ✌️ **Two Fingers Up** *(Scroll)* | Hold up a **Peace / Victory sign** (Index + Middle fingers up, Ring + Pinky tucked). Move those two fingers **up or down**. | **Scrolls** web pages and documents up or down (or left/right)! | Keep the V-sign still, then gently glide your hand up or down like sliding a touchscreen. |
| ✊ **Closed Fist** *(Pause / Rest)* | Squeeze **all 5 fingers** shut into a ball like a fist. | **Freezes / Pauses** your gestures safely so you can scratch your nose or take a break without clicking anything! | When paused, JARVIS shows **"Paused by Fist Clutch"** so nothing accidentally moves. |
| 🖐️ **Open Palm** *(Wake Up / Resume)* | Spread **all 5 fingers** wide open like waving "Hi!" or making a "Stop" sign. | **Wakes up / Unpauses** your hand control after a Closed Fist pause! | Stuck seeing *"Fist Safety Clutch"*? Just show a big flat high-five hand for half a second! |
| 👋 **Quick Wave / Swipe** | Swipe your flat hand quickly **Left**, **Right**, **Up**, or **Down**. | **Left:** Switch Windows (`Alt+Tab`) · **Right:** Next Tab (`Ctrl+Tab`) · **Up:** Maximize Window · **Down:** Minimize Window | Move swiftly left/right/up/down across the camera box, then pause for half a second. |
| 🤲 **Two Hands Zoom** | Show **both open hands** side-by-side. Move them **apart** or **closer together**. | **Zooms / Resizes** the window bigger or smaller! | Like stretching a giant rubber band between your two hands! |

---

### Step 3 — Control Your Whole Windows Laptop (Not Just JARVIS!)
1. On **Live Camera**, make sure **Global Windows Desktop Control** is checked (it is ON by default!).
2. Choose **Target Display** (`Primary Display` or a second monitor) and adjust **Pointer Sensitivity** (`1.25x` default; raise to `1.5x–2.0x` if you want smaller hand movements to reach the edges of a big screen).
3. You can minimize JARVIS or switch to Chrome, VS Code, Notepad, or File Explorer—when running the native Windows desktop host (`npm run tauri dev` or the local Python Windows sidecar), your Air Mouse, Clicks, Dragging, Scrolling, and Shortcuts control your whole Windows laptop!
4. Need to stop everything instantly? Press **`Ctrl + Shift + X`** on your keyboard (or click **Emergency Stop** in the top bar) to freeze all input and release any held mouse buttons immediately.

### Quick Troubleshooting ("Why isn't my gesture working?")
- **Screen says `"Blocked: Fist Safety Clutch"` or `"Paused by Fist Clutch"`:**
  You (or an accidental fist pose) turned on the resting safety pause! Spread **all 5 fingers wide open** (🖐️ Open Palm) in front of the camera for ~0.2 seconds—or click the **Resume Clutch** button in **Gesture Studio**—to wake gestures right back up.
- **Screen says `"Blocked: Click Arm Gesture Dispatch"`:**
  Click the **`Arm Gesture Dispatch`** button at the top of **Live Camera** or **Gesture Studio** so it turns green (**`Gesture Dispatch: Armed`**).
- **The Air Mouse cursor stops moving when I point:**
  Make sure **ONLY your Index finger** is pointing up and keep your thumb slightly away from your index tip (otherwise JARVIS thinks you're pinching to click!). Also turn on a desk light if room shadows drop tracking confidence below 70%.
- **The mouse pointer feels too slow or can't reach screen corners:**
  On **Live Camera**, slide **Pointer Sensitivity** up to `1.50x`–`1.80x` and increase **ROI Margin** to `8%`–`12%` so you don't have to stretch your arm off the edge of the camera!

---

## Core Principles

1. **Security & Privacy First:** Local-first processing for webcam, voice, and screen capture. Explicit user consent before any cloud AI transmission. Zero silent terminal execution.
2. **Modular Architecture:** Strict separation between UI (`src/`), Host/Security Gateway (`src-tauri` & `server/`), Local Intelligence & Vision Sidecar (`services/agent-core`), and Windows OS Drivers.
3. **Predictable & Auditable Execution:** Every desktop action and terminal command passes through an HMAC-authenticated IPC channel, permission gateway, and tamper-evident hash-chained audit log.

---

## Documentation Index

| Document | Purpose | Path |
| :--- | :--- | :--- |
| Product Requirements (PRD) | Vision, personas, functional & non-functional requirements, 12 main pages | [`docs/PRD.md`](docs/PRD.md) |
| System Architecture | Multi-process architecture, module boundaries, data flow, tech stack | [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) |
| Implementation Roadmap | Phases 0–12 breakdown, deliverables, dependencies, acceptance gates | [`docs/ROADMAP.md`](docs/ROADMAP.md) |
| Security Architecture | Controls, DPAPI secrets, persistent HMAC keyring, command authorization | [`docs/SECURITY.md`](docs/SECURITY.md) |
| Threat Model | STRIDE analysis, prompt injection defenses, remote access mitigations | [`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md) |
| API & IPC Contracts | Tauri IPC, Canonical HMAC JSON-RPC schemas, Win32 native controls | [`docs/API_CONTRACTS.md`](docs/API_CONTRACTS.md) |
| Database Schema | SQLite/SQLCipher tables, indexes, retention & privacy rules | [`docs/DATABASE_SCHEMA.md`](docs/DATABASE_SCHEMA.md) |
| Coding Standards | TypeScript, Rust, Python conventions, testing & PR rules | [`docs/CODING_STANDARDS.md`](docs/CODING_STANDARDS.md) |
| Development Setup | Windows toolchain, Python venv, Rust/Tauri, local LLM setup | [`docs/DEVELOPMENT_SETUP.md`](docs/DEVELOPMENT_SETUP.md) |
| Testing Strategy | Unit, integration, E2E, security, and phase gate verification | [`docs/TESTING_STRATEGY.md`](docs/TESTING_STRATEGY.md) |
| Deployment & Release | Packaging, code signing, updater, rollback procedures | [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) |
| Changelog | Versioned milestone history | [`CHANGELOG.md`](CHANGELOG.md) |
