# DebateCard AI for CardMirror

A CardMirror plugin that opens a search popup over your document, searches your DebateCard AI card index, and inserts cards at your cursor with their formatting (tag, cite, underlining, highlights).

It needs the DebateCard AI app running on the same computer. The plugin talks to it only through CardMirror's local bridge (127.0.0.1, token-protected).

## Commands
- **DebateCard AI: search cards** - open the search popup
- **DebateCard AI: turn auto-paste on/off** - paste cards sent from the DebateCard AI page
- **DebateCard AI: paste waiting cards now**
- **DebateCard AI: check connection**

## Release assets
Each release attaches `cardmirror-plugin.json` (manifest) and `plugin.js` (bundle), as CardMirror's installer expects.
