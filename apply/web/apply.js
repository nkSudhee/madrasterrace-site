// The candidate's side of the application form
(function () {
  var root = document.getElementById('apply'), role = root.dataset.role, S, form, app, step = 0, timer = null, dirty = false, saving = null, steps = [], opened = 0, W = {}, EDIT = document.documentElement.dataset.edit === 'form';
  function el(tag, attrs) {
    var e = document.createElement(tag), kids = [].slice.call(arguments, 2);
    for (var k in attrs || {}) {
      var v = attrs[k];
      if (v == null || v === false) continue;
      if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
      else if (k === 'value' || k === 'checked' || k === 'disabled') e[k] = v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    kids.forEach(function (c) { if (c != null) e.append(c); });
    return e;
  }
  // ------------------------------------------------ wording: every sentence has a key, and the directors can change it on /edit
  function T(key, fill) {
    var s = el('span', EDIT ? { 'data-k': key } : {}); s.innerHTML = W[key]; // cleaned on the server: only bold, italic, links and line breaks
    if (EDIT) return s;
    var parts = [], w = document.createTreeWalker(s, NodeFilter.SHOW_TEXT); while (w.nextNode()) parts.push(w.currentNode);
    parts.forEach(function (n) {
      if (!fill || n.data.indexOf('{') < 0) return;
      n.replaceWith.apply(n, n.data.split(/(\{[^}]+\})/).map(function (x) { var k = x.slice(1, -1); return x[0] === '{' && Object.prototype.hasOwnProperty.call(fill, k) ? fill[k]() : x; }));
    });
    return s;
  }
  function P(tag, attrs, key, fill) { return W[key] || EDIT ? el(tag, attrs, T(key, fill)) : null; } // a text left empty is not shown at all
  function B(attrs, key) { return EDIT ? el('span', { class: attrs.class }, T(key)) : el('button', attrs, T(key)); }
  function ref() { return el('strong', {}, app.ref); }
  function call(method, url, body, raw) {
    return fetch('/apply/api/' + url, { method: method, credentials: 'same-origin', headers: raw ? { 'Content-Type': 'application/octet-stream' } : body ? { 'Content-Type': 'application/json' } : {}, body: raw || (body && JSON.stringify(body)) })
      .catch(function () { throw new Error('There seems to be no internet connection. Your text is still on this page. Please try again.'); })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (r.ok) return j;
          var e = new Error(j.error || 'Something went wrong. Please try again.'); e.status = r.status; e.missing = j.missing; throw e;
        });
      });
  }
  function show() {
    root.textContent = '';
    [].slice.call(arguments).forEach(function (n) { if (n) root.append(n); });
  }
  function toTop() { var y = root.getBoundingClientRect().top + window.scrollY - 80; window.scrollTo(0, Math.max(0, y)); }

  // ------------------------------------------------ saving as they type
  function payload() {
    return { role: role, details: app.details, answers: app.answers, typing: app.typing, situations: app.situations, portfolioBy: app.portfolioBy, portfolioLink: app.portfolioLink, portfolioNote: app.portfolioNote, aiUse: app.aiUse, aiNote: app.aiNote };
  }
  function status(t) { var s = root.querySelector('.saved'); if (s) s.textContent = t; }
  function touch() { dirty = true; status('Saving…'); clearTimeout(timer); timer = setTimeout(function () { save().catch(function () {}); }, 1200); }
  function save() {
    clearTimeout(timer);
    if (saving) return saving.catch(function () {}).then(save);
    if (!dirty) return Promise.resolve();
    dirty = false;
    saving = call('PUT', 'save', payload()).then(function () { saving = null; if (!dirty) status('Saved'); }, function (e) { saving = null; dirty = true; status('Not saved yet. ' + e.message); throw e; });
    return saving;
  }
  window.addEventListener('beforeunload', function (e) { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

  // ------------------------------------------------ parts of the form
  // Dates are always DD/MM/YYYY, whatever the phone or browser is set to. They are kept as YYYY-MM-DD.
  function dateBox(id, f, value, set) {
    var show = function (iso) { return /^\d{4}-\d\d-\d\d$/.test(iso || '') ? iso.split('-').reverse().join('/') : ''; };
    var err = el('p', { class: 'err', role: 'alert' }), cal = el('input', { type: 'date', tabindex: '-1', 'aria-label': 'Choose from a calendar', value: value || '',
      onclick: function () { try { cal.showPicker(); } catch (e) {} }, onchange: function () { box.value = show(cal.value); err.textContent = ''; set(cal.value); touch(); } });
    var box = el('input', { id: id, name: f.key, type: 'text', inputmode: 'numeric', autocomplete: 'off', placeholder: 'DD/MM/YYYY', maxlength: 10, 'aria-describedby': f.help ? id + '-h' : null, value: show(value),
      oninput: function (e) {
        if (e.inputType !== 'deleteContentBackward' && /^(\d\d|\d{1,2}\/\d\d)$/.test(box.value)) box.value += '/';
        box.value = box.value.replace(/[-. ]/g, '/').replace(/\/\/+/g, '/');
        var iso = read(); if (iso) err.textContent = ''; cal.value = iso; set(iso); touch();
      },
      onblur: function () { var iso = read(); if (iso) box.value = show(iso); err.textContent = box.value && !iso ? 'Please write the date as DD/MM/YYYY, for example 01/06/2027.' : ''; } });
    function read() {
      var m = box.value.match(/^(\d{1,2})\/?(\d{1,2})\/?(\d{4}|\d\d)$/); if (!m) return '';
      var iso = (m[3].length === 2 ? '20' : '') + m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2), d = new Date(iso);
      return !/^20/.test(iso) || isNaN(d) || d.toISOString().slice(0, 10) !== iso ? '' : iso;
    }
    return el('div', {}, el('div', { class: 'date' }, box, el('span', { class: 'cal' }, el('span', { 'aria-hidden': 'true' }, 'Calendar'), cal)), err);
  }
  function field(f, value, set) {
    var id = 'f-' + f.key, area = f.type === 'area';
    var i = f.type === 'date' ? dateBox(id, f, value, set) : el(area ? 'textarea' : 'input', { id: id, name: f.key, type: area ? null : f.type, min: f.min, max: f.max, class: area ? 'sm' : null, autocomplete: f.autocomplete, 'aria-describedby': f.help ? id + '-h' : null, value: value || '',
      oninput: function () { set(i.value); touch(); } });
    return el('div', { class: 'f' }, el('label', { for: id }, T('field.' + f.key + '.label')), f.help || (EDIT && f.helps) ? P('p', { class: 'help', id: id + '-h' }, 'field.' + f.key + '.help') : null, i);
  }
  function options(name, legend, list, value, set, help) {
    return el.apply(null, ['fieldset', { class: 'f' }, el('legend', {}, legend), help ? P('p', { class: 'help' }, help) : null].concat(list.map(function (o) {
      return el('label', { class: 'opt' }, el('input', { type: 'radio', name: name, checked: value === o[0], onchange: function () { set(o[0]); touch(); } }), T(o[1]));
    })));
  }
  function has(kind) { return app.files.some(function (f) { return f.kind === kind; }); }
  function upload(kind, label, accept, prepare) {
    var msg = el('p', { class: 'count', role: 'status' }, has(kind) ? 'Uploaded. Choose again to replace it.' : ''), id = 'up-' + kind;
    var input = el('input', { type: 'file', id: id, accept: accept, onchange: function () {
      var file = input.files[0]; if (!file) return;
      msg.className = 'count'; msg.textContent = 'Uploading…'; input.disabled = true;
      Promise.resolve(prepare ? prepare(file) : file).then(function (b) {
        if (b.size > 15 * 1024 * 1024) throw new Error('That file is larger than 15 MB. Please make it smaller, or give a link.');
        return call('PUT', 'file/' + kind + '?role=' + role, null, b);
      }).then(function (r) { app.files = r.files; msg.textContent = 'Uploaded. Choose again to replace it.'; }, function (e) { msg.className = 'count err'; msg.textContent = e.message; })
        .then(function () { input.disabled = false; });
    } });
    return el('div', { class: 'f' }, el('label', { for: id }, T(label)), el('div', { class: 'file' }, input, msg));
  }
  // Phone photos are made smaller before upload
  function shrink(file) {
    return new Promise(function (ok, no) {
      var im = new Image(), url = URL.createObjectURL(file);
      im.onerror = function () { no(new Error('That photo could not be read. Please use a JPG or PNG.')); };
      im.onload = function () {
        var k = Math.min(1, 1800 / Math.max(im.naturalWidth, im.naturalHeight)), c = el('canvas');
        c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
        var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        c.toBlob(function (b) { b ? ok(b) : no(new Error('That photo could not be read. Please use a JPG or PNG.')); }, 'image/jpeg', 0.85);
      };
      im.src = url;
    });
  }
  function mail() { return el('a', { href: 'mailto:info@madrasterrace.com?subject=' + encodeURIComponent('Portfolio ' + app.ref) }, 'info@madrasterrace.com'); }
  function count(t) { return (t.match(/\S+/g) || []).length; }

  function details() {
    return [P('h2', {}, 'about.title')].concat(form.fields.map(function (f) { return field(f, app.details[f.key], function (v) { app.details[f.key] = v; }); }));
  }
  function portfolio() {
    var how = el('div');
    function draw2() {
      how.textContent = '';
      if (EDIT || app.portfolioBy === 'form') how.append(upload('portfolio', 'portfolio.pdf', 'application/pdf,.pdf'),
        field({ key: 'plink', type: 'url', help: W['field.plink.help'], helps: true }, app.portfolioLink, function (v) { app.portfolioLink = v; }));
      if (EDIT || app.portfolioBy === 'email') how.append(P('p', { class: 'note' }, 'portfolio.emailNote', { 'our email': mail, 'reference number': ref }));
    }
    draw2();
    return [P('h2', {}, 'portfolio.title'),
      P('p', {}, 'portfolio.note'),
      options('by', T('portfolio.how'), [['form', 'portfolio.form'], ['email', 'portfolio.email']].concat(form.portfolio === 'optional' ? [['none', 'portfolio.none']] : []), app.portfolioBy, function (v) { app.portfolioBy = v; draw2(); }),
      how,
      field({ key: 'pnote', type: 'area' }, app.portfolioNote, function (v) { app.portfolioNote = v; })];
  }
  function question(q, n, total) {
    return function () {
      var t = app.typing[q.id] = app.typing[q.id] || { pasted: 0, seconds: 0 }, box, c = el('p', { class: 'count' });
      function tell() { c.textContent = count(box.value) + ' words'; }
      box = el('textarea', { id: 'answer', 'aria-label': 'Your answer', value: app.answers[q.id] || '',
        oninput: function () { app.answers[q.id] = box.value; tell(); touch(); },
        onpaste: function (e) { t.pasted += ((e.clipboardData || window.clipboardData).getData('text') || '').length; } });
      tell();
      return [el('p', { class: 'dim help' }, 'Question ' + n + ' of ' + total + (q.topic === 'everyone' ? '' : ': '), q.topic === 'everyone' ? null : T('topic.' + q.topic)), el('p', { class: 'prompt' }, q.text),
        P('p', { class: 'help' }, 'question.help'), box, c];
    };
  }
  function situations() {
    return [P('h2', {}, 'situations.title'), P('p', {}, 'situations.lead')].concat(form.situations.map(function (s, i) {
      var v = app.situations[i] || '', known = s[1].indexOf(v) >= 0, other = el('input', { type: 'text', 'aria-label': 'Your own answer', value: known ? '' : v, oninput: function () { app.situations[i] = other.value; own.checked = true; touch(); } });
      var key = role + '.s' + i, set = options('s' + i, el('span', {}, (i + 1) + '. ', T(key)), s[1].map(function (o, j) { return [o, key + '.' + j]; }), v, function (x) { app.situations[i] = x; });
      var own = el('input', { type: 'radio', name: 's' + i, checked: !!v && !known, onchange: function () { app.situations[i] = other.value; other.focus(); touch(); } });
      set.append(el('label', { class: 'opt' }, own, T('situations.other')), other);
      return set;
    }));
  }
  function sketch(q) {
    return function () {
      return [P('h2', {}, 'sketch.title'), el('p', { class: 'prompt' }, q.text),
        P('p', {}, 'sketch.how', { 'reference number': ref }),
        upload('sketch', 'sketch.photo', 'image/*', shrink)];
    };
  }
  function finish() {
    return [P('h2', {}, 'finish.title'),
      options('ai', T('finish.ai'), [['none', 'finish.none'], ['language', 'finish.language'], ['more', 'finish.more']], app.aiUse, function (v) { app.aiUse = v; }, 'finish.aiHelp'),
      field({ key: 'ainote', type: 'text' }, app.aiNote, function (v) { app.aiNote = v; }),
      P('p', {}, 'finish.final'), el('div', { id: 'gaps', role: 'alert' })];
  }

  function build() {
    var qs = app.questions.filter(function (q) { return q.topic !== 'sketch'; }), sk = app.questions.filter(function (q) { return q.topic === 'sketch'; })[0];
    steps = [details];
    if (form.portfolio !== 'none') steps.push(portfolio);
    qs.forEach(function (q, i) { var s = question(q, i + 1, qs.length); s.q = q; s.n = i + 1; steps.push(s); });
    if (form.situations.length) steps.push(situations);
    if (sk) steps.push(sketch(sk));
    steps.push(finish);
  }
  function clock() { // time spent with a question open
    var q = steps[step] && steps[step].q;
    if (q && opened) { app.typing[q.id].seconds += Math.round((Date.now() - opened) / 1000); dirty = true; }
    opened = 0;
  }
  document.addEventListener('visibilitychange', function () { if (!app || !steps.length || app.status !== 'draft') return; if (document.hidden) { clock(); save().catch(function () {}); } else if (steps[step].q) opened = Date.now(); });

  function go(n) {
    clock(); step = Math.max(0, Math.min(steps.length - 1, n)); save().catch(function () {}); draw(); toTop();
    try { sessionStorage.setItem('ap-step-' + app.ref, step); } catch (e) {}
  }
  function draw() {
    var last = step === steps.length - 1, bar = el('div', { class: 'steps', 'aria-hidden': 'true' });
    steps.forEach(function (_, i) { bar.append(el('i', { class: i <= step ? 'on' : '' })); });
    show.apply(null, [bar, el('p', { class: 'where' }, el('span', {}, 'Step ' + (step + 1) + ' of ' + steps.length + ' · ' + app.ref), el('span', { class: 'saved', role: 'status' }, 'Saved as you type'))]
      .concat(steps[step](), [el('div', { class: 'go' },
        step > 0 ? B({ type: 'button', class: 'btn alt', onclick: function () { go(step - 1); } }, 'btn.back') : el('span'),
        last ? B({ type: 'button', class: 'btn', id: 'send', onclick: submit }, 'finish.submit') : B({ type: 'button', class: 'btn', onclick: function () { go(step + 1); } }, 'btn.next'))]));
    if (steps[step].q) opened = Date.now();
  }
  function submit() {
    var b = document.getElementById('send'), g = document.getElementById('gaps');
    b.disabled = true; b.textContent = 'Checking…'; g.textContent = '';
    g.append(el('p', {}, 'Checking your application. This can take a minute, so please keep this page open.'));
    dirty = true;
    save().then(function () { return call('POST', 'submit', { role: role }); }).then(function (r) {
      if (r.done) { app.status = 'submitted'; dirty = false; done(); } else { app.alerted = true; Object.assign(W, r.text); alertAbout(r.alert); }
      toTop();
    }).catch(function (e) {
      b.disabled = false; b.textContent = ''; b.append(T('finish.submit')); g.textContent = '';
      g.append(el('p', { class: 'err' }, e.message));
      if (e.missing) g.append(el.apply(null, ['ul', {}].concat(e.missing.map(function (m) { return el('li', {}, m); }))));
    });
  }
  function alertAbout(list) {
    var names = list.map(function (n) { return 'Question ' + n; }).join(', ');
    show(P('h1', {}, 'alert.title'),
      P('p', {}, 'alert.body', { 'the questions': function () { return el('strong', {}, names); } }),
      P('p', {}, 'alert.ask'),
      el('div', { class: 'go' },
        B({ type: 'button', class: 'btn alt', onclick: function () { step = steps.length - 1; draw(); submit(); } }, 'alert.keep'),
        B({ type: 'button', class: 'btn', onclick: function () { var i = steps.findIndex(function (s) { return s.n === list[0]; }); step = steps.length - 1; go(i < 0 ? 0 : i); } }, 'alert.rewrite')));
  }
  function done() {
    show(P('h1', {}, 'done.title'),
      P('p', {}, 'done.received', { 'reference number': ref }),
      EDIT || app.portfolioBy === 'email' ? P('p', { class: 'note' }, 'done.email', { 'our email': mail, 'reference number': ref }) : null,
      P('p', {}, 'done.next'), P('p', {}, 'done.back'), EDIT ? null : who());
  }
  // A candidate who comes back after submitting. kind: received | shortlist | decline
  function standing(kind) {
    var k = 'status.' + kind + '.', no = { 'reference number': ref };
    show.apply(null, [P('h1', {}, k + 'title'), P('p', {}, k + 'body', no)].concat(
      kind === 'received' && !EDIT && app.portfolioBy === 'email' && !app.portfolioReceived ? P('p', { class: 'note' }, 'done.email', { 'our email': mail, 'reference number': ref }) : null,
      kind === 'decline' ? [P('p', {}, k + 'tips'), el.apply(null, ['ul', {}].concat([1, 2, 3, 4].map(function (n) { return P('li', {}, k + 'tip' + n); }))), P('p', {}, k + 'again')] : null,
      EDIT ? null : who()));
  }
  function who() {
    return el('p', { class: 'help' }, 'Signed in as ' + S.user.email + '. ', el('button', { type: 'button', class: 'link', onclick: function () { call('POST', 'logout', {}).then(function () { location.reload(); }); } }, 'Sign out'));
  }
  function intro() {
    var ok, err = el('p', { class: 'err', role: 'alert' }), signed = !!S.user;
    var info = el('ul', {}, P('li', {}, 'intro.time'),
      form.everyone ? P('li', {}, 'intro.questionsMore', { 'number of questions': function () { return form.everyone === 1 ? 'one question' : form.everyone + ' questions'; } }) : P('li', {}, 'intro.questions'),
      P('li', {}, 'intro.portfolio'), P('li', {}, 'intro.ownwords'));
    var nodes = [P('h1', {}, role + '.title'), P('p', {}, 'intro.lead'), info, P('h2', {}, 'intro.infoTitle'), P('p', {}, 'intro.info'), P('p', {}, 'intro.delete'), P('p', {}, 'intro.ai')];
    if (/signin=retry/.test(location.search)) nodes.push(el('p', { class: 'err' }, 'The sign-in did not finish. Please try again. If you opened this page inside Instagram or another app, open it in Chrome or Safari.'));
    if (!signed || EDIT) nodes.push(el('p', {}, el(EDIT ? 'span' : 'a', { class: 'btn', href: EDIT ? null : '/apply/login?role=' + role + '&to=' + role }, T('intro.signin'))), P('p', { class: 'help' }, 'intro.signinWhy'));
    if (signed) {
      ok = el('input', { type: 'checkbox' });
      var b = B({ type: 'button', class: 'btn', onclick: function () {
        err.textContent = ''; b.disabled = true;
        call('POST', 'start', { role: role, consent: ok.checked }).then(function (a) { app = a; build(); draw(); toTop(); }, function (e) { b.disabled = false; err.textContent = e.message; });
      } }, 'intro.start');
      nodes.push(el('label', { class: 'tick' }, ok, T('intro.agree')), err, el('p', {}, b), EDIT ? null : who());
    }
    show.apply(null, nodes);
  }
  // The whole form on one page, for the directors to read and edit
  function everything(s) {
    S = s; form = s.form; W = form.text; dirty = false;
    app = { ref: '', details: {}, answers: {}, typing: {}, situations: {}, files: [], questions: s.topics.map(function (t, i) { return { id: 't' + i, topic: t, text: '' }; }).concat({ id: 'sk', topic: 'sketch', text: '(The sketch question from the question bank appears here.)' }) };
    build();
    var all = el('div'), screen = function (name, draw) { draw(); var x = el('section', { class: 'mte-screen' }, el('p', { class: 'mte-name' }, name)); x.append.apply(x, [].slice.call(root.childNodes)); all.append(x); };
    screen('Start page', intro);
    var qs = steps.filter(function (x) { return x.q; });
    steps.forEach(function (fn, i) {
      if (fn.q && fn !== qs[0]) return;
      screen(fn.q ? 'Questions. These come from the question bank, where you change them. The topic names and the help below can be changed here.' : i === steps.length - 1 ? 'Last step' : 'Step ' + (i + 1), function () {
        show.apply(null, (fn.q ? qs.map(function (x) { return x()[0]; }).concat(fn().slice(2)) : fn()).concat([el('div', { class: 'go' }, B({ class: 'btn alt' }, 'btn.back'), B({ class: 'btn' }, i === steps.length - 1 ? 'finish.submit' : 'btn.next'))]));
      });
    });
    screen('Shown only when the answers look AI-written', function () { alertAbout([]); });
    screen('After submitting', done);
    screen('Signing in again later: received', function () { standing('received'); });
    screen('Signing in again: you pressed "Shortlisted"', function () { standing('shortlist'); });
    screen('Signing in again: you pressed "Not taken forward"', function () { standing('decline'); });
    show(all);
    [].forEach.call(root.querySelectorAll('input,textarea'), function (i) { i.disabled = true; });
    document.dispatchEvent(new Event('mte-ready'));
  }
  if (EDIT) fetch('/edit/api/form?role=' + role, { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(everything);
  else call('GET', 'state?role=' + role).then(function (s) {
    S = s; form = s.form; W = form.text; app = s.app;
    if (!s.user || !app) return intro();
    if (app.status !== 'draft') return standing(app.told || 'received');
    build();
    try { step = Math.min(steps.length - 1, Number(sessionStorage.getItem('ap-step-' + app.ref)) || 0); } catch (e) {}
    draw();
  }).catch(function (e) { show(el('p', { class: 'err' }, e.message), el('button', { type: 'button', class: 'btn', onclick: function () { location.reload(); } }, 'Try again')); });
})();
