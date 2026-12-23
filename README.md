# Skep

Skep is a free Mac app for debate prep. It searches your own CardMirror and Word files and the OpenCaselist
library, and puts full cards (tag, cite, underline, emphasis, highlights) into CardMirror where your cursor is.
Website: https://louisjacobson0225debate-pixel.github.io/debatecard-ai-cardmirror/

This repo holds the website (`index.html`) and the Skep plugin for CardMirror (`plugin.js`, `cardmirror-plugin.json`).
The app itself, `Skep.zip`, is attached to each release.

## Get Skep (version 1.5.1)
1. Install Python 3.9 or newer from https://www.python.org/downloads/ if you don't have it.
2. Download `Skep.zip` from the latest release, open it and drag **Skep.app** into Applications.
3. Open Skep. The first time, macOS blocks it because it isn't from a paid Apple developer: on macOS 15 or newer go to
   System Settings → Privacy & Security → **Open Anyway**; on older macOS right-click Skep.app → **Open**.
   The first start sets Skep up in a few minutes and opens it by itself.

## The CardMirror plugin
- Needs CardMirror 1.5.0 or newer (for fully formatted inserts) and Skep running on the same Mac.
- Install it from GitHub in CardMirror (`louisjacobson0225debate-pixel/debatecard-ai-cardmirror`), or use
  **Load plugin from file** and pick `plugin.js`. Skep also keeps a copy in `~/Skep add-ons/CardMirror plugin`.
- Plugin id `skep`. If you have the old **DebateCard Search** plugin, uninstall it, quit CardMirror (⌘Q) and reopen first.
- ⌘⇧D searches your cards; ⌘⇧B browses pockets, hats and blocks. The first insert asks CardMirror for permission:
  choose **Always Allow**.

## Releases
Each release attaches three files: `Skep.zip` (the Mac app), `plugin.js` and `cardmirror-plugin.json`.
The website's Download button points to `releases/latest/download/Skep.zip`, so the name must stay `Skep.zip`.
