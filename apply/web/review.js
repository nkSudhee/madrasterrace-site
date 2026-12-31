// Directors: list of applications, one application, and the question bank
(function () {
  var root = document.getElementById('review'), L, filter = 'all', sort = 'best', qfilter = 'draft', qrole = 'internship';
  root.className = 'rv';
  function el(tag, attrs) {
    var e = document.createElement(tag), kids = [].slice.call(arguments, 2);
    for (var k in attrs || {}) { var v = attrs[k]; if (v == null || v === false) continue; if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v); else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected') e[k] = v; else e.setAttribute(k, v); }
    kids.flat().forEach(function (c) { if (c != null && c !== false) e.append(c); });
    return e;
  }
  function call(method, url, body) {
    return fetch('/apply/api/review/' + url, { method: method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (r.status === 401) location.href = '/apply/login?to=review'; if (!r.ok) throw new Error(j.error || 'Something went wrong. Please try again.'); return j; });
    });
  }
  function fail(e) { alert(e.message); }
  function show() { root.textContent = ''; [].slice.call(arguments).flat().forEach(function (n) { if (n) root.append(n); }); window.scrollTo(0, 0); }
  function btn(t, fn, alt, dis) { return el('button', { type: 'button', class: 'btn' + (alt ? ' alt' : ''), onclick: fn, disabled: dis }, t); }
  function date(s) { return s ? new Date(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : ''; }
  var BAND = { low: 'AI: Low', medium: 'AI: Medium', high: 'AI: High', unclear: "AI: Can't tell" }, DEC = { shortlist: 'Shortlisted', hold: 'On hold', decline: 'Declined' };
  var USE = { none: 'No', language: 'Only for grammar or translation', more: 'Yes, for more than grammar or translation' };
  function roleName(r) { return L.roles[r].title.replace('Application for ', ''); }
  function bar(on) {
    return el('div', { class: 'bar' }, el('button', { type: 'button', class: 'tab' + (on === 'list' ? ' on' : ''), onclick: list }, 'Applications'), el('button', { type: 'button', class: 'tab' + (on === 'q' ? ' on' : ''), onclick: bank }, 'Question bank'), el('span', { class: 'grow' }),
      el('span', { class: 'dim' }, L.user), el('a', { class: 'link', href: '/apply/login?to=review' }, 'Switch account'));
  }
  function pick(opts, value, fn, label) { return el('select', { 'aria-label': label, onchange: function (e) { fn(e.target.value); } }, opts.map(function (o) { return el('option', { value: o[0], selected: o[0] === value }, o[1]); })); }

  function list() { return call('GET', 'list').then(function (d) { L = d; drawList(); }).catch(function (e) { show(el('p', {}, e.message)); }); }
  function drawList() {
    var roles = Object.keys(L.roles), rows = L.list.filter(function (a) { return filter === 'all' || a.role === filter; }), sent = rows.filter(function (a) { return a.status === 'submitted'; }), drafts = rows.length - sent.length;
    if (sort === 'new') sent.sort(function (a, b) { return b.at < a.at ? -1 : 1; });
    if (sort === 'start') sent.sort(function (a, b) { return (a.start || '9') < (b.start || '9') ? -1 : 1; });
    if (sort === 'days') sent.sort(function (a, b) { return (Number(b.days) || 0) - (Number(a.days) || 0); });
    var closed = roles.filter(function (r) { return L.open.indexOf(r) < 0; });
    show(bar('list'), el('h1', {}, L.env === 'staging' ? 'Applications (staging, for testing)' : 'Applications'),
      closed.length ? el('p', { class: 'note' }, 'Not open yet: ' + closed.map(roleName).join(', ') + '. Each needs at least one approved question in every topic. Until then that page shows the Google Form.') : null,
      !L.ai ? el('p', { class: 'note' }, 'Suggested scores and the AI estimate are not set up yet. Applications still arrive and are listed newest first.') : null,
      el('div', { class: 'bar' }, pick([['all', 'All roles']].concat(roles.map(function (r) { return [r, roleName(r)]; })), filter, function (v) { filter = v; drawList(); }, 'Role'),
        pick([['best', 'Best answered first'], ['new', 'Newest first'], ['start', 'Earliest start date'], ['days', 'Longest duration']], sort, function (v) { sort = v; drawList(); }, 'Order')),
      sent.length ? el('div', {}, sent.map(function (a) {
        return el('button', { type: 'button', class: 'row', onclick: function () { one(a.id); } }, el('span', { class: 'num' }, a.percent == null ? '–' : String(a.percent)),
          el('span', {}, el('b', {}, a.name), el('br'), el('small', {}, [roleName(a.role), a.college, a.days && a.days + ' working days', a.start && 'from ' + date(a.start), 'applied ' + date(a.at)].filter(Boolean).join(' · '))),
          el('span', { class: 'tags' }, a.decision && el('span', { class: 'tag2' + (a.decision === 'shortlist' ? ' yes' : '') }, DEC[a.decision]), a.waiting && el('span', { class: 'tag2' }, 'Portfolio to come by email'), el('span', { class: 'tag2 ' + (a.band || '') }, a.band ? BAND[a.band] : 'Not scored yet')));
      })) : el('p', {}, 'No applications yet.'),
      el('p', { class: 'dim' }, 'The number is the suggested score out of 100. The AI estimate does not change the order.' + (drafts ? ' ' + drafts + ' more started but not submitted.' : '')));
  }
  function dots(n) { return el('span', { class: 'dots', role: 'img', 'aria-label': n + ' out of 4' }, '●'.repeat(n) + '○'.repeat(4 - n)); }

  function one(id) { call('GET', 'one/' + id).then(function (a) { drawOne(a); }).catch(fail); }
  function drawOne(a) {
    var R = a.review, S = R ? R.scores : [], has = function (k) { return a.files.some(function (f) { return f.kind === k; }); }, f = function (k) { return '/apply/api/review/file/' + a.id + '/' + k; };
    function decide(d) { call('POST', 'decision/' + a.id, { decision: a.decision === d ? null : d }).then(function () { one(a.id); }).catch(fail); }
    var safeLink = /^https?:\/\//i.test(a.portfolio_link || '');
    show(el('button', { type: 'button', class: 'link', onclick: list }, '← All applications'), el('h1', {}, a.details.name || a.email),
      el('p', { class: 'dim' }, roleName(a.role) + ' · ' + a.ref + ' · applied ' + date(a.submitted_at) + (a.decision ? ' · ' + DEC[a.decision] + ' by ' + a.decided_by : '')),
      el('div', { class: 'acts' }, ['shortlist', 'hold', 'decline'].map(function (d) { return btn({ shortlist: 'Shortlist', hold: 'Hold', decline: 'Decline' }[d] + (a.decision === d ? ' ✓' : ''), function () { decide(d); }, a.decision !== d); })),
      R && R.tried_to_influence ? el('p', { class: 'note' }, 'This candidate wrote something in the answers that tries to influence the scoring. Please read them yourself.') : null,
      el('div', { class: 'two' },
        el('div', {}, el('h2', {}, 'AI-writing estimate'), R ? [el('p', {}, el('span', { class: 'tag2 ' + R.ai.band, style: 'margin-left:0' }, BAND[R.ai.band].replace('AI: ', ''))), el('ul', {}, R.ai.clues.map(function (c) { return el('li', {}, c); }), R.similar.map(function (s) { return el('li', {}, 'Question ' + s.question + ' shares whole sentences with ' + s.ref + '.'); })),
          el('p', { class: 'dim' }, 'An estimate, not proof. Honest candidates do get flagged.')] : el('p', {}, 'Not scored yet.'),
          el('p', {}, 'They say they used AI: ' + (USE[a.ai_use] || 'not stated') + (a.ai_note ? ' (' + a.ai_note + ')' : '')),
          a.alerted_at ? el('p', {}, 'They were alerted once and ' + (JSON.stringify(a.first_answers) === JSON.stringify(a.answers) ? 'kept their answers.' : 'rewrote their answers. The first version is under each question.')) : null),
        el('div', {}, el('h2', {}, 'Ask on the call'), R ? el('ol', {}, R.call_questions.map(function (c) { return el('li', {}, c); })) : el('p', {}, 'Suggested questions appear once the application is scored.'))),
      el('h2', {}, 'Answers' + (R ? ', suggested score ' + R.percent + ' out of 100' : '')),
      a.questions.map(function (q, i) {
        var s = S.filter(function (x) { return x.question === i + 1; })[0], t = a.typing[q.id] || {}, first = a.first_answers && a.first_answers[q.id];
        return el('div', { class: 'qa' }, el('div', { class: 'head' }, el('strong', {}, (i + 1) + '. ' + q.text), s && dots(s.score)),
          q.topic === 'sketch' ? (has('sketch') ? el('a', { href: f('sketch'), target: '_blank', rel: 'noopener' }, el('img', { class: 'sk', src: f('sketch'), alt: 'Hand sketch by the candidate', loading: 'lazy' })) : el('p', {}, 'No sketch.')) : el('p', { class: 'ans' }, a.answers[q.id] || ''),
          s && el('p', { class: 'why' }, s.reason + (s.quote ? ' “' + s.quote + '”' : '')),
          q.topic !== 'sketch' && el('p', { class: 'dim' }, 'Open for ' + Math.max(1, Math.round((t.seconds || 0) / 60)) + ' min' + (t.pasted ? ', ' + t.pasted + ' characters pasted' : ', nothing pasted')),
          first && first !== a.answers[q.id] ? el('details', {}, el('summary', {}, 'First version, before the alert'), el('p', { class: 'ans' }, first)) : null);
      }),
      a.situationList.length ? [el('h2', {}, 'Site situations'), el('dl', {}, a.situationList.map(function (s, i) { return [el('dt', {}, s), el('dd', {}, a.situations[i] || '–')]; }).flat())] : null,
      el('h2', {}, 'Portfolio'), el('p', {}, has('portfolio') ? el('a', { href: f('portfolio'), target: '_blank', rel: 'noopener' }, 'Open the PDF') : null, has('portfolio') && a.portfolio_link ? ' · ' : null, a.portfolio_link ? (safeLink ? el('a', { href: a.portfolio_link, target: '_blank', rel: 'noopener noreferrer' }, a.portfolio_link) : a.portfolio_link) : null, !has('portfolio') && !a.portfolio_link ? (a.portfolio_by === 'email' ? (a.portfolio_received ? 'Received by email.' : 'To come by email. Look for ' + a.ref + ' in the subject.') : 'They do not have one.') : null),
      a.portfolio_by === 'email' ? el('p', {}, el('button', { type: 'button', class: 'link', onclick: function () { call('POST', 'portfolio/' + a.id, { received: !a.portfolio_received }).then(function () { one(a.id); }).catch(fail); } }, a.portfolio_received ? 'Mark as not received' : 'Mark as received')) : null,
      a.portfolio_note ? el('p', {}, el('strong', {}, 'What they would change now: '), a.portfolio_note) : null,
      el('h2', {}, 'Details'), el('dl', {}, [['Email (from Google)', a.email], ['Google account name', a.google_name]].concat(a.fields.map(function (x) { return [x[1], a.details[x[0]]]; })).map(function (x) { return [el('dt', {}, x[0]), el('dd', {}, x[1] || '–')]; }).flat()),
      el('div', { class: 'acts', style: 'margin-top:40px' }, L.ai ? btn(R ? 'Score again' : 'Score now', function (e) { e.target.disabled = true; e.target.textContent = 'Scoring…'; call('POST', 'score/' + a.id, {}).catch(fail).then(function () { one(a.id); }); }, true) : null,
        btn('Delete application', function () { if (confirm('Delete this application and its files for good? This cannot be undone.')) call('DELETE', 'one/' + a.id).then(list).catch(fail); }, true)));
  }

  // ------------------------------------------------ question bank
  function bank() { call('GET', 'questions').then(function (d) { drawBank(d.questions); }).catch(fail); }
  function topicFor(q, r) { return (q.roleTopics || {})[r] || q.topic; }
  function editor(q, done) {
    var roles = Object.keys(L.roles), t = el('textarea', { value: q.text || '', 'aria-label': 'Question' }), g = el('textarea', { value: q.guide || '', 'aria-label': 'Scoring guide' }),
      topic = pick(Object.keys(L.topics).map(function (k) { return [k, L.topics[k]]; }), q.topic || L.roles[qrole].topics[0], ask, 'Topic'), where = {}, more = el('div'), boxes = roles.map(function (r) { return el('input', { type: 'checkbox', value: r, onchange: ask, checked: (q.roles || [qrole]).indexOf(r) >= 0 }); });
    // A ticked role without this topic: ask which of its own topics the question belongs under
    function ask(v) {
      if (v === 'everyone') boxes.forEach(function (b) { b.checked = true; });
      more.textContent = '';
      boxes.forEach(function (b) {
        var r = b.value, T = L.roles[r].topics;
        if (!b.checked || topic.value === 'sketch' || topic.value === 'everyone' || T.indexOf(topic.value) >= 0) return;
        if (!where[r]) where[r] = (q.roleTopics || {})[r] || '';
        more.append(el('p', {}, roleName(r) + ' has no "' + L.topics[topic.value] + '" topic. Where does this question belong for ' + roleName(r) + '?'),
          el('p', {}, pick([['', 'Choose a topic']].concat(T.map(function (t) { return [t, L.topics[t]]; })), where[r], function (v) { where[r] = v; }, 'Topic for ' + roleName(r))));
      });
    }
    ask();
    return el('div', { class: 'qa' }, el('p', { class: 'dim' }, 'Question. To give each candidate a different size, write the choices like this: {{8|9|10}} ft.'), t, el('p', { class: 'dim' }, 'Scoring guide: what makes an answer strong, average or weak. Candidates never see it.'), g, el('p', {}, topic),
      el('p', { class: 'checks' }, boxes.map(function (b, i) { return el('label', {}, b, roleName(roles[i])); })), more,
      el('div', { class: 'acts' }, btn('Save', function () { call(q.id ? 'PUT' : 'POST', 'questions' + (q.id ? '/' + q.id : ''), { text: t.value, guide: g.value, topic: topic.value, roleTopics: where, roles: boxes.filter(function (b) { return b.checked; }).map(function (b) { return b.value; }) }).then(bank).catch(fail); }), btn('Cancel', done, true)));
  }
  function drawBank(all) {
    var topics = L.roles[qrole].topics.concat('everyone', 'sketch'), rows = all.filter(function (q) { return q.status === qfilter && q.roles.indexOf(qrole) >= 0; }), add = el('div');
    function set(q, s) { return function () { call('POST', 'questions/' + q.id + '/status', { status: s }).then(function (r) { L.open = r.open; bank(); }).catch(fail); }; }
    var file = el('input', { type: 'file', accept: '.json,application/json', hidden: '', onchange: function () {
      if (file.files[0]) file.files[0].text().then(function (t) { return call('POST', 'questions', { questions: JSON.parse(t) }); }).then(function (r) { alert(r.added + ' questions added as drafts' + (r.skipped ? ', ' + r.skipped + ' were already there' : '') + '.'); qfilter = 'draft'; bank(); }).catch(function (e) { fail(e instanceof SyntaxError ? new Error('That is not a question file.') : e); });
    } });
    var n = function (t) { return all.filter(function (q) { return q.status === 'approved' && topicFor(q, qrole) === t && q.roles.indexOf(qrole) >= 0; }).length; };
    show(bar('q'), el('h1', {}, 'Question bank'), el('p', {}, 'Each candidate gets one approved question from each topic, and every approved question under "Ask every candidate". Nothing reaches a candidate until you approve it.'),
      el('div', { class: 'bar' }, pick(Object.keys(L.roles).map(function (r) { return [r, roleName(r)]; }), qrole, function (v) { qrole = v; bank(); }, 'Role'), pick([['draft', 'Waiting for approval'], ['approved', 'Approved'], ['retired', 'Retired']], qfilter, function (v) { qfilter = v; drawBank(all); }, 'Status'),
        el('button', { type: 'button', class: 'link', onclick: function () { add.textContent = ''; add.append(editor({}, function () { add.textContent = ''; })); } }, 'Add a question'), el('button', { type: 'button', class: 'link', onclick: function () { file.click(); } }, 'Import a file'), file),
      el('p', { class: 'dim' }, 'Approved for ' + roleName(qrole) + ': ' + topics.map(function (t) { return L.topics[t] + ' ' + n(t); }).join(', ') + '.'), add,
      rows.length ? null : el('p', {}, 'Nothing here.'),
      topics.map(function (t) {
        var mine = rows.filter(function (q) { return topicFor(q, qrole) === t; }); if (!mine.length) return null;
        return el('section', {}, el('h2', {}, L.topics[t]), mine.map(function (q) {
          var box = el('div', { class: 'qa' });
          function view() {
            box.textContent = '';
            box.append(el('strong', {}, q.text), el('p', { class: 'ans dim' }, q.guide || 'No scoring guide yet.'), el('p', { class: 'dim' }, q.roles.map(roleName).join(', ') + (q.uses ? ' · asked ' + q.uses + ' times' : '')),
              el('div', { class: 'acts' }, q.status !== 'approved' ? btn('Approve', set(q, 'approved')) : btn('Retire', set(q, 'retired'), true), btn('Edit', function () { box.textContent = ''; box.append(editor(q, view)); }, true), q.status === 'draft' ? btn('Reject', set(q, 'retired'), true) : null));
          }
          view(); return box;
        }));
      }));
  }
  list();
})();
