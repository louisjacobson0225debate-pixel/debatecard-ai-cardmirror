// DebateCard AI, as a CardMirror plugin.
//
// "DebateCard AI: search cards" opens a search popup inside CardMirror. Searching runs in
// the DebateCard AI app on this Mac (asked through api.flowPost); Insert pastes the card
// where your cursor was, with its formatting.
//
// DebateCard AI (the search app on this Mac) registers itself with CardMirror as a local
// "flow app". When you click "Insert into CardMirror" there, the card is queued. This plugin
// asks CardMirror to collect the queue (api.flowPost - the plugin never opens a socket itself)
// and pastes each card into the editor you're in, through CardMirror's normal paste path, so
// the tag, cite, underlining and highlights come through.

(function registerDebateCardAiPlugin() {
  var APP_ID = 'debatecard-ai';          // the DebateCard AI app (flow app) we talk to
  var PLUGIN_ID = 'debatecard-search';    // this plugin's own id
  var POLL_MS = 700;
  var timer = null;
  var inFlight = false;

  function say(api, message) {
    try { if (api && typeof api.showToast === 'function') api.showToast(message); } catch (e) { /* ignore */ }
    try { console.log('[DebateCard AI] ' + message); } catch (e) { /* ignore */ }
  }

  // flowApps() returns a promise of every registered flow app.
  function appIsRunning(api) {
    if (!api || typeof api.flowApps !== 'function') return Promise.resolve(false);
    return Promise.resolve(api.flowApps())
      .then(function (apps) {
        for (var i = 0; apps && i < apps.length; i += 1) {
          if (apps[i] && apps[i].id === APP_ID) return !!apps[i].running;
        }
        return false;
      })
      .catch(function () { return false; });
  }

  function editorElement() {
    var active = document.activeElement;
    if (active && active.closest) {
      var owned = active.closest('.ProseMirror');
      if (owned) return owned;
    }
    return document.querySelector('.ProseMirror');
  }

  // One line per paragraph (innerText of a detached element has no line breaks).
  function plainText(html) {
    var div = document.createElement('div');
    div.innerHTML = String(html).replace(/<\/(p|h[1-6]|div)>/gi, '\n').replace(/<br\s*\/?>/gi, '\n');
    return (div.textContent || '').replace(/\n{2,}/g, '\n').trim();
  }

  // Paste the HTML the way a real Cmd+V arrives.
  function pasteHtml(html) {
    var target = editorElement();
    if (!target) return false;
    var data = new DataTransfer();
    data.setData('text/html', html);
    data.setData('text/plain', plainText(html));
    var event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return true;
  }

  function collect(api, announce) {
    if (inFlight) return Promise.resolve(0);
    inFlight = true;
    return Promise.resolve()
      .then(function () { return api.flowPost(APP_ID, '/pending', {}); })
      .then(function (reply) {
        if (!reply || !reply.ok) {
          if (announce) say(api, 'DebateCard AI is not running. Start it, then try again.');
          return 0;
        }
        var body = reply.body;
        var cards = body && body.ok && Array.isArray(body.cards) ? body.cards : [];
        if (!cards.length) {
          if (announce) say(api, 'No cards are waiting. Click "Insert into CardMirror" in DebateCard AI.');
          return 0;
        }
        // One paste for the whole batch, led by an empty paragraph, so each card lands as its
        // own block instead of merging into the paragraph the cursor is in.
        if (!pasteHtml('<p></p>' + cards.join(''))) {
          say(api, 'Click into a document first. ' + cards.length + ' card(s) could not be pasted.');
          return 0;
        }
        say(api, 'Pasted ' + cards.length + (cards.length === 1 ? ' card' : ' cards') + ' from DebateCard AI.');
        return cards.length;
      })
      .catch(function (error) {
        say(api, 'Could not collect cards from DebateCard AI. ' + (error && error.message ? error.message : ''));
        return 0;
      })
      .then(function (n) { inFlight = false; return n; });
  }

  function toggleAutoPaste(api) {
    if (timer) {
      clearInterval(timer);
      timer = null;
      say(api, 'DebateCard AI auto-paste stopped.');
      return;
    }
    appIsRunning(api).then(function (up) {
      if (!up) {
        say(api, 'DebateCard AI is not running. Start it, then turn on auto-paste again.');
        return;
      }
      timer = setInterval(function () { collect(api, false); }, POLL_MS);
      say(api, 'DebateCard AI auto-paste is on. Cards you insert will paste where your cursor is.');
    });
  }


  // ------------------------------------------------------------------ search popup
  // Remember the last editor you were typing in, so cards go where your cursor was even
  // though the popup's search box has focus. ProseMirror keeps its own cursor position, and
  // the paste is handed straight to that editor, so nothing needs to steal focus back.
  var lastEditor = null;
  document.addEventListener('focusin', function (e) {
    var ed = e.target && e.target.closest ? e.target.closest('.ProseMirror') : null;
    if (ed) lastEditor = ed;
  }, true);

  var popup = null;

  function isDark() {
    var c = getComputedStyle(document.body).backgroundColor || '';
    var m = c.match(/\d+(\.\d+)?/g);
    if (!m || m.length < 3) return false;
    return (0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2]) < 128;
  }

  function el(tag, attrs, text) {
    var x = document.createElement(tag);
    for (var k in (attrs || {})) x.setAttribute(k, attrs[k]);
    if (text != null) x.textContent = text;
    return x;
  }

  function closePopup() {
    if (popup) { popup.root.remove(); popup = null; }
  }

  function pasteInto(api, html) {
    var target = lastEditor && document.contains(lastEditor) ? lastEditor : editorElement();
    if (!target) { say(api, 'Click into a document first, then insert again.'); return false; }
    var data = new DataTransfer();
    data.setData('text/html', '<p></p>' + html);
    data.setData('text/plain', plainText(html));
    target.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    return true;
  }

  function flash(button, text) {
    if (!button) return;
    button.textContent = text;
    setTimeout(function () { button.textContent = 'Insert'; }, 1800);
  }

  // Preferred path: DebateCard AI hands the card to CardMirror's own insert route, which reads
  // CardMirror's card format exactly (tag, cite, underline, emphasis, highlights). A plain
  // paste can lose that formatting, so pasting is only the fallback.
  function docTitleOf(api) {
    try { var d = api.docInfo && api.docInfo(); return d && d.docTitle ? d.docTitle : ''; } catch (e) { return ''; }
  }

  function insertCard(api, html, button, cardId) {
    if (button) button.textContent = 'Inserting…';
    Promise.resolve(api.flowPost(APP_ID, '/insert-card', { id: cardId || '', html: html, text: plainText(html), docTitle: docTitleOf(api) }))
      .then(function (reply) {
        var b = reply && reply.ok ? reply.body : null;
        if (b && b.ok && b.status === 'ok') {
          flash(button, 'Inserted ✓');
          if (popup) popup.status.textContent = (b.message || 'Inserted.') + (b.cardmirror ? ' (CardMirror ' + b.cardmirror + ', full card)' : '');
          if (b.message && b.message.indexOf('update CardMirror') !== -1 && !insertCard.warned) { insertCard.warned = true; say(api, b.message); }
          return;
        }
        if (b && b.ok && b.status === 'pending') {
          flash(button, 'Click Allow');
          say(api, 'CardMirror is asking whether to allow DebateCard AI. Click Always Allow and the card goes in. Don\'t click Insert again.');
          return;
        }
        var why = !reply || !reply.ok ? 'DebateCard AI did not answer (' + (reply && reply.error) + ').'
          : reply.status === 404 ? 'DebateCard AI is an older version. Start version 3.6 or newer.'
          : (b && b.message) ? b.message : 'DebateCard AI could not insert it directly.';
        say(api, why + ' Pasted as plain text instead, so formatting may be lost.');
        if (pasteInto(api, html)) flash(button, 'Inserted ✓');
      })
      .catch(function () { if (pasteInto(api, html)) flash(button, 'Inserted ✓'); });
  }

  // Re-apply each element's inline style through the style API, marked important, so
  // CardMirror's own CSS (or a content policy on style attributes) can't wipe the preview's
  // highlights and underlines.
  function applyInlineStyles(root) {
    var els = root.querySelectorAll('[style]');
    for (var i = 0; i < els.length; i += 1) {
      var css = els[i].getAttribute('style') || '';
      css.split(';').forEach(function (decl) {
        var k = decl.indexOf(':');
        if (k < 1) return;
        var name = decl.slice(0, k).trim().toLowerCase(), value = decl.slice(k + 1).trim();
        if (name.indexOf('mso-') === 0) return;
        try { els[i].style.setProperty(name, value, 'important'); } catch (e) { /* ignore */ }
      });
    }
  }

  function renderResults(api, results) {
    var list = popup.list;
    list.innerHTML = '';
    results.forEach(function (r) {
      var item = el('div', { style: 'padding:10px 12px;border-bottom:1px solid ' + popup.line + ';' });
      var top = el('div', { style: 'display:flex;gap:10px;align-items:flex-start;' });
      var tag = el('div', { style: 'flex:1;font-weight:bold;font-size:15px;' }, r.tag);
      var btn = el('button', { style: popup.btn }, 'Insert');
      btn.addEventListener('click', function () { insertCard(api, r.insert_html, btn, r.id); });
      top.appendChild(tag); top.appendChild(btn);
      item.appendChild(top);
      item.appendChild(el('div', { style: 'font-size:12px;opacity:.7;margin:3px 0;' }, r.chips.join('  ·  ')));
      var cite = el('div', { style: 'font-size:13px;' }); cite.innerHTML = r.cite_html; applyInlineStyles(cite); item.appendChild(cite);
      if (r.body_html) {
        var det = el('details', { style: 'font-size:13px;margin-top:4px;' });
        det.appendChild(el('summary', { style: 'cursor:pointer;opacity:.8;' }, 'Show card'));
        var body = el('div', { style: 'margin-top:6px;' }); body.innerHTML = r.body_html; applyInlineStyles(body); det.appendChild(body);
        item.appendChild(det);
      }
      list.appendChild(item);
    });
  }

  function runSearch(api, attempt) {
    if (!popup) return;
    var query = popup.input.value;
    var seq = ++popup.seq;
    popup.status.textContent = attempt ? 'Loading the search model (first search only)…' : 'Searching…';
    Promise.resolve(api.flowPost(APP_ID, '/search', { query: query, limit: 25 }))
      .then(function (reply) {
        if (!popup || seq !== popup.seq) return;
        if (!reply || !reply.ok) {
          popup.status.textContent = reply && reply.error === 'timeout'
            ? 'DebateCard AI is busy (importing or loading). Try again in a moment.'
            : 'DebateCard AI is not running. Start it, then search again.';
          return;
        }
        var b = reply.body || {};
        if (b.loading) {
          if ((attempt || 0) < 60) setTimeout(function () { if (popup && seq === popup.seq) runSearch(api, (attempt || 0) + 1); }, 1000);
          else popup.status.textContent = 'The search model is still loading. Try again in a moment.';
          return;
        }
        if (!b.ok) { popup.status.textContent = 'Search failed: ' + (b.error || 'unknown error'); return; }
        var cm = b.cardmirror || api.appVersion || '';
        var old = cm && /^(0\.|1\.[0-4]\.)/.test(cm);
        popup.status.textContent = b.results.length + ' results · ' + b.method + ' · ' + b.total + ' cards indexed · CardMirror ' + cm +
          (old ? ' (too old for highlights: update CardMirror to 1.5.0 or newer)' : '');
        renderResults(api, b.results);
      })
      .catch(function (e) { if (popup) popup.status.textContent = 'Search failed: ' + (e && e.message ? e.message : e); });
  }

  function openPopup(api) {
    if (popup) { closePopup(); return; }
    var dark = isDark();
    var bg = dark ? '#1f1f22' : '#ffffff', fg = dark ? '#eeeeee' : '#111111', line = dark ? '#3a3a40' : '#dddddd';
    var root = el('div', { style: 'position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.35);display:flex;align-items:flex-start;justify-content:center;padding-top:6vh;' });
    var panel = el('div', { style: 'width:min(860px,92vw);max-height:84vh;display:flex;flex-direction:column;background:' + bg + ';color:' + fg + ';border:1px solid ' + line + ';border-radius:12px;box-shadow:0 12px 40px rgba(0,0,0,.35);font-family:-apple-system,BlinkMacSystemFont,sans-serif;' });
    var head = el('div', { style: 'display:flex;gap:8px;padding:12px;border-bottom:1px solid ' + line + ';' });
    var input = el('input', { type: 'text', placeholder: 'Search DebateCard AI by tag or argument…', style: 'flex:1;font-size:16px;padding:8px 10px;border-radius:8px;border:1px solid ' + line + ';background:' + (dark ? '#2a2a2e' : '#fafafa') + ';color:' + fg + ';' });
    var btnStyle = 'font-size:13px;padding:6px 12px;border-radius:8px;border:1px solid ' + line + ';background:' + (dark ? '#2f2f35' : '#f2f2f2') + ';color:' + fg + ';cursor:pointer;white-space:nowrap;';
    var close = el('button', { style: btnStyle, title: 'Close (Esc)' }, 'Close');
    var status = el('div', { style: 'font-size:12px;opacity:.7;padding:6px 12px;' }, 'Type a search and press Enter. Insert puts the card where your cursor was.');
    var list = el('div', { style: 'overflow:auto;flex:1;' });
    head.appendChild(input); head.appendChild(close);
    panel.appendChild(head); panel.appendChild(status); panel.appendChild(list);
    root.appendChild(panel);
    document.body.appendChild(root);
    popup = { root: root, input: input, status: status, list: list, seq: 0, line: line, btn: btnStyle };

    root.addEventListener('mousedown', function (e) { if (e.target === root) closePopup(); });
    close.addEventListener('click', closePopup);
    var debounce = null;
    // Keep typing in the popup from triggering CardMirror shortcuts.
    panel.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); closePopup(); }
      else if (e.key === 'Enter' && e.target === input) { e.preventDefault(); clearTimeout(debounce); runSearch(api, 0); }
    });
    input.addEventListener('input', function () {
      clearTimeout(debounce);
      debounce = setTimeout(function () { runSearch(api, 0); }, 450);
    });
    input.focus();
    appIsRunning(api).then(function (up) {
      if (!popup) return;
      if (!up) popup.status.textContent = 'DebateCard AI is not running. Start it, then search.';
      else runSearch(api, 0);  // empty query lists the newest cards
    });
  }

  // Says exactly what the plugin can see, to make problems easy to report.
  function checkConnection(api) {
    if (!api || typeof api.flowApps !== 'function') {
      say(api, 'This CardMirror has no flow-app support (flowApps missing). Update CardMirror.');
      return Promise.resolve();
    }
    return Promise.resolve(api.flowApps())
      .then(function (apps) {
        var names = (apps || []).map(function (a) { return a.id + (a.running ? ' (running)' : ' (not running)'); });
        var ours = (apps || []).filter(function (a) { return a.id === APP_ID; })[0];
        if (!ours) {
          say(api, 'CardMirror ' + api.appVersion + ' cannot see DebateCard AI. Start the app, then try again. Apps it sees: ' + (names.join(', ') || 'none'));
          return;
        }
        if (!ours.running) {
          say(api, 'DebateCard AI is registered but not answering. Restart the app.');
          return;
        }
        return Promise.resolve(api.flowPost(APP_ID, '/ping', {})).then(function (r) {
          say(api, r && r.ok && r.status === 200
            ? 'Connected to DebateCard AI (CardMirror ' + api.appVersion + '). Auto-paste is ' + (timer ? 'on.' : 'off. Run "DebateCard AI: turn auto-paste on/off".')
            : 'DebateCard AI answered with an error: ' + JSON.stringify(r));
        });
      })
      .catch(function (e) { say(api, 'Connection check failed: ' + (e && e.message ? e.message : e)); });
  }

  if (typeof window.__registerCardMirrorPlugin !== 'function') return;
  window.__registerCardMirrorPlugin({
    id: PLUGIN_ID,
    name: 'DebateCard Search',
    apiVersion: 1,
    commands: [
      {
        id: 'debatecard-search.search',
        label: 'DebateCard Search: search cards',
        keywords: ['debatecard', 'debate', 'card', 'search', 'find', 'evidence', 'popup'],
        defaultKey: 'Mod-Shift-D',  // Cmd+Shift+D; change it in CardMirror's keybindings settings
        run: function (api) { openPopup(api); },
      },
      {
        id: 'debatecard-search.auto-paste',
        label: 'DebateCard Search: turn auto-paste on/off',
        keywords: ['debatecard', 'debate', 'card', 'search', 'paste', 'auto'],
        run: function (api) { toggleAutoPaste(api); },
      },
      {
        id: 'debatecard-search.check',
        label: 'DebateCard Search: check connection',
        keywords: ['debatecard', 'debate', 'card', 'check', 'connection', 'status'],
        run: function (api) { return checkConnection(api); },
      },
      {
        id: 'debatecard-search.paste-now',
        label: 'DebateCard Search: paste waiting cards now',
        keywords: ['debatecard', 'debate', 'card', 'paste', 'now'],
        run: function (api) { return collect(api, true); },
      },
    ],
  });
})();
