# Ceiling Speaker Calculator (Desktop App)

[![Latest Release](https://img.shields.io/badge/Download-Latest_Release-blue)](https://github.com/Mono-Gen/CeilingSpeakerCalculator/releases/latest)

A lightweight, high-fidelity desktop-based acoustic simulation tool built using **Go (Wails v2)** and **React + Vite**. It is designed to help AV integrators, designers, and non-experts layout ceiling and wall-mounted speakers, verify sound coverage, and generate professional reports.

---

## 🌟 Key Features

*   **Drag & Drop Layout**: Easily place and arrange speakers on a canvas or over your building floor plans (blueprint images).
*   **Undo / Redo**: `Ctrl+Z` / `Ctrl+Y` for every edit (a drag or a run of typing is one step), plus an unsaved-changes indicator and a confirmation before discarding changes or closing the window.
*   **Auto Layout**: Automatically place ceiling speakers in any polygonal zone with Yamaha CISSCA-style densities (2.0x / 1.4x Edge-to-Edge, Edge-to-Edge, Maximum Overlap) and square or staggered patterns, then check coverage and SPL spread.
*   **Visual Heatmaps**: Instantly toggle between **SPL** (Sound Pressure Level / volume) and **SNR** (Signal-to-Noise Ratio / clarity over room noise) visualizations.
*   **Acoustic Shadowing (Obstruction)**: Real-time Line of Sight (LOS) calculation. Sound does not pass through walls or around pillars in separate rooms.
*   **Fidelity (Speech Clarity) Evaluation**: Visual analysis showing if the high frequencies (consonants) are crisp or muffled at any listening point.
*   **Japanese / English**: Switch the whole app (screen, messages, drawing and printed report) with the button at the bottom left. It follows your system language at first and remembers your choice.
*   **Professional PDF Reports**: Generate ready-to-print project documents with equipment lists and heatmaps.

### 💻 Desktop-Only Features

*   **Individual Speaker Library**: Saves each registered speaker specs as a separate JSON file under the `Speakers` directory next to the executable (portable). If the folder of the executable is not writable (e.g. installed under Program Files), it falls back to the per-user config directory and migrates existing data once. Auto-scanned on startup.
*   **Direct & Quick Save**: Instantly save your progress back to the opened file using `Ctrl+S` without standard browser download prompts.
*   **Relative Path Image Referencing**: Blueprint images are automatically copied into the project directory and mapped relatively, preventing project file bloat (No massive Base64 embeddings inside saved JSON). Replacing a blueprint keeps the earlier copy and adds a numbered one (e.g. `project_blueprint_2.png`), so Undo can bring it back. Saving to another folder copies the blueprint there as well.
*   **Self-Contained Projects**: A project keeps the specs of the speakers it uses. Opening it gives the same results even if your library has different specs under the same name, and your library is not changed.
*   **Recent Projects History**: Quick-start dashboard listing recently edited files on startup.
*   **Universal Drag & Drop Import**: Drag project files (`.json`) or speaker files (`.json`/`.csv`) directly into the app window to load or import them.
*   **Offline Manuals**: Detailed Markdown user manuals and technical references are provided in the source repository for easy offline reference.

---

## 🚀 Development Setup & Build Instructions

### Prerequisites
To build and compile the desktop application, install:
*   **Go** 1.26 or higher (by default, Go downloads the version named in `go.mod` when yours is older)
*   **Node.js** 20.1 or higher in the 20 series, or 22 or higher
*   **Wails CLI** (`go install github.com/wailsapp/wails/v2/cmd/wails@latest`)
*   OS C++ build tools (Visual Studio C++ Build Tools on Windows, Xcode Command Line Tools on macOS)

### Run in Development Mode
Start the hot-reloading development server:
```bash
wails dev
```

### Run Backend Tests
Run the Go unit tests (verifying library scanning, speaker filesystem actions, and relative blueprint copy features in an isolated temp environment):
```bash
go test -v ./...
```

### Run Frontend Tests
Run the acoustic-engine, project-sanitizer, palette, auto-layout, undo-history, speaker-library, blueprint-path, heatmap-grid, color-variable and translation unit tests (Node's built-in test runner, no extra dependencies):
```bash
cd frontend
node --test src/acoustics.test.js src/utils/projectSanitizer.test.js src/utils/palette.test.js src/utils/autoLayout.test.js src/utils/history.test.js src/utils/speakerLibrary.test.js src/utils/blueprintPath.test.js src/utils/heatmapGrid.test.js src/utils/colorTokens.test.js src/utils/i18n.test.js
```

### Compile Production Binary
Build the optimized standalone executable (generates `build/bin/go-app.exe` on Windows; `-trimpath` keeps the folder names of your PC out of the binary). Run `npm ci` first when you update an existing checkout, because Wails may otherwise keep the old build tools:
```bash
cd frontend && npm ci && cd ..
wails build -trimpath
```

---

## 📖 Quick Acoustic Guide (For Non-Experts)

### 1. SPL (Sound Pressure Level) - *How loud is it?*
Measured in **dB** (decibels). 
*   **65 to 75 dB**: Ideal for background music (BGM) in cafes, retail stores, or lobbies.
*   **75 to 85 dB**: Ideal for announcements, voice paging, or foreground music.
*   **Human Perception**: A **3 dB** change is barely noticeable. A **10 dB** change is perceived by human ears as **twice as loud** (or half as loud).

### 2. SNR (Signal-to-Noise Ratio) - *How clear is it over background noise?*
This compares the speaker volume to the ambient noise (crowd noise, HVAC hum).
*   **+15 dB or more (Recommended)**: The announcement will be extremely clear and easy to understand.
*   **+10 dB**: Acceptable for background music, but announcements might require effort to hear.
*   **Under +10 dB**: The sound will be drowned out by the room's noise. You need to increase the speaker volume (tap) or add more speakers closer to the listeners.

### 3. Fidelity - *Will it sound muffled or crisp?*
As you move away from a ceiling speaker, high-pitched sounds (which carry speech consonants like *S*, *T*, *K*) drop off faster than low-pitched sounds.
*   **Evaluation Update**: Evaluates both **2kHz and 4kHz band attenuation** relative to 1kHz (taking the maximum drop).
*   **Full / Good (Green)**: High clarity. Perfect for retail and offices.
*   **Muffled / Poor (Yellow/Red)**: Mid-high/high frequencies are missing (detects dips in 2kHz or attenuation in 4kHz). The sound will feel "muddy" or hard to understand.
    *   *Solution:* Place the speakers closer together or lower the mounting height.
*   **N/A (Sub Only)**: Displayed when only subwoofers are in range. Subwoofers are designed only for low bass and do not carry speech clarity, which is normal behavior.

---

## 🛠️ Directory Structure

*   `main.go`: Application entrypoint configuring the Wails instance.
*   `app.go`: Wails binding APIs exposed to the frontend (File Dialogs, DB operations, Recent Files, Image Copying).
*   `messages.go`: Texts of the native dialogs in English and Japanese.
*   `app_test.go`: Go unit tests for backend APIs.
*   `fileplace_*.go`: OS-specific safe file replacement.
*   `wails.json`: Wails configuration.
*   `frontend/`: Vite-based React frontend project.
    *   `src/App.jsx`: Main application controller and react states.
    *   `src/acoustics.js`: Pure JavaScript acoustic math engine.
    *   `src/utils/`: CSV parser, project-file sanitizer, heatmap palette, auto-layout engine, undo history and more, with their `*.test.js` files.
    *   `src/utils/messages.js`: Every text on the screen, with English and Japanese side by side (`i18n.js` picks the language). `i18n.test.js` rejects missing translations, unknown keys, text written directly in the panels, and Go error messages without a translation.
    *   `src/style.css`: Styles. Every color value is defined once in `:root` as a named variable (the heatmap palette is in `src/utils/palette.js`); `colorTokens.test.js` rejects colors written anywhere else.
    *   `src/components/`: Reusable UI panels (`Canvas.jsx`, `RoomPanel.jsx`, `LibraryPanel.jsx`).
*   `docs/`: User manuals (`manual_JP.md`, `manual_EN.md`) and technical references (`TechReference_JP.md`, `TechReference_EN.md`).
*   `.docs/`: Archive directory for accepted development milestones and task logs.

---

## 📄 License
This project is open-source and customizable. Refer to manufacturer specifications when registering new speakers.
