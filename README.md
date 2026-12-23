# Folio M3

A local-first, cross-platform Markdown note-taking app built with a **Material 3 Expressive** aesthetic—running natively on **Linux Desktop (Tauri v2)**, **Android (Capacitor)**, and the **Web**.

**[Live Web Demo](https://xqzeel.github.io/folio-m3/)**

---

## Features

- **Material 3 Expressive UI** — Multiple tonal color schemes (Botanical Sage, Sakura Quartz, and more), Dark/Light/Auto modes, and smooth spring micro-interactions.
- **Real-Time Preview (CodeMirror 6)** — Inline Markdown rendering for headings, formatting, checklists, `[[WikiLinks]]`, and GFM tables, with an instant toggle back to classic Edit / Split / Read panes.
- **Local-First Vaults** — Sync directly with local folders via **Tauri FS** on desktop and **Android Storage Access Framework (SAF)** on mobile, with offline browser storage on the web.
- **Document Outline & Local Vault Graph** — Navigate long notes quickly via the outline sidebar and explore note connections in the interactive vault graph.
- **100% Offline Capable** — All editor dependencies and assets are bundled locally.

---

## Tech Stack

- **Frontend:** Vanilla HTML/CSS/JS + Material 3 Design Tokens
- **Editor Engine:** CodeMirror 6 (local offline bundle)
- **Desktop:** Tauri v2 (Rust)
- **Mobile:** Capacitor (Android)

---

## Development & Building

```bash
# Install dependencies
npm install

# Run desktop app in dev mode
npx tauri dev

# Build Linux AppImage
npx tauri build --bundles appimage

# Sync & build Android debug APK
npx cap sync android
cd android && ./gradlew assembleDebug
```

---

## Downloads

Check the **[Releases](https://github.com/xqzeel/folio-m3/releases)** page for pre-built Linux `.AppImage` and Android `.apk` packages.
