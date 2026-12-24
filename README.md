<div align="center">
  <img src="www/assets/logo.png" alt="Folio M3 Logo" width="88" />
  <h1>Folio M3</h1>
  <p>A local-first, cross-platform Markdown note-taking app built with a <strong>Material 3 Expressive</strong> aesthetic — running natively on <strong>Windows, Linux, Android</strong>, and the <strong>Web</strong>.</p>

  <p>
    <a href="https://xqzeel.github.io/folio-m3/"><strong>Live Web Demo</strong></a> ·
    <a href="https://github.com/xqzeel/folio-m3/releases/tag/v0.1.0"><strong>Releases</strong></a> ·
    <a href="https://github.com/xqzeel/folio-m3/issues"><strong>Report Bug</strong></a>
  </p>

  <p>
    <img src="https://img.shields.io/badge/version-v0.1.0-6750A4?style=flat-square" alt="Version" />
    <img src="https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20%7C%20Android%20%7C%20Web-7F67BE?style=flat-square" alt="Platforms" />
    <img src="https://img.shields.io/badge/Tauri-v2-24C8DB?style=flat-square" alt="Tauri v2" />
    <img src="https://img.shields.io/badge/Capacitor-Android-119EFF?style=flat-square" alt="Capacitor" />
  </p>
</div>

---

## Downloads (v0.1.0)

| Platform | File | Size | Notes |
| :--- | :--- | :--- | :--- |
| **Windows (x64)** | [Folio.M3_0.1.0_x64-setup.exe](https://github.com/xqzeel/folio-m3/releases/download/v0.1.0/Folio.M3_0.1.0_x64-setup.exe) | 2.61 MB | NSIS installer |
| **Linux (x64)** | [Folio.M3_0.1.0_amd64.AppImage](https://github.com/xqzeel/folio-m3/releases/download/v0.1.0/Folio.M3_0.1.0_amd64.AppImage) | 99.78 MB | Run `chmod +x` before launching |
| **Android** | [folio-m3-v0.1.0.apk](https://github.com/xqzeel/folio-m3/releases/download/v0.1.0/folio-m3-v0.1.0.apk) | 7.90 MB | Direct sideload APK |
| **Web** | [Launch Web App](https://xqzeel.github.io/folio-m3/) | — | Runs locally in browser storage |

---

## Features

- **Material 3 Expressive UI** — Multiple tonal color schemes (*Expressive Iris*, *Botanical Sage*, *Sakura Quartz*, and more), Dark/Light/Auto modes, and smooth spring micro-interactions.
- **Real-Time Preview (CodeMirror 6)** — Inline Markdown rendering for headings, formatting, checklists, `[[WikiLinks]]`, callouts, and GFM tables, with visual parity alongside Read mode and an instant toggle back to classic Edit / Split / Read panes.
- **Local-First Vaults** — Sync directly with local folders via **Tauri FS** on Windows/Linux and **Android Storage Access Framework (SAF)** on mobile, with offline browser storage on the web.
- **Document Outline & Local Vault Graph** — Navigate long notes quickly via the outline sidebar and explore note connections in the interactive vault graph.
- **Offline Capable** — All editor dependencies and assets are bundled locally inside the app.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | Vanilla HTML / CSS / JS + Material 3 Design Tokens |
| **Editor Engine** | CodeMirror 6 (local offline bundle) |
| **Desktop** | Tauri v2 (Rust) — Windows & Linux |
| **Mobile** | Capacitor (Android) |

---

## Quick Start (Development)

```bash
# Clone the repo
git clone [https://github.com/xqzeel/folio-m3.git](https://github.com/xqzeel/folio-m3.git)
cd folio-m3

# Install dependencies
npm install

# Run desktop app in dev mode (Linux/Windows)
npx tauri dev

# Build Linux AppImage
npx tauri build --bundles appimage

# Build Windows NSIS installer (.exe)
npx tauri build --bundles nsis

# Sync and open Android project
npx cap sync android
npx cap open android
