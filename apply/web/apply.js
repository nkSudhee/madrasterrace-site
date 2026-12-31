// The candidate's side of the application form
(function () {
  var root = document.getElementById('apply'), role = root.dataset.role, S, form, app, step = 0, timer = null, dirty = false, saving = null, steps = [], opened = 0;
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
  function field(f, value, set) {
    var id = 'f-' + f.key, area = f.type === 'area';
    var i = el(area ? 'textarea' : 'input', { id: id, name: f.key, type: area ? null : f.type, min: f.min, max: f.max, class: area ? 'sm' : null, autocomplete: f.autocomplete, 'aria-describedby': f.help ? id + '-h' : null, value: value || '',
      oninput: function () { set(i.value); touch(); } });
    return el('div', { class: 'f' }, el('label', { for: id }, f.label), f.help && el('p', { class: 'help', id: id + '-h' }, f.help), i);
  }
  function options(name, legend, list, value, set, help) {
    return el.apply(null, ['fieldset', { class: 'f' }, el('legend', {}, legend), help && el('p', { class: 'help' }, help)].concat(list.map(function (o) {
      return el('label', { class: 'opt' }, el('input', { type: 'radio', name: name, checked: value === o[0], onchange: function () { set(o[0]); touch(); } }), el('span', {}, o[1]));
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
    return el('div', { class: 'f' }, el('label', { for: id }, label), el('div', { class: 'file' }, input, msg));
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
    return [el('h2', {}, 'About you')].concat(form.fields.map(function (f) { return field(f, app.details[f.key], function (v) { app.details[f.key] = v; }); }));
  }
  function portfolio() {
    var how = el('div');
    function draw2() {
      how.textContent = '';
      if (app.portfolioBy === 'form') how.append(upload('portfolio', 'PDF, up to 15 MB', 'application/pdf,.pdf'),
        field({ key: 'plink', label: 'Or a link', type: 'url', help: 'Start it with https:// and check that anyone with the link can open it.' }, app.portfolioLink, function (v) { app.portfolioLink = v; }));
      if (app.portfolioBy === 'email') how.append(el('p', { class: 'note' }, 'Email it to ', mail(), ' and write your reference number, ', el('strong', {}, app.ref), ', in the subject. We will remind you after you submit.'));
    }
    draw2();
    return [el('h2', {}, 'Your portfolio'),
      el('p', {}, 'Include hand drawings and photos of your own work if you have them.'),
      options('by', 'How would you like to send it?', [['form', 'Upload it here, or give a link'], ['email', 'Email it to you']].concat(form.portfolio === 'optional' ? [['none', 'I do not have one']] : []), app.portfolioBy, function (v) { app.portfolioBy = v; draw2(); }),
      how,
      field({ key: 'pnote', label: 'Pick one drawing or project in it. What would you change now?', type: 'area' }, app.portfolioNote, function (v) { app.portfolioNote = v; })];
  }
  function question(q, n, total) {
    return function () {
      var t = app.typing[q.id] = app.typing[q.id] || { pasted: 0, seconds: 0 }, box, c = el('p', { class: 'count' });
      function tell() { c.textContent = count(box.value) + ' words'; }
      box = el('textarea', { id: 'answer', 'aria-label': 'Your answer', value: app.answers[q.id] || '',
        oninput: function () { app.answers[q.id] = box.value; tell(); touch(); },
        onpaste: function (e) { t.pasted += ((e.clipboardData || window.clipboardData).getData('text') || '').length; } });
      tell();
      return [el('p', { class: 'dim help' }, 'Question ' + n + ' of ' + total + (q.topic === 'everyone' ? '' : ': ' + form.topics[q.topic])), el('p', { class: 'prompt' }, q.text),
        el('p', { class: 'help' }, 'About 80 to 150 words, in your own words. Simple English is fine.'), box, c];
    };
  }
  function situations() {
    return [el('h2', {}, 'What would you do at site?'), el('p', {}, 'Choose one for each, or write your own answer.')].concat(form.situations.map(function (s, i) {
      var v = app.situations[i] || '', known = s[1].indexOf(v) >= 0, other = el('input', { type: 'text', 'aria-label': 'Your own answer', value: known ? '' : v, oninput: function () { app.situations[i] = other.value; own.checked = true; touch(); } });
      var set = options('s' + i, (i + 1) + '. ' + s[0], s[1].map(function (o) { return [o, o]; }), v, function (x) { app.situations[i] = x; });
      var own = el('input', { type: 'radio', name: 's' + i, checked: !!v && !known, onchange: function () { app.situations[i] = other.value; other.focus(); touch(); } });
      set.append(el('label', { class: 'opt' }, own, el('span', {}, 'Something else:')), other);
      return set;
    }));
  }
  function sketch(q) {
    return function () {
      return [el('h2', {}, 'Hand sketch'), el('p', { class: 'prompt' }, q.text),
        el('p', {}, 'Draw it by hand on paper. Write your reference number, ', el('strong', {}, app.ref), ', on the sheet, then take a clear photo. It need not be neat. We want to see how you think.'),
        upload('sketch', 'Photo of your sketch', 'image/*', shrink)];
    };
  }
  function finish() {
    return [el('h2', {}, 'Before you submit'),
      options('ai', 'Did you use AI, such as ChatGPT, for your answers?', [['none', 'No'], ['language', 'Yes, only for grammar or translation'], ['more', 'Yes, for more than that']], app.aiUse, function (v) { app.aiUse = v; }, 'Using it for grammar or translation is fine. Please be honest: it will not go against you.'),
      field({ key: 'ainote', label: 'If yes, what did you use it for?', type: 'text' }, app.aiNote, function (v) { app.aiNote = v; }),
      el('p', {}, 'You cannot change your answers after submitting.'), el('div', { id: 'gaps', role: 'alert' })];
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
        step > 0 ? el('button', { type: 'button', class: 'btn alt', onclick: function () { go(step - 1); } }, 'Back') : el('span'),
        last ? el('button', { type: 'button', class: 'btn', id: 'send', onclick: submit }, 'Submit application') : el('button', { type: 'button', class: 'btn', onclick: function () { go(step + 1); } }, 'Next'))]));
    if (steps[step].q) opened = Date.now();
  }
  function submit() {
    var b = document.getElementById('send'), g = document.getElementById('gaps');
    b.disabled = true; b.textContent = 'Checking…'; g.textContent = '';
    g.append(el('p', {}, 'Checking your application. This can take a minute, so please keep this page open.'));
    dirty = true;
    save().then(function () { return call('POST', 'submit', { role: role }); }).then(function (r) {
      if (r.done) { app.status = 'submitted'; dirty = false; done(); } else { app.alerted = true; alertAbout(r.alert); }
      toTop();
    }).catch(function (e) {
      b.disabled = false; b.textContent = 'Submit application'; g.textContent = '';
      g.append(el('p', { class: 'err' }, e.message));
      if (e.missing) g.append(el.apply(null, ['ul', {}].concat(e.missing.map(function (m) { return el('li', {}, m); }))));
    });
  }
  function alertAbout(list) {
    var names = list.map(function (n) { return 'Question ' + n; }).join(', ');
    show(el('h1', {}, 'One thing before you submit'),
      el('p', {}, 'Some of your answers read as if they were written with AI: ', el('strong', {}, names), '. We may be wrong.'),
      el('p', {}, 'We would much rather hear your own thoughts, even in simple English or with mistakes. Would you like to rewrite them, or submit as they are?'),
      el('div', { class: 'go' },
        el('button', { type: 'button', class: 'btn alt', onclick: function () { step = steps.length - 1; draw(); submit(); } }, 'Submit as they are'),
        el('button', { type: 'button', class: 'btn', onclick: function () { var i = steps.findIndex(function (s) { return s.n === list[0]; }); step = steps.length - 1; go(i < 0 ? 0 : i); } }, 'Rewrite my answers')));
  }
  function done() {
    show(el('h1', {}, 'Thank you for applying'),
      el('p', {}, 'We have received your application. Your reference number is ', el('strong', {}, app.ref), '.'),
      app.portfolioBy === 'email' ? el('p', { class: 'note' }, el('strong', {}, 'Please email your portfolio now'), ' to ', mail(), ', with ' + app.ref + ' in the subject.') : null,
      el('p', {}, 'We will get back to you within 1 week if you are selected for the next round.'), who());
  }
  function who() {
    return el('p', { class: 'help' }, 'Signed in as ' + S.user.email + '. ', el('button', { type: 'button', class: 'link', onclick: function () { call('POST', 'logout', {}).then(function () { location.reload(); }); } }, 'Sign out'));
  }
  function intro() {
    var ok, err = el('p', { class: 'err', role: 'alert' }), signed = !!S.user;
    var info = el('ul', {},
      el('li', {}, 'It takes about 30 to 45 minutes. Your answers save as you type, so you can stop and come back.'),
      el('li', {}, 'You get five questions chosen for you, ' + (form.everyone ? (form.everyone === 1 ? 'one question' : form.everyone + ' questions') + ' that we ask everyone, ' : '') + 'and one hand sketch to draw on paper.'),
      el('li', {}, 'Keep your portfolio ready. You can upload it with the form or email it to us.'),
      el('li', {}, 'Answer in your own words. You may use AI only to correct grammar or to translate, and we ask you to tell us if you did.'));
    var nodes = [el('h1', {}, form.title), el('p', {}, 'We read every application. This is your chance to show us how you think.'), info,
      el('h2', {}, 'Your information'),
      el('p', {}, 'We collect what you enter here, your Google name and email address, and how each answer was entered (time taken and pasted text). Only the directors of Madras Terrace can see it. Claude, an AI service from Anthropic, helps us review the answers and the sketch; we do not send it your contact details or portfolio. A person makes every decision.'),
      el('p', {}, 'If you are not selected, we delete your application after 12 months. To have it deleted earlier, write to ', el('a', { href: 'mailto:info@madrasterrace.com' }, 'info@madrasterrace.com'), '.')];
    if (/signin=retry/.test(location.search)) nodes.push(el('p', { class: 'err' }, 'The sign-in did not finish. Please try again. If you opened this page inside Instagram or another app, open it in Chrome or Safari.'));
    if (!signed) nodes.push(el('p', {}, el('a', { class: 'btn', href: '/apply/login?role=' + role + '&to=' + role }, 'Sign in with Google to apply')), el('p', { class: 'help' }, 'We ask you to sign in so that we know who is applying. We do not get access to your Google account.'));
    else {
      ok = el('input', { type: 'checkbox' });
      var b = el('button', { type: 'button', class: 'btn', onclick: function () {
        err.textContent = ''; b.disabled = true;
        call('POST', 'start', { role: role, consent: ok.checked }).then(function (a) { app = a; build(); draw(); toTop(); }, function (e) { b.disabled = false; err.textContent = e.message; });
      } }, 'Start');
      nodes.push(el('label', { class: 'tick' }, ok, el('span', {}, 'I agree to Madras Terrace using this information to consider my application.')), err, el('p', {}, b), who());
    }
    show.apply(null, nodes);
  }
  call('GET', 'state?role=' + role).then(function (s) {
    S = s; form = s.form; app = s.app;
    if (!s.user || !app) return intro();
    if (app.status !== 'draft') return done();
    build();
    try { step = Math.min(steps.length - 1, Number(sessionStorage.getItem('ap-step-' + app.ref)) || 0); } catch (e) {}
    draw();
  }).catch(function (e) { show(el('p', { class: 'err' }, e.message), el('button', { type: 'button', class: 'btn', onclick: function () { location.reload(); } }, 'Try again')); });
})();
