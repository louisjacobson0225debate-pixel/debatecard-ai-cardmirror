// Skep, as a CardMirror plugin.
//
// "Skep: search cards" opens a search popup inside CardMirror. Searching runs in
// the Skep app on this Mac (asked through api.flowPost); Insert pastes the card
// where your cursor was, with its formatting.
//
// Skep (the search app on this Mac) registers itself with CardMirror as a local
// "flow app". When you click "Insert into CardMirror" there, the card is queued. This plugin
// asks CardMirror to collect the queue (api.flowPost - the plugin never opens a socket itself)
// and pastes each card into the editor you're in, through CardMirror's normal paste path, so
// the tag, cite, underlining and highlights come through.

(function registerSkepPlugin() {
  var APP_ID = 'skep';          // the Skep app (flow app) we talk to
  var PLUGIN_ID = 'skep';    // this plugin's own id
  var POLL_MS = 700;
  var NOT_RUNNING = 'Skep is not running. Double-click \u201cStart Skep\u201d once, or double-click \u201cTurn ON auto-start\u201d in its folder so it is always running in the background (no page needed).';
  var timer = null;
  var inFlight = false;

  function say(api, message) {
    try { if (api && typeof api.showToast === 'function') api.showToast(message); } catch (e) { /* ignore */ }
    try { console.log('[Skep] ' + message); } catch (e) { /* ignore */ }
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
          if (announce) say(api, 'Skep is not running. Start it, then try again.');
          return 0;
        }
        var body = reply.body;
        var cards = body && body.ok && Array.isArray(body.cards) ? body.cards : [];
        if (!cards.length) {
          if (announce) say(api, 'No cards are waiting. Click "Insert into CardMirror" in Skep.');
          return 0;
        }
        // One paste for the whole batch, led by an empty paragraph, so each card lands as its
        // own block instead of merging into the paragraph the cursor is in.
        if (!pasteHtml('<p></p>' + cards.join(''))) {
          say(api, 'Click into a document first. ' + cards.length + ' card(s) could not be pasted.');
          return 0;
        }
        say(api, 'Pasted ' + cards.length + (cards.length === 1 ? ' card' : ' cards') + ' from Skep.');
        return cards.length;
      })
      .catch(function (error) {
        say(api, 'Could not collect cards from Skep. ' + (error && error.message ? error.message : ''));
        return 0;
      })
      .then(function (n) { inFlight = false; return n; });
  }

  function toggleAutoPaste(api) {
    if (timer) {
      clearInterval(timer);
      timer = null;
      say(api, 'Skep auto-paste stopped.');
      return;
    }
    appIsRunning(api).then(function (up) {
      if (!up) {
        say(api, 'Skep is not running. Start it, then turn on auto-paste again.');
        return;
      }
      timer = setInterval(function () { collect(api, false); }, POLL_MS);
      say(api, 'Skep auto-paste is on. Cards you insert will paste where your cursor is.');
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

  // Preferred path: Skep hands the card to CardMirror's own insert route, which reads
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
          say(api, 'CardMirror is asking whether to allow Skep. Click Always Allow and the card goes in. Don\'t click Insert again.');
          return;
        }
        var why = !reply || !reply.ok ? 'Skep did not answer (' + (reply && reply.error) + ').'
          : reply.status === 404 ? 'An older app is answering instead of Skep 1.0. Quit it and double-click Start Skep.'
          : (b && b.message) ? b.message : 'Skep could not insert it directly.';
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
            ? 'Skep is busy (importing or loading). Try again in a moment.'
            : NOT_RUNNING;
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
    if (typeof closeBrowse === 'function') closeBrowse();
    var dark = isDark();
    var bg = dark ? '#1f1f22' : '#ffffff', fg = dark ? '#eeeeee' : '#111111', line = dark ? '#3a3a40' : '#dddddd';
    var root = el('div', { style: 'position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.35);display:flex;align-items:flex-start;justify-content:center;padding-top:6vh;' });
    var panel = el('div', { style: 'width:min(860px,92vw);max-height:84vh;display:flex;flex-direction:column;background:' + bg + ';color:' + fg + ';border:1px solid ' + line + ';border-radius:12px;box-shadow:0 12px 40px rgba(0,0,0,.35);font-family:-apple-system,BlinkMacSystemFont,sans-serif;' });
    var head = el('div', { style: 'display:flex;gap:8px;padding:12px;border-bottom:1px solid ' + line + ';' });
    var input = el('input', { type: 'text', placeholder: 'Search Skep by tag or argument…', style: 'flex:1;font-size:16px;padding:8px 10px;border-radius:8px;border:1px solid ' + line + ';background:' + (dark ? '#2a2a2e' : '#fafafa') + ';color:' + fg + ';' });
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
      if (!up) popup.status.textContent = NOT_RUNNING;
      else runSearch(api, 0);  // empty query lists the newest cards
    });
  }


  // ------------------------------------------------------------------ browse popup
  // Pocket / hat / block outline of every file imported into Skep, like CardMirror's
  // own outline: pick a file, expand and collapse, filter, and insert any heading with
  // everything under it (or a single card / analytic).
  var browse = null;
  var BADGE = { pocket: 'POC', hat: 'HAT', block: 'BLK', tag: 'TAG', analytic: 'ANL', other: 'TXT' };
  var LEVEL = { pocket: 0, hat: 1, block: 2, tag: 3, analytic: 3, other: 3 };

  function closeBrowse() { if (browse) { browse.root.remove(); browse = null; } }

  var FILTERS = [{ k: 'all', label: 'All' }, { k: 'pocket', label: 'Pockets' }, { k: 'hat', label: 'Hats' }, { k: 'block', label: 'Blocks' }];

  function styleTabs() {
    FILTERS.forEach(function (f) {
      var on = browse.filter === f.k, t = browse.tabs[f.k];
      t.setAttribute('style', 'font-size:13px;padding:4px 12px;border-radius:999px;cursor:pointer;border:1px solid ' + browse.line +
        ';background:' + (on ? browse.selBg : 'transparent') + ';color:inherit;font-weight:' + (on ? '600' : '400') + ';');
    });
  }

  function setFilter(k) {
    browse.filter = k;
    styleTabs();
    if (browse.mode === 'file') renderFile(browse.api); else loadFiles(browse.api);
  }

  function cycleFilter(step) {
    var n = 0;
    FILTERS.forEach(function (f, i) { if (f.k === browse.filter) n = i; });
    setFilter(FILTERS[(n + step + FILTERS.length) % FILTERS.length].k);
  }

  // Shift+Enter (or Enter, with the setting on): open the whole file in CardMirror, in its own tab.
  function openInCardMirror(api, path, i) {
    if (!path) return;
    browseStatus('Opening in CardMirror…');
    post(api, '/open-file', { path: path, i: i == null ? null : i }).then(function (b) {
      if (b.status === 'ok') {
        browseStatus((b.message || 'Opened.') + ' ✓');
        closeBrowse();
        if (b.heading) scrollToHeading(api, b.heading, b.name || '');
        return;
      }
      browseStatus(b.message || b.error || 'Could not open that file.');
    }).catch(function (e) { browseStatus(e.message || String(e)); });
  }

  // After CardMirror opens the file, put the chosen pocket / hat / block at the top of the
  // window (CardMirror opens files at the top). Headings carry their id as data-id in
  // CardMirror's editor; Word files get new ids when opened, so those are matched by text.
  var HEAD_SEL = { pocket: 'h1.pmd-pocket', hat: 'h2.pmd-hat', block: 'h3.pmd-block', tag: '.pmd-tag', analytic: '.pmd-analytic' };
  function normText(t) { return String(t || '').replace(/\s+/g, ' ').trim().toLowerCase(); }
  function visible(x) { return x && x.offsetParent !== null && x.getClientRects().length > 0; }
  function findHeading(h) {
    var found = [];
    if (h.id) {
      try { found = Array.prototype.slice.call(document.querySelectorAll('[data-id="' + (window.CSS && CSS.escape ? CSS.escape(h.id) : h.id) + '"]')); } catch (e) { found = []; }
    }
    if (!found.filter(visible).length) {
      var want = normText(h.t);
      var nodes = document.querySelectorAll(HEAD_SEL[h.k] || 'h1, h2, h3, h4');
      found = Array.prototype.filter.call(nodes, function (x) {
        var t = normText(x.textContent);
        return t === want || (want.length > 30 && t.indexOf(want.slice(0, 120)) === 0);
      });
    }
    var vis = found.filter(visible);
    return vis.length ? vis[vis.length - 1] : null;
  }
  function scrollToHeading(api, h, fileName) {
    var tries = 0, base = normText(fileName).replace(/\.(cmir|docx)$/, '');
    (function attempt() {
      tries += 1;
      var info = null;
      try { info = api.docInfo && api.docInfo(); } catch (e) { info = null; }
      var onFile = !base || (info && normText(info.docTitle).indexOf(base) !== -1);
      var x = (onFile || tries > 16) ? findHeading(h) : null;
      if (x) {
        var ed = x.closest ? x.closest('.ProseMirror') : null;
        try {
          if (ed) ed.focus({ preventScroll: true });
          var range = document.createRange();
          range.setStart(x, 0); range.collapse(true);
          var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
        } catch (e) { /* the scroll below still happens */ }
        x.scrollIntoView({ block: 'start' });
        setTimeout(function () { x.scrollIntoView({ block: 'start' }); }, 200);
        return;
      }
      if (tries < 48) setTimeout(attempt, 250);  // up to ~12 s: big Word files take a moment to open
      else say(api, 'Opened the file, but couldn\u2019t find \u201c' + String(h.t).slice(0, 60) + '\u201d in it to scroll to.');
    })();
  }

  function enterOpens(api) {
    try { return !!(api.settings && api.settings.get('enter-opens')); } catch (e) { return false; }
  }

  function browseStatus(text) { if (browse) browse.status.textContent = text; }

  function post(api, route, body) {
    return Promise.resolve(api.flowPost(APP_ID, route, body)).then(function (reply) {
      if (!reply || !reply.ok) {
        throw new Error(reply && reply.error === 'timeout' ? 'Skep is busy. Try again in a moment.' : NOT_RUNNING);
      }
      if (reply.status === 404) throw new Error('An older app is answering instead of Skep 1.0. Quit it and double-click Start Skep.');
      return reply.body || {};
    });
  }

  function row(kind, title, depth, opts) {
    var r = el('div', { style: 'display:flex;align-items:center;gap:8px;padding:5px 12px 5px ' + (12 + depth * 22) + 'px;cursor:pointer;border-radius:6px;margin:0 6px;' });
    var arrow = el('span', { style: 'width:12px;opacity:.7;font-size:11px;flex:none;' }, opts && opts.arrow != null ? opts.arrow : '');
    var badge = el('span', { style: 'flex:none;font-size:11px;letter-spacing:.05em;border:1px solid ' + browse.line + ';border-radius:5px;padding:1px 5px;opacity:.85;' }, BADGE[kind] || kind);
    var text = el('span', { style: 'flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:15px;' }, title || '(untitled)');
    r.appendChild(arrow); r.appendChild(badge); r.appendChild(text);
    if (opts && opts.sub) r.appendChild(el('span', { style: 'flex:none;font-size:12px;opacity:.6;max-width:45%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;' }, opts.sub));
    return r;
  }

  function select(index) {
    var rows = browse.rows;
    if (!rows.length) { browse.sel = -1; return; }
    browse.sel = Math.max(0, Math.min(rows.length - 1, index));
    rows.forEach(function (x, i) { x.el.style.background = i === browse.sel ? browse.selBg : 'transparent'; });
    rows[browse.sel].el.scrollIntoView({ block: 'nearest' });
    if (browse.peekOn) { clearTimeout(browse.peekTimer); browse.peekTimer = setTimeout(function () { showPeek(browse.api); }, 160); }
  }

  // ---- Tab: peek at everything inside the row you're on (a whole file, pocket, hat or block)
  function showPeek(api) {
    if (!browse || !browse.peekOn) return;
    var r = browse.rows[browse.sel];
    if (!r || !r.path) return;
    var key = r.path + '#' + (r.i == null ? 'file' : r.i);
    if (browse.peekKey === key) return;
    browse.peekKey = key;
    browse.peek.style.display = 'flex';
    browse.panel.style.width = 'min(1320px,97vw)';
    browse.peekTitle.textContent = 'Loading…';
    browse.peekBody.innerHTML = '';
    var seq = ++browse.peekSeq;
    post(api, '/outline-peek', { path: r.path, i: r.i == null ? null : r.i }).then(function (b) {
      if (!browse || seq !== browse.peekSeq) return;
      if (!b.ok) { browse.peekTitle.textContent = b.error || 'Could not show that.'; return; }
      browse.peekTitle.textContent = (BADGE[b.kind] || 'FILE') + '  ' + b.title + (b.note ? '  \u00b7  ' + b.note : '');
      browse.peekBody.innerHTML = b.html;
      applyInlineStyles(browse.peekBody);
      browse.peekBody.scrollTop = 0;
    }).catch(function (e) { if (browse && seq === browse.peekSeq) browse.peekTitle.textContent = e.message || String(e); });
  }
  function closePeek() {
    if (!browse) return;
    browse.peekOn = false; browse.peekKey = null; browse.peekSeq += 1;
    browse.peek.style.display = 'none';
    browse.panel.style.width = 'min(820px,92vw)';
  }
  function togglePeek(api) {
    if (browse.peekOn) { closePeek(); return; }
    browse.peekOn = true;
    showPeek(api);
  }

  function addRow(r) {
    var i = browse.rows.length;
    browse.rows.push(r);
    r.el.addEventListener('mouseenter', function () { select(i); });
    // One click opens / expands, a double-click inserts. The single-click action waits a moment,
    // so the two clicks of a double-click don't also expand the row (or open its file) first.
    r.el.addEventListener('click', function (e) {
      select(i);
      if (e.detail > 1) return;
      clearTimeout(browse.clickTimer);
      browse.clickTimer = setTimeout(function () { if (r.toggle) r.toggle(); else if (r.open) r.open(); }, 280);
    });
    r.el.addEventListener('dblclick', function (e) {
      e.preventDefault();
      clearTimeout(browse.clickTimer);
      if (r.insert) r.insert(); else if (r.open) r.open();
    });
    r.el.addEventListener('contextmenu', function (e) { e.preventDefault(); if (r.toggle) r.toggle(); });
    browse.list.appendChild(r.el);
  }

  // ---- file list (and headings across every file when searching)
  function showFiles(api) {
    browse.mode = 'files';
    browse.input.placeholder = 'Search files, pockets, hats and blocks…';
    browse.hint.textContent = 'double-click or ↵ inserts a pocket / hat / block   click shows it in its file   tab peeks inside   ⇧↵ opens it in CardMirror   ⇧tab or ⌘1–4: all / pockets / hats / blocks   esc close';
    loadFiles(api);
  }

  function loadFiles(api) {
    var seq = ++browse.seq;
    var query = browse.input.value;
    browseStatus('Loading…');
    var kinds = browse.filter === 'all' ? [] : [browse.filter];
    post(api, '/outline-files', { query: query, kinds: kinds }).then(function (b) {
      if (!browse || seq !== browse.seq || browse.mode !== 'files') return;
      if (!b.ok) { browseStatus('Failed: ' + (b.error || 'unknown error')); return; }
      browse.list.innerHTML = ''; browse.rows = [];
      if (b.headings && b.headings.length) {
        var what = browse.filter === 'all' ? 'Pockets, hats and blocks' : (browse.filter === 'pocket' ? 'Pockets' : browse.filter === 'hat' ? 'Hats' : 'Blocks');
        browse.list.appendChild(el('div', { style: 'font-size:12px;opacity:.6;padding:8px 14px 2px;' }, what + ' (' + b.headingTotal +
          (b.headingTotal > b.headings.length ? ', showing ' + b.headings.length + '; type to narrow' : '') + ')'));
        b.headings.forEach(function (h) {
          var r = { el: row(h.k, h.t, 0, { sub: h.where }), path: h.path, i: h.i };
          r.insert = function () { insertItem(api, h.path, h.i, r.el); };
          r.open = function () { openFile(api, h.path, h.i); };
          addRow(r);
        });
        browse.list.appendChild(el('div', { style: 'font-size:12px;opacity:.6;padding:10px 14px 2px;' }, 'Files (' + b.fileTotal + ')'));
      }
      if (browse.filter !== 'all' && !(b.headings && b.headings.length)) browse.list.appendChild(el('div', { style: 'padding:10px 14px;opacity:.6;' }, 'No matches.'));
      if (browse.filter === 'all') b.files.forEach(function (f) {
        var c = f.counts || {};
        var sub = [c.pocket ? c.pocket + ' poc' : '', c.hat ? c.hat + ' hat' : '', c.block ? c.block + ' blk' : '', c.tag ? c.tag + ' cards' : ''].filter(Boolean).join(' · ');
        var r = { el: row('file', f.name, 0, { sub: sub }), path: f.path, i: null };
        r.el.children[1].textContent = 'FILE';
        r.open = function () { openFile(api, f.path); };
        addRow(r);
      });
      select(0);
      browseStatus(b.note || (browse.filter === 'all'
        ? b.fileTotal + ' files' + (query ? ' match' : '') + '. Enter opens a file; on a pocket, hat or block it inserts it with everything under it.'
        : b.headingTotal + ' ' + browse.filter + 's' + (query ? ' match' : '') + ' across your files. Enter inserts one with everything under it; Shift+Enter opens its file in CardMirror.'));
    }).catch(function (e) { if (browse) browseStatus(e.message || String(e)); });
  }

  // ---- one file's outline as a tree
  function openFile(api, path, focusIndex) {
    browse.mode = 'file';
    browse.input.value = '';
    browseStatus('Opening…');
    post(api, '/outline-file', { path: path }).then(function (b) {
      if (!browse) return;
      if (!b.ok) { browseStatus(b.error || 'Could not open that file.'); return; }
      browse.file = { path: path, name: b.name, items: b.items, collapsed: {} };
      // Start like CardMirror: pockets and hats open, blocks closed (unless we jumped into one).
      b.items.forEach(function (it, i) { if (it.k === 'block') browse.file.collapsed[i] = true; });
      if (focusIndex != null) delete browse.file.collapsed[focusIndex];
      browse.input.placeholder = 'Search in ' + b.name + '…';
      browse.hint.textContent = 'double-click or ↵ inserts   click or →/← expands   tab peeks inside   ⇧↵ opens it in CardMirror at that heading   ⇧tab or ⌘1–4: all / pockets / hats / blocks   esc back to files';
      renderFile(api, focusIndex, true);
      browseStatus(b.name + ' · ' + b.items.length + ' items. Enter or double-click inserts the item with everything under it.');
    }).catch(function (e) { if (browse) browseStatus(e.message || String(e)); });
  }

  function hasChildren(items, i) {
    var lvl = LEVEL[items[i].k];
    return lvl <= 2 && i + 1 < items.length && LEVEL[items[i + 1].k] > lvl;
  }

  function renderFile(api, focusIndex, toTop) {
    var f = browse.file, items = f.items;
    var ws = browse.input.value.toLowerCase().split(/\s+/).filter(Boolean);
    if (browse.filter !== 'all') {  // only pockets / hats / blocks, as a flat list with where they sit
      browse.list.innerHTML = ''; browse.rows = [];
      var trail = ['', '', ''];
      items.forEach(function (it, i) {
        var lvl = LEVEL[it.k];
        if (lvl <= 2) { trail[lvl] = it.t; for (var j = lvl + 1; j < 3; j += 1) trail[j] = ''; }
        if (it.k !== browse.filter) return;
        var t = (it.t || '').toLowerCase();
        if (!ws.every(function (w) { return t.indexOf(w) !== -1; })) return;
        var r = { el: row(it.k, it.t, 0, { sub: trail.slice(0, lvl).filter(Boolean).join(' › ') }), index: i, i: i, path: f.path };
        r.insert = function () { insertItem(api, f.path, i, r.el); };
        addRow(r);
      });
      if (!browse.rows.length) browse.list.appendChild(el('div', { style: 'padding:10px 14px;opacity:.6;' }, 'No matches.'));
      select(0);
      return;
    }
    var keep = null;
    if (ws.length) {  // matches plus the headings above them
      keep = {};
      var trail = [];
      items.forEach(function (it, i) {
        var lvl = LEVEL[it.k];
        trail = trail.filter(function (j) { return LEVEL[items[j].k] < lvl; });
        var t = (it.t || '').toLowerCase();
        if (ws.every(function (w) { return t.indexOf(w) !== -1; })) {
          keep[i] = true; trail.forEach(function (j) { keep[j] = true; });
        }
        if (lvl <= 2) trail.push(i);
      });
    }
    browse.list.innerHTML = ''; browse.rows = [];
    var hiddenBelow = 99, selIndex = 0;
    items.forEach(function (it, i) {
      var lvl = LEVEL[it.k];
      if (lvl > hiddenBelow) return;
      hiddenBelow = 99;
      if (keep && !keep[i]) return;
      var kids = hasChildren(items, i);
      var closed = kids && !keep && f.collapsed[i];
      if (closed) hiddenBelow = lvl;
      var r = { el: row(it.k, it.t, Math.min(lvl, 3), { arrow: kids ? (closed ? '›' : '⌄') : '' }), index: i, i: i, path: f.path };
      r.insert = function () { insertItem(api, f.path, i, r.el); };
      if (kids) r.toggle = function () { f.collapsed[i] = !f.collapsed[i]; renderFile(api, i); };
      if (i === focusIndex) selIndex = browse.rows.length;
      addRow(r);
    });
    select(selIndex);
    // "Show in its file": the heading you picked goes to the top of the list, not the file's start.
    if (toTop && focusIndex != null && browse.rows[selIndex]) browse.list.scrollTop = Math.max(0, browse.rows[selIndex].el.offsetTop - 4);
  }

  function insertItem(api, path, i, rowEl) {
    browseStatus('Inserting…');
    if (rowEl) rowEl.style.opacity = '.5';
    post(api, '/outline-insert', { path: path, i: i, docTitle: docTitleOf(api) }).then(function (b) {
      if (rowEl) rowEl.style.opacity = '1';
      if (b.status === 'ok') { browseStatus((b.message || 'Inserted.') + ' ✓'); return; }
      if (b.status === 'pending') { browseStatus('CardMirror is asking whether to allow Skep. Click Always Allow and it goes in. Don\'t insert again.'); return; }
      browseStatus(b.message || b.error || 'Could not insert that.');
    }).catch(function (e) { if (rowEl) rowEl.style.opacity = '1'; browseStatus(e.message || String(e)); });
  }

  function openBrowse(api) {
    if (browse) { closeBrowse(); return; }
    if (popup) closePopup();
    var dark = isDark();
    var bg = dark ? '#1f1f22' : '#ffffff', fg = dark ? '#eeeeee' : '#111111', line = dark ? '#3a3a40' : '#dddddd';
    var root = el('div', { style: 'position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.35);display:flex;align-items:flex-start;justify-content:center;padding-top:8vh;' });
    var panel = el('div', { style: 'width:min(820px,92vw);height:74vh;display:flex;flex-direction:column;background:' + bg + ';color:' + fg + ';border:1px solid ' + line + ';border-radius:12px;box-shadow:0 12px 40px rgba(0,0,0,.35);font-family:-apple-system,BlinkMacSystemFont,sans-serif;' });
    var status = el('div', { style: 'font-size:12px;opacity:.7;padding:8px 14px;border-bottom:1px solid ' + line + ';' }, '');
    var list = el('div', { style: 'overflow:auto;flex:1;padding:6px 0;position:relative;min-width:0;' });
    var mid = el('div', { style: 'display:flex;flex:1;min-height:0;' });
    var peek = el('div', { style: 'display:none;flex-direction:column;flex:1.25;min-width:0;border-left:1px solid ' + line + ';' });
    var peekTitle = el('div', { style: 'font-size:12px;opacity:.75;padding:8px 14px;border-bottom:1px solid ' + line + ';white-space:nowrap;overflow:hidden;text-overflow:ellipsis;' }, '');
    var peekBody = el('div', { style: 'overflow:auto;flex:1;padding:10px 16px;font-family:Calibri,Arial,sans-serif;font-size:14px;line-height:1.35;' });
    peek.appendChild(peekTitle); peek.appendChild(peekBody);
    mid.appendChild(list); mid.appendChild(peek);
    var foot = el('div', { style: 'border-top:1px solid ' + line + ';' });
    var input = el('input', { type: 'text', style: 'width:100%;box-sizing:border-box;font-size:17px;padding:12px 14px;border:none;outline:none;background:transparent;color:' + fg + ';' });
    var hint = el('div', { style: 'font-size:12px;opacity:.6;padding:8px 14px;border-top:1px solid ' + line + ';white-space:pre-wrap;' }, '');
    foot.appendChild(input); foot.appendChild(hint);
    var tabBar = el('div', { style: 'display:flex;gap:6px;padding:8px 12px;border-bottom:1px solid ' + line + ';align-items:center;' });
    panel.appendChild(tabBar); panel.appendChild(status); panel.appendChild(mid); panel.appendChild(foot);
    root.appendChild(panel);
    document.body.appendChild(root);
    browse = { root: root, list: list, input: input, status: status, hint: hint, line: line,
               selBg: dark ? '#2b3550' : '#dde6ff', rows: [], sel: -1, seq: 0, mode: 'files', file: null,
               filter: 'all', tabs: {}, api: api, panel: panel, peek: peek, peekTitle: peekTitle, peekBody: peekBody,
               peekOn: false, peekKey: null, peekSeq: 0, peekTimer: null, clickTimer: null };

    FILTERS.forEach(function (f, n) {
      var t = el('button', { title: f.label + ' (Shift+Tab or \u2318' + (n + 1) + ')' }, f.label);
      t.addEventListener('click', function () { setFilter(f.k); input.focus(); });
      browse.tabs[f.k] = t; tabBar.appendChild(t);
    });
    tabBar.appendChild(el('span', { style: 'font-size:11px;opacity:.55;margin-left:auto;' }, 'Shift+Tab switches · Tab peeks inside'));
    styleTabs();

    root.addEventListener('mousedown', function (e) { if (e.target === root) closeBrowse(); });
    var debounce = null;
    input.addEventListener('input', function () {
      clearTimeout(debounce);
      if (browse.mode === 'file') debounce = setTimeout(function () { renderFile(api); }, 120);
      else debounce = setTimeout(function () { loadFiles(api); }, 300);
    });
    panel.addEventListener('keydown', function (e) {
      e.stopPropagation();  // keep CardMirror shortcuts out of the popup
      var r = browse.rows[browse.sel];
      if (e.key === 'Tab' && e.shiftKey) { e.preventDefault(); cycleFilter(1); return; }
      if (e.key === 'Tab') { e.preventDefault(); togglePeek(api); return; }
      if (e.metaKey && e.key >= '1' && e.key <= '4') { e.preventDefault(); setFilter(FILTERS[+e.key - 1].k); return; }
      if (e.key === 'Enter' && r && r.path && (e.shiftKey !== enterOpens(api))) { e.preventDefault(); openInCardMirror(api, r.path, r.i); return; }
      if (e.key === 'Escape') {
        e.preventDefault();
        if (browse.peekOn) { closePeek(); return; }
        if (browse.mode === 'file') { browse.input.value = ''; showFiles(api); } else closeBrowse();
      } else if (e.key === 'ArrowDown') { e.preventDefault(); select(browse.sel + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); select(browse.sel - 1); }
      else if (e.key === 'ArrowRight' && r && r.toggle && browse.file && browse.file.collapsed[r.index]) { e.preventDefault(); r.toggle(); }
      else if (e.key === 'ArrowLeft' && r && r.toggle && browse.file && !browse.file.collapsed[r.index]) { e.preventDefault(); r.toggle(); }
      else if (e.key === 'Enter' && r) {
        e.preventDefault();
        // Files open; headings insert (Cmd+Enter on a search result opens it in its file instead).
        if (r.insert && !(e.metaKey && r.open)) r.insert();
        else if (r.open) r.open();
      }
    });
    input.focus();
    appIsRunning(api).then(function (up) {
      if (!browse) return;
      if (!up) browseStatus(NOT_RUNNING);
      showFiles(api);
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
          say(api, 'CardMirror ' + api.appVersion + ' cannot see Skep. Start the app, then try again. Apps it sees: ' + (names.join(', ') || 'none'));
          return;
        }
        if (!ours.running) {
          say(api, 'Skep is registered but not answering. Restart the app.');
          return;
        }
        return Promise.resolve(api.flowPost(APP_ID, '/ping', {})).then(function (r) {
          say(api, r && r.ok && r.status === 200
            ? 'Connected to Skep (CardMirror ' + api.appVersion + '). Auto-paste is ' + (timer ? 'on.' : 'off. Run "Skep: turn auto-paste on/off".')
            : 'Skep answered with an error: ' + JSON.stringify(r));
        });
      })
      .catch(function (e) { say(api, 'Connection check failed: ' + (e && e.message ? e.message : e)); });
  }

  if (typeof window.__registerCardMirrorPlugin !== 'function') return;
  window.__registerCardMirrorPlugin({
    id: PLUGIN_ID,
    name: 'Skep',
    apiVersion: 1,
    settings: [
      {
        key: 'enter-opens',
        label: 'Browse popup: Enter opens the file in CardMirror',
        type: 'boolean',
        default: false,
        description: 'On: Enter opens the whole file in its own CardMirror tab and Shift+Enter inserts. Off: the reverse.',
      },
    ],
    commands: [
      {
        id: 'skep.search',
        label: 'Skep: search cards',
        keywords: ['skep', 'debate', 'card', 'search', 'find', 'evidence', 'popup'],
        defaultKey: 'Mod-Shift-D',  // Cmd+Shift+D; change it in CardMirror's keybindings settings
        run: function (api) { openPopup(api); },
      },
      {
        id: 'skep.browse',
        label: 'Skep: browse pockets, hats and blocks',
        keywords: ['skep', 'browse', 'outline', 'pocket', 'hat', 'block', 'file', 'insert'],
        defaultKey: 'Mod-Shift-B',  // Cmd+Shift+B; change it in CardMirror's keybindings settings
        run: function (api) { openBrowse(api); },
      },
      {
        id: 'skep.auto-paste',
        label: 'Skep: turn auto-paste on/off',
        keywords: ['skep', 'debate', 'card', 'search', 'paste', 'auto'],
        run: function (api) { toggleAutoPaste(api); },
      },
      {
        id: 'skep.check',
        label: 'Skep: check connection',
        keywords: ['skep', 'debate', 'card', 'check', 'connection', 'status'],
        run: function (api) { return checkConnection(api); },
      },
      {
        id: 'skep.paste-now',
        label: 'Skep: paste waiting cards now',
        keywords: ['skep', 'debate', 'card', 'paste', 'now'],
        run: function (api) { return collect(api, true); },
      },
    ],
  });
})();
