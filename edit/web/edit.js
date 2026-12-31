// Edit page: tap a text, change it, Save. And the list of pages and unpublished changes at /edit.
(function () {
  var doc = document.documentElement, page = doc.dataset.edit;
  function el(tag, attrs) {
    var e = document.createElement(tag), kids = [].slice.call(arguments, 2);
    for (var k in attrs || {}) { var v = attrs[k]; if (v == null || v === false) continue; if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v); else if (k === 'checked' || k === 'disabled' || k === 'innerHTML') e[k] = v; else e.setAttribute(k, v); }
    kids.flat().forEach(function (c) { if (c != null && c !== false) e.append(c); });
    return e;
  }
  function call(method, url, body) {
    return fetch('/edit/api/' + url, { method: method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) })
      .catch(function () { throw new Error('There seems to be no internet connection. Please try again.'); })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || 'Something went wrong. Please try again.'); return j; }); });
  }

  // ------------------------------------------------ /edit: pages and unpublished changes
  var home = document.getElementById('mte-home');
  if (home) {
    var said = '';
    var draw = function () {
      return call('GET', 'home').then(function (d) {
        var boxes = [], msg = el('p', { role: 'status' }, said), ids = function (l) { return l.map(function (x) { return { page: x.page, key: x.key, draft: x.draft }; }); };
        var links = function (l) { return el('ul', { class: 'mte-list' }, l.map(function (x) { return el('li', {}, el('a', { href: x[0].indexOf('/edit/') === 0 ? x[0] : '/edit/page?p=' + encodeURIComponent(x[0]) }, x[1])); })); };
        var said2 = function (html) { return html === '' ? el('em', {}, '(removed)') : el('span', { innerHTML: html }); };
        function undo(x, ask) { return function () { if (confirm(ask)) call('POST', 'undo', { list: ids([x]) }).then(function () { said = 'Undone.'; return draw(); }).catch(function (e) { alert(e.message); }); }; }
        function row(x, box) {
          return el('div', { class: 'mte-ch' }, box || el('span'), el('div', {}, el('p', {}, el('a', { href: x.open }, x.name)), el('p', { class: 'was' }, 'Before: ', said2(x.before)), el('p', {}, 'Now: ', said2(x.after)),
            el('button', { type: 'button', class: 'mte-link', onclick: undo(x, box ? 'Undo this change? Staging goes back to the wording under "Before".' : 'Remove this edit?') }, box ? 'Undo' : 'Remove this edit')));
        }
        var go = el('button', { type: 'button', class: 'mte-btn on', onclick: function () {
          var l = d.waiting.filter(function (x, i) { return boxes[i].checked; });
          if (!confirm('Publish ' + (l.length === 1 ? 'this change' : 'these ' + l.length + ' changes') + ' on the live website?')) return;
          go.disabled = true; go.textContent = 'Publishing…';
          call('POST', 'publish', { list: ids(l) }).then(function (r) {
            said = r.unseen == null ? 'Published, but the live website did not answer just now. Please check it in a minute.'
              : r.unseen ? 'Published. ' + r.unseen + ' of them will not show yet, because that part of the live website is still an older version. They will appear when that page is next pushed live.' : 'Published. The live website shows it now.';
            if (r.changed) said += ' ' + r.changed + ' changed again meanwhile, so they are still in the list.';
            return draw();
          }).catch(function (e) { alert(e.message); tell(); });
        } });
        function tell() { var n = boxes.filter(function (b) { return b.checked; }).length; go.disabled = !n || !d.live; go.textContent = 'Publish ' + (n === 1 ? '1 change' : n + ' changes'); }
        boxes = d.waiting.map(function (x) { return el('input', { type: 'checkbox', checked: true, 'aria-label': 'Publish this change on ' + x.name, onchange: tell }); });
        tell();
        home.textContent = '';
        home.append.apply(home, [el('h1', {}, 'Edit the website'), el('p', {}, 'Open a page, tap any text to change it, and press Save. Your change shows on staging at once. The live website changes only when you publish.'), msg]
          .concat(d.waiting.length ? [el('h2', {}, 'Not published yet (' + d.waiting.length + ')'), d.live ? '' : el('p', { class: 'mte-note' }, 'The live website is not connected to this page yet, so these changes show only on staging.')].concat(d.waiting.map(function (x, i) { return row(x, boxes[i]); }), [el('div', { class: 'mte-acts' }, go)]) : [],
            d.lost.length ? [el('h2', {}, 'Edits that no longer show'), el('p', {}, 'The original text of these was changed or moved later, so the edits have no place on the page now. Make the change again there if you still want it.')].concat(d.lost.map(function (x) { return row(x); })) : [],
            [el('h2', {}, 'Application forms'), links(d.forms), el('p', {}, el('a', { href: '/apply/review' }, 'Interview questions are in the question bank')), el('h2', {}, 'Pages'), links(d.pages), el('h2', {}, 'Articles'), links(d.posts), el('p', { style: 'margin-top:40px;color:#555' }, 'Signed in as ' + d.user + '. ', el('a', { href: '/apply/login?to=edit' }, 'Switch account'))]));
      }).catch(function (e) { home.textContent = ''; home.append(el('p', {}, e.message)); });
    };
    draw(); return;
  }
  if (!page) return;

  // ------------------------------------------------ one page
  var B = {}, on = null, before = '', busy = false, range = null, count = null;
  var bar = el('div', { class: 'mte-in' }), wrap = el('div', { class: 'mte-bar', role: 'region', 'aria-label': 'Editing' }, bar), note = el('p', { class: 'note', role: 'status' });
  function fit() { doc.style.setProperty('--mte-bar', wrap.offsetHeight + 'px'); }
  function say(t, err) { note.textContent = t; note.className = 'note' + (err ? ' err' : ''); note.hidden = !t; }
  function btn(t, fn, cls, label) { return el('button', { type: 'button', class: 'mte-btn ' + (cls || ''), 'aria-label': label, title: label, onclick: fn }, t); }
  function changed() { return on && on.innerHTML !== before; }
  var bold = btn(el('b', {}, 'B'), function () { cmd('bold'); }, 'sym', 'Bold'), ital = btn(el('i', {}, 'I'), function () { cmd('italic'); }, 'sym', 'Italic'), lnk = btn('Link', link, 'sym', 'Add or change a link'), save = btn('Save', function () { store(); }, 'on');
  wrap.addEventListener('mousedown', function (e) { if (e.target.closest('button')) e.preventDefault(); }); // keep the text selected
  function idle() {
    bar.textContent = '';
    bar.append(el('a', { href: '/edit' }, '← All pages'), el('span', { class: 'grow' }, el('b', {}, doc.dataset.name)), el('a', { href: doc.dataset.view || page }, 'See it on staging'), count ? el('a', { href: '/edit' }, count === 1 ? '1 change to publish' : count + ' changes to publish') : '', note);
    fit();
  }
  function tools() {
    var b = B[on.dataset.k], heavy = parseInt(getComputedStyle(on).fontWeight, 10) >= 600;
    bar.textContent = '';
    if (!b.plain && !heavy) bar.append(bold);
    if (!b.plain) bar.append(ital, lnk);
    bar.append(el('span', { class: 'grow' }));
    if (b.was != null) bar.append(btn('Original', function () { if (confirm('Put back the original wording?\n\n' + el('div', { innerHTML: b.orig }).textContent)) store(null, true); }, '', 'Put back the original wording'));
    bar.append(btn('Cancel', cancel), save, note);
    var shared = page === 'form' && !/^(internship|junior-architect|site-engineer)\./.test(on.dataset.k) ? 'Every application form that has this text will change. ' : '';
    say(shared + (b.warn || (b.plain ? '' : 'You can also type **bold**, *italic* or [words](address).' + (/^(P|LI)$/.test(on.tagName) ? ' A blank line starts a new ' + (on.tagName === 'LI' ? 'point.' : 'paragraph.') : ''))));
    fit();
  }
  function marks() { if (on) { bold.setAttribute('aria-pressed', document.queryCommandState('bold')); ital.setAttribute('aria-pressed', document.queryCommandState('italic')); } }
  document.addEventListener('selectionchange', marks);
  function cmd(c) { document.execCommand('styleWithCSS', false, false); document.execCommand(c); marks(); }
  function link() {
    var s = getSelection(); if (!s.rangeCount || !on.contains(s.anchorNode)) return;
    range = s.getRangeAt(0);
    var n = s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentNode, a = n.closest('a'); if (a && !on.contains(a)) a = null;
    if (!a && range.collapsed) return say('Select the words for the link first, then press Link.', true);
    var h = prompt('Address of the link. Leave it empty to remove the link.', a ? a.getAttribute('href') : 'https://');
    if (h === null) return;
    h = h.trim(); if (h === 'https://') h = '';
    if (/^www\./i.test(h)) h = 'https://' + h;
    if (/^[^\s@/:]+@[^\s@/]+\.[^\s@/]+$/.test(h)) h = 'mailto:' + h;
    if (h && !/^(https?:\/\/|mailto:|tel:|\/)/i.test(h)) return say('A link starts with https://, or with / for a page on this website, such as /renovation.', true);
    if (a) { if (h) a.setAttribute('href', h); else a.replaceWith.apply(a, [].slice.call(a.childNodes)); return; }
    s.removeAllRanges(); s.addRange(range);
    if (h) document.execCommand('createLink', false, h);
  }
  function caret(x, y) {
    var r = null, s = getSelection();
    if (document.caretRangeFromPoint) r = document.caretRangeFromPoint(x, y);
    else if (document.caretPositionFromPoint) { var p = document.caretPositionFromPoint(x, y); if (p) { r = document.createRange(); r.setStart(p.offsetNode, p.offset); } }
    if (!r || !on.contains(r.startContainer)) { r = document.createRange(); r.selectNodeContents(on); r.collapse(false); }
    r.collapse(true); s.removeAllRanges(); s.addRange(r);
  }
  function open(e, x, y) {
    on = e; on.classList.add('mte-on'); on.contentEditable = 'true'; before = on.innerHTML; on.focus({ preventScroll: true }); caret(x, y); tools(); marks();
  }
  function close() { on.classList.remove('mte-on'); on.removeAttribute('contenteditable'); on.blur(); on = null; }
  function cancel() { if (busy || !on) return; if (changed() && !confirm('Leave without saving this change?')) return; on.innerHTML = before; close(); say(''); idle(); }
  function store(html, back) {
    if (busy || !on) return Promise.resolve(false);
    if (!back && !changed()) { close(); say(''); idle(); return Promise.resolve(true); }
    var k = on.dataset.k; busy = true; save.disabled = true; save.textContent = 'Saving…';
    return call('PUT', 'text', { page: page, key: k, html: back ? null : on.innerHTML, was: B[k].was }).then(function (r) {
      // The same sentence can stand in more than one place on a form
      document.querySelectorAll('[data-k="' + k + '"]').forEach(function (n) { n.innerHTML = r.html; n.classList.toggle('mte-waiting', r.waiting); });
      B[k].was = r.was; count = r.count; close(); say('Saved. Staging shows it now.'); idle(); return true;
    }, function (e) { say(e.message, true); fit(); return false; }).then(function (ok) { busy = false; save.disabled = false; save.textContent = 'Save'; return ok; });
  }
  // Capture, so that links, buttons and photos on the page do nothing while editing
  document.addEventListener('click', function (e) {
    if (wrap.contains(e.target) || (on && on.contains(e.target) && !e.target.closest('a'))) return;
    var t = e.target.closest('[data-k]'), a = e.target.closest('a'), from = e.target.closest('[data-from]');
    e.stopPropagation();
    if (a || t || e.target.closest('label,button')) e.preventDefault();
    if (on && on.contains(e.target)) return;
    if (t && B[t.dataset.k]) { var x = e.clientX, y = e.clientY; if (on) store().then(function (ok) { if (ok) open(t, x, y); }); else open(t, x, y); return; }
    if (e.target.closest('.menu-btn')) return void document.querySelector('.top').classList.toggle('open');
    if (from) return void leave('/edit/page?p=' + encodeURIComponent(from.dataset.from), 'This text comes from the article, and follows it when you change it there. Open the article?');
    var h = a && a.closest('nav,.brand,.card,.offer,.chips,.cats') && a.getAttribute('href');
    if (h && h[0] === '/') leave(/^\/(internship|junior-architect|site-engineer)$/.test(h) ? '/edit/form' + h : '/edit/page?p=' + encodeURIComponent(h));
  }, true);
  function leave(to, ask) {
    var go = function () { fetch(to, { method: 'HEAD', credentials: 'same-origin' }).then(function (r) { if (r.ok) location.href = to; else { say('That page has no text to edit here.', true); fit(); } }); };
    if (ask && !confirm(ask)) return;
    if (on) store().then(function (ok) { if (ok) go(); }); else go();
  }
  document.addEventListener('keydown', function (e) {
    if (!on || !on.contains(e.target)) return;
    if (e.key === 'Escape') { e.preventDefault(); cancel(); }
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (!B[on.dataset.k].plain) document.execCommand('insertLineBreak'); }
    if ((e.ctrlKey || e.metaKey) && /^[us]$/i.test(e.key)) { e.preventDefault(); if (/s/i.test(e.key)) store(); }
  });
  // Phone keyboards do not always send Enter as a key
  document.addEventListener('beforeinput', function (e) {
    if (!on || !on.contains(e.target)) return;
    if (e.inputType === 'insertParagraph' || (e.inputType === 'insertLineBreak' && B[on.dataset.k].plain)) { e.preventDefault(); if (!B[on.dataset.k].plain) document.execCommand('insertLineBreak'); }
  });
  document.addEventListener('paste', function (e) {
    if (!on || !on.contains(e.target)) return;
    e.preventDefault();
    var t = (e.clipboardData.getData('text/plain') || '').replace(/\r/g, '').trim();
    if (B[on.dataset.k].plain) t = t.replace(/\s*\n\s*/g, ' ');
    var d = el('div', {}, t); document.execCommand('insertHTML', false, d.innerHTML.replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>'));
  });
  document.addEventListener('drop', function (e) { if (on) e.preventDefault(); });
  window.addEventListener('beforeunload', function (e) { if (changed()) { e.preventDefault(); e.returnValue = ''; } });
  window.addEventListener('resize', fit);
  function begin() {
    document.body.prepend(wrap); say('Loading…'); idle();
    call('GET', 'blocks?page=' + encodeURIComponent(page)).then(function (r) {
      B = r.blocks; count = r.count;
      document.querySelectorAll('[data-k]').forEach(function (n) { var b = B[n.dataset.k]; if (b && b.waiting) n.classList.add('mte-waiting'); });
      say('Tap any outlined text to change it.' + (count ? ' Green outlines are changes you have not published yet.' : '')); idle();
    }).catch(function (e) { say(e.message, true); fit(); });
  }
  if (page === 'form') document.addEventListener('mte-ready', begin); else begin();
})();
