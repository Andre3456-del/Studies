(function () {
  if (window.__shk) return; window.__shk = 1;
  var isApp = !!window.StudiesApp, T = window.top || window, P = location.pathname;
  var fine = window.matchMedia && matchMedia('(hover:hover) and (pointer:fine)').matches;
  var $ = function (id) { return document.getElementById(id); };
  var vis = function (el) { return !!el && !el.hidden && el.getClientRects().length > 0 && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden'; };
  var go = function (u) { T.location.href = u; };
  var click = function (id) { var b = $(id); if (b) { b.click(); return true; } return false; };
  var toast = function (t) { var el = $('toast'); if (!el) { el = document.createElement('div'); el.id = 'toast'; el.style.cssText = 'position:fixed;left:50%;bottom:90px;transform:translateX(-50%);z-index:310;background:rgba(10,20,45,.94);color:#fff;padding:10px 18px;border-radius:99px;font-size:14px;display:none'; document.body.appendChild(el); } el.textContent = t; el.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(function () { el.style.display = 'none'; }, 1800); };
  var inThread = !!$('thread') && !!$('sendForm'), inCall = !!$('endBtn');
  var typing = function () { var a = document.activeElement; return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable); };

  // ---- the list shown in Settings > Keyboard shortcuts ----
  var LIST = [
    ['Chats', [
      ['Search', 'Ctrl Alt /'], ['New chat', 'Ctrl Alt N'], ['New group', 'Ctrl Alt Shift N'],
      ['Next chat', 'Ctrl ]'], ['Previous chat', 'Ctrl ['], ['Open chat', 'Ctrl Alt 1..9'],
      ['Close chat', 'Escape'], ['Mark as unread', 'Ctrl Shift U'],
      ['Mute', 'Ctrl Shift M'], ['Archive chat', 'Ctrl Shift A'], ['Pin chat', 'Ctrl Alt Shift P'],
      ['Add chat to list', 'Ctrl Alt Shift L'], ['Open chat info', 'Alt I']]],
    ['Messages', [
      ['Reply', 'Alt R'], ['Forward', 'Ctrl Alt D'], ['Star message', 'Alt 8'], ['Edit last message', 'Ctrl ArrowUp'],
      ['Emoji panel', 'Ctrl Alt E'], ['Sticker panel', 'Ctrl Alt S'], ['Open attachment dropdown', 'Alt A'],
      ['Start recording', 'Ctrl Alt Shift R'], ['Send recording', 'Ctrl Enter'],
      ['Increase speed of voice message', 'Shift .'], ['Decrease speed of voice message', 'Shift ,']]],
    ['Go to', [
      ['Home', 'G then H'], ['News', 'G then N'], ['Saved news', 'G then S'], ['Materials', 'G then M'], ['CBT tests', 'G then T'], ['Videos', 'G then V'],
      ['Chats', 'G then C'], ['Find people', 'G then F'], ['AI assistant', 'G then A'], ['Notifications', 'G then I'], ['Profile', 'G then P'], ['Receipts', 'G then R'],
      ['Study guides', 'G then Y'], ['Uploads', 'G then U'], ['Post news', 'G then W'], ['Lecturer portal', 'G then L'], ['Admin', 'G then D'], ['Health', 'G then E']]],
    ['On a page', [['Search this page', '/'], ['New AI chat', 'Alt N']]],
    ['General', [
      ['Profile and About', 'Ctrl Alt P'], ['Settings', 'Alt S'], ['Keyboard shortcuts', '?'],
      ['Zoom in', 'Ctrl +'], ['Zoom out', 'Ctrl -'], ['Zoom reset', 'Ctrl 0']]],
    ['Calls', [
      ['Toggle camera', 'Ctrl Alt V'], ['Toggle mute', 'Ctrl Alt M'], ['Screen share', 'Ctrl Alt S'], ['End call', 'Ctrl Alt W']]]
  ];
  function keysHtml(s) { return s.split(' ').map(function (k) { if (k === 'then') return '<em style="font-style:normal;opacity:.6;font-size:13px">then</em>'; return '<kbd>' + k.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</kbd>'; }).join(''); }
  function showList() {
    if ($('shkOv')) return;
    var st = document.createElement('style');
    st.textContent = '#shkOv{position:fixed;inset:0;z-index:300;background:rgba(3,8,20,.72);display:flex;align-items:center;justify-content:center;padding:20px}#shkBox{background:var(--bg2,var(--bg));color:var(--fg);border:1px solid var(--line);border-radius:18px;width:min(940px,100%);max-height:88vh;display:flex;flex-direction:column;padding:22px 26px}#shkBox h2{margin:0 0 12px;font-size:26px}#shkBody{overflow:auto;flex:1;padding-right:6px}#shkBody h3{margin:18px 0 6px;font-size:18px}.shkg{display:grid;grid-template-columns:1fr 1fr;gap:0 40px}.shkr{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:9px 0;border-bottom:1px solid var(--line)}.shkr span{font-size:15px}.shkr div{display:flex;gap:6px;flex:none}.shkr kbd{font:600 13px system-ui,sans-serif;min-width:26px;text-align:center;padding:4px 8px;border-radius:7px;border:1px solid var(--line);background:rgba(120,170,255,.12);color:var(--fg)}#shkOk{align-self:flex-end;margin-top:14px;padding:10px 30px;border-radius:99px}@media(max-width:760px){.shkg{grid-template-columns:1fr}}';
    var ov = document.createElement('div'); ov.id = 'shkOv';
    var h = '<div id="shkBox" role="dialog" aria-label="Keyboard shortcuts"><h2>Keyboard shortcuts</h2><div id="shkBody">';
    LIST.forEach(function (g) { h += '<h3>' + g[0] + '</h3><div class="shkg">' + g[1].map(function (r) { return '<div class="shkr"><span>' + r[0] + '</span><div>' + keysHtml(r[1]) + '</div></div>'; }).join('') + '</div>'; });
    ov.innerHTML = h + '</div><button type="button" id="shkOk">OK</button></div>';
    document.head.appendChild(st); document.body.appendChild(ov);
    var close = function () { ov.remove(); st.remove(); };
    $('shkOk').onclick = close; ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
    ov.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
    $('shkOk').focus();
  }
  window.shkShow = showList;

  // the Settings row
  document.addEventListener('click', function (e) { var a = e.target.closest && e.target.closest('a[href="#shortcuts"]'); if (a) { e.preventDefault(); showList(); } });
  if (isApp || !fine) { var hide = function () { var a = document.querySelector('a[href="#shortcuts"]'); if (a) a.style.display = 'none'; }; hide(); document.addEventListener('DOMContentLoaded', hide); }
  if (location.hash === '#shortcuts' && !isApp && fine) setTimeout(showList, 200);

  // ---- G then a letter: go to a page ----
  var GO = { KeyH: ['/dashboard'], KeyN: ['/news'], KeyS: ['/news/saved'], KeyM: ['/materials'], KeyT: ['/materials?kind=cbt'], KeyV: ['/materials?kind=video'], KeyC: ['/chat'], KeyF: ['/chat?tab=find'], KeyA: ['/assistant'], KeyI: ['/notifications'], KeyP: ['/settings/profile'], KeyR: ['/receipts'], KeyY: ['/guides'],
    KeyU: ['/admin?tab=pages', '/lecturer/uploads'], KeyW: ['/admin?tab=news', '/uni/news'], KeyL: ['/lecturer/portal'], KeyD: ['/admin'], KeyE: ['/admin/health'] };
  function goTo(list, i) {
    i = i || 0; if (i >= list.length) { toast('Not available'); return; }
    if (list.length === 1 && i === 0 && !/^\/(admin|lecturer|uni)/.test(list[0])) return go(list[0]);
    fetch(list[i], { credentials: 'same-origin', redirect: 'manual' }).then(function (r) { if (r.type === 'opaqueredirect' || r.status >= 300) goTo(list, i + 1); else go(list[i]); }).catch(function () { go(list[i]); });
  }
  var gAt = 0;
  // ---- chat order, for next / previous / number ----
  function rowsHere() { return Array.prototype.slice.call(document.querySelectorAll('#chatList a.chat-item[data-key]')); }
  function chatRows(cb) {
    var r = rowsHere();
    if (r.length) return cb(r.map(function (a) { return a.getAttribute('href'); }), r);
    fetch('/chat', { credentials: 'same-origin' }).then(function (x) { return x.text(); }).then(function (t) {
      var d = new DOMParser().parseFromString(t, 'text/html'), rr = Array.prototype.slice.call(d.querySelectorAll('#chatList a.chat-item[data-key]'));
      cb(rr.map(function (a) { return a.getAttribute('href'); }), rr);
    }).catch(function () {});
  }
  function openSearch() { click('srchBtn'); setTimeout(function () { var i = $('csIn'); if (i) i.focus(); }, 80); }
  function step(n) { chatRows(function (h) { if (!h.length) return; var i = h.indexOf(P); go(h[i < 0 ? 0 : (i + n + h.length) % h.length]); }); }
  function nth(n) { chatRows(function (h) { if (h[n]) go(h[n]); }); }
  function curKey() { return window.shChat ? { kind: shChat.type === 'group' ? 'group' : 'dm', id: shChat.id } : null; }
  function pref(name, on, off, msgOn, msgOff) {
    var k = curKey(); if (!k) return;
    chatRows(function (h, rows) {
      var row = rows.filter(function (a) { return a.getAttribute('data-key') === k.kind + ':' + k.id; })[0];
      var now = row && row.getAttribute('data-' + name) === '1', action = off ? (now ? off : on) : on;
      fetch('/api/chats/prefs', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: action, items: [{ kind: k.kind, id: k.id }] }) })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (x) { if (!x.ok) { toast(x.j.error || 'Could not do that.'); return; } toast(action === on ? msgOn : msgOff); if (name === 'archived' || action === 'mark_unread') setTimeout(function () { go('/chat'); }, 500); })
        .catch(function () { toast('Could not reach the server.'); });
    });
  }
  function lastBubble(mine) { var all = document.querySelectorAll('#thread [data-id]'), out = null; for (var i = 0; i < all.length; i++) { var b = all[i]; if (!/^\d+$/.test(b.getAttribute('data-id') || '')) continue; if (mine && !b.classList.contains('me')) continue; out = b; } return out; }
  function target() { var ids = window.shChat ? shChat.ids() : []; return ids.length ? $('thread').querySelector('[data-id="' + ids[ids.length - 1] + '"]') : lastBubble(false); }
  function onTarget(btn) { var b = target(); if (!b || !window.shChat) return; shChat.pick(b.getAttribute('data-id')); setTimeout(function () { click(btn); }, 30); }
  function openPanel(tabIdx) {
    var p = $('panel'); if (!p) return;
    if (p.hidden) click('panelBtn');
    var t = p.querySelectorAll('[data-tab]'); if (t[tabIdx]) t[tabIdx].click();
  }
  function speed(d) { var a = Array.prototype.slice.call(document.querySelectorAll('audio')).filter(function (x) { return !x.paused; })[0]; if (!a) return false; a.playbackRate = Math.max(.5, Math.min(2, Math.round((a.playbackRate + d) * 100) / 100)); toast(a.playbackRate + 'x'); return true; }

  document.addEventListener('keydown', function (e) {
    if (e.defaultPrevented || e.isComposing || !fine) return;
    var c = e.ctrlKey, a = e.altKey, s = e.shiftKey, k = e.code, did = true;
    var shk = $('shkOv'); if (shk) { if (k === 'Escape') shk.querySelector('#shkOk').click(); return; }
    if (!c && !a && !s && !typing() && e.key.length === 1) {
      if (gAt && Date.now() - gAt < 1500) { gAt = 0; if (GO[k]) { e.preventDefault(); goTo(GO[k]); } return; }
      if (k === 'KeyG') { gAt = Date.now(); return; }
      if (e.key === '/') { var q = $('apIn') || document.querySelector('input[type=search],input[name=q]'); if (q) { e.preventDefault(); q.focus(); } else if ($('srchBtn')) { e.preventDefault(); openSearch(); } return; }
    }
    if (a && !c && !s && k === 'KeyN' && $('apNew')) { e.preventDefault(); click('apNew'); return; }
    if (!c && !a && e.key === '?') { if (typing()) return; e.preventDefault(); showList(); return; }
    if (s && !c && !a && (k === 'Period' || k === 'Comma')) { if (typing()) return; if (speed(k === 'Period' ? .25 : -.25)) e.preventDefault(); return; }
    // calls
    if (inCall && c && a && !s) {
      if (k === 'KeyV') click('camBtn'); else if (k === 'KeyM') click('micBtn'); else if (k === 'KeyS') click('shareBtn'); else if (k === 'KeyW') click('endBtn'); else did = false;
      if (did) { e.preventDefault(); return; }
    }
    if (c && a && !s) {
      if (k === 'Slash') { if ($('srchBtn')) openSearch(); else { try { sessionStorage.setItem('shFocus', '1'); } catch (x) {} go('/chat'); } }
      else if (k === 'KeyN') go('/chat?tab=find');
      else if (k === 'KeyP') go('/settings/profile');
      else if (/^Digit[1-9]$/.test(k)) nth(+k.slice(5) - 1);
      else if (k === 'KeyE' && inThread) openPanel(0);
      else if (k === 'KeyS' && inThread) openPanel(1);
      else if (k === 'KeyD' && inThread) onTarget('mFwd');
      else did = false;
    } else if (c && a && s) {
      if (k === 'KeyN') go('/chat/group/new');
      else if (k === 'KeyP' && inThread) pref('pinned', 'pin', 'unpin', 'Chat pinned', 'Chat unpinned');
      else if (k === 'KeyL' && inThread) pref('fav', 'favorite', 'unfavorite', 'Added to your list', 'Removed from your list');
      else if (k === 'KeyR' && inThread) click('micBtn');
      else did = false;
    } else if (c && s && !a) {
      if (k === 'KeyU' && inThread) pref('mark', 'mark_unread', null, 'Marked as unread', '');
      else if (k === 'KeyM' && inThread) pref('muted', 'mute', 'unmute', 'Muted', 'Unmuted');
      else if (k === 'KeyA' && inThread) pref('archived', 'archive', null, 'Chat archived', '');
      else did = false;
    } else if (c && !a && !s) {
      if (k === 'BracketRight') step(1);
      else if (k === 'BracketLeft') step(-1);
      else if (k === 'Enter' && $('recBar') && vis($('recBar'))) click('recSend');
      else if (k === 'ArrowUp' && inThread && $('msgInput') && document.activeElement === $('msgInput') && !$('msgInput').value) { var b = lastBubble(true); if (b && window.shChat && b.querySelector('.msg-text')) shChat.edit(b.getAttribute('data-id')); else did = false; }
      else did = false;
    } else if (a && !c && !s) {
      if (k === 'KeyS') go('/settings');
      else if (k === 'KeyI' && inThread) { var l = document.querySelector('.chat-head a:not(.topback)'); if (l) l.click(); }
      else if (k === 'KeyA' && inThread) click('attachBtn');
      else if (k === 'KeyR' && inThread) { var t = target(); if (t && window.shChat) shChat.reply(t.getAttribute('data-id')); }
      else if (k === 'Digit8' && inThread) onTarget('mStar');
      else did = false;
    } else if (k === 'Escape' && !c && !a && !s && inThread) {
      var sb = $('msgSelBar');
      if (window.shChat && shChat.ids().length) shChat.clear();
      else if ($('panel') && !$('panel').hidden) click('panelBtn');
      else if ($('csOv') && $('csOv').classList.contains('on')) click('csBack');
      else if ($('recBar') && vis($('recBar'))) click('recCancel');
      else if ($('replyBar') && vis($('replyBar'))) click('replyCancel');
      else if (typing() && document.activeElement.value) document.activeElement.blur();
      else go('/chat');
    } else did = false;
    if (did) e.preventDefault();
  });

  // search from anywhere lands in the chat list search box
  try { if (sessionStorage.getItem('shFocus') && $('srchBtn')) { sessionStorage.removeItem('shFocus'); openSearch(); } } catch (x) {}
})();
