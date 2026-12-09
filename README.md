# DebateCard Search for CardMirror (v1.3.0)

Search your DebateCard AI card library from inside CardMirror and insert full cards
(tag, cite, body, underline, emphasis, highlights) right where your cursor is.

## What you need
- CardMirror 1.5.0 or newer (needed for fully formatted inserts).
- The DebateCard AI app (Final 1.5 or newer) running on the same Mac.

## Install
1. In CardMirror, uninstall any older "DebateCard AI" or "DebateCard Search" plugin, then quit CardMirror (Cmd+Q) and reopen it.
2. Install this plugin from GitHub: `louisjacobson0225debate-pixel/debatecard-ai-cardmirror`.
   (Or use **Load plugin from file** and pick `plugin.js` from this repo.)
3. Start the DebateCard AI app. The first insert asks CardMirror for permission: choose **Always Allow**.

## Use
Press **Cmd+Shift+D** (or run **DebateCard Search: search cards** from the command palette). Type a query, then click
**Insert** on a result. Press **Cmd+Shift+B** to browse the pockets, hats and blocks of every imported file and insert a whole section (Tab switches All / Pockets / Hats / Blocks; Shift+Enter opens the file in CardMirror). Other commands: check connection, turn auto-paste on/off, paste waiting cards now.

## Files
- `plugin.js` – the plugin (id `debatecard-search`)
- `cardmirror-plugin.json` – plugin manifest (version 1.3.0)

Each GitHub release must attach both files as assets.
