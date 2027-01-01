// "Call me to discuss" on the page for customers (/your-project): a visitor leaves a name, a phone number and, if they like, a note. No sign-in.
// The request is kept in the database first and then announced in the office's Google Chat, so nothing is lost if Chat is
// down. The directors see all requests at /call/requests and mark them as called.
// It uses the database, the sign-in and the Google Chat webhook of the application form (apply/).
// The privacy page (build.py) says what is kept here and for how long: change both together.
const fs = require('fs');
const path = require('path');
const express = require('express');
const chat = require('../apply/chat');
const { esc } = require('../edit/html');

const SCHEMA = `
CREATE SCHEMA IF NOT EXISTS enquiries;
CREATE TABLE IF NOT EXISTS enquiries.calls (
  id serial PRIMARY KEY, env text NOT NULL, name text NOT NULL, phone text NOT NULL, note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), announced_at timestamptz, called_by text, called_at timestamptz);
`;
const HOUR = 3600000, OFFICE = '+91-72000-90909';
// At most this many: from one connection an hour, for one number a day, messages in Chat an hour, and on the whole site a day
const MAX = { visitor: 5, number: 3, messages: 15, site: 200 };
const bad = (msg, code = 400) => Object.assign(new Error(msg), { code, expose: true });
const line = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

// +919876543210 however it was typed, or null when it cannot be a phone number
function phone(v) {
  const s = String(v == null ? '' : v).trim();
  if (s.length > 30 || !/^[+(]?[\d\s().-]+$/.test(s)) return null;
  let d = s.replace(/\D/g, '');
  const abroad = s.startsWith('+') || d.startsWith('00');
  d = d.replace(/^0+/, '');
  if (!abroad) return /^[1-9]\d{9}$/.test(d) ? '+91' + d : /^91[1-9]\d{9}$/.test(d) ? '+' + d : null;
  if (d.startsWith('91')) { d = '91' + d.slice(2).replace(/^0/, ''); return /^91[1-9]\d{9}$/.test(d) ? '+' + d : null; }
  return /^[1-9]\d{7,14}$/.test(d) ? '+' + d : null;
}
const nice = p => p.replace(/^\+91(\d{5})(\d{5})$/, '+91 $1 $2');

module.exports = function call({ live, stage, apply }) {
  const { userOf, isDirector, origin, envOf, ready } = apply.auth, r = express.Router();
  const q = apply.bank.q;
  // The form is taken only where the built page for customers exists, so build.py alone decides when it goes live
  const has = root => { try { return fs.readFileSync(path.join(root, 'your-project', 'index.html'), 'utf8').includes('id="callme"'); } catch (e) { return false; } };
  const on = { live: has(live), staging: has(stage) };
  let made = null;
  const table = () => made || (made = q(SCHEMA).catch(e => { made = null; throw e; }));

  // ---------------------------------------------------------------- telling the office
  let busy = false, again = false;
  async function announce() {
    if (busy) { again = true; return; }
    busy = true;
    try {
      do {
        again = false;
        for (const env of ['live', 'staging']) {
          const rows = (await q('SELECT id, name, phone, note FROM enquiries.calls WHERE env=$1 AND announced_at IS NULL AND called_at IS NULL ORDER BY id', [env])).rows;
          if (!rows.length) continue;
          const sent = (await q("SELECT count(*)::int AS n FROM enquiries.calls WHERE env=$1 AND announced_at > now() - interval '1 hour'", [env])).rows[0].n;
          const list = `<${SITES[env]}/call/requests|All call requests>`, test = env === 'live' ? '' : 'TEST (staging): ';
          const mark = ids => q('UPDATE enquiries.calls SET announced_at=now() WHERE id=ANY($1)', [ids]);
          // A flood of them: one message, and only from the 10-minute round
          if (rows.length + sent > MAX.messages) {
            if (Date.now() - flood[env] > HOUR && await chat.send(`${test}${rows.length} more customers asked for a call. Please look at the list.\n${list}`)) { flood[env] = Date.now(); await mark(rows.map(x => x.id)); }
            continue;
          }
          for (const x of rows) {
            if (!await chat.send(`${test}*Customer asks for a call:* ${chat.safe(x.name, 80)}\n${nice(x.phone)}${x.note ? '\n"' + chat.safe(x.note, 500) + '"' : ''}\n${list}`)) break;
            await mark([x.id]);
          }
        }
      } while (again);
    } finally { busy = false; }
  }
  const SITES = { live: 'https://www.madrasterrace.com', staging: 'https://new.madrasterrace.in' }, flood = { live: 0, staging: 0 };
  // Every 10 minutes: anything Chat did not take, and requests older than 12 months go
  async function round() {
    if (!ready()) return;
    try { await table(); await q("DELETE FROM enquiries.calls WHERE created_at < now() - interval '12 months'"); await announce(); } catch (e) { console.error('call:', e.message); }
  }
  setInterval(round, HOUR / 6).unref(); setTimeout(round, 30000).unref();

  // ---------------------------------------------------------------- the visitor's request
  const recent = new Map(); // connection -> times of its requests in the last hour. Only in memory, never stored
  setInterval(() => { for (const [k, v] of recent) if (v[v.length - 1] < Date.now() - HOUR) recent.delete(k); }, HOUR / 6).unref();
  const from = req => String(req.headers['x-real-ip'] || (req.headers['x-forwarded-for'] || '').split(',').pop() || req.socket.remoteAddress || '').trim().slice(0, 60);
  const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

  r.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' });
    if (req.path === '/status') return res.json({ button: on[envOf(req)], database: ready(), chat: chat.state() });
    if (!ready()) return next(bad(`We could not take your request just now. Please call us on ${OFFICE}.`, 503));
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers.origin !== origin(req)) return next(bad('Please reload the page and try again.', 403));
    table().then(() => next(), next);
  });

  r.post('/request', express.json({ limit: '10kb' }), wrap(async (req, res) => {
    const env = envOf(req), b = req.body || {};
    if (!on[env]) throw bad('Not found.', 404);
    const name = line(b.name, 80), tel = phone(b.phone), note = line(b.note, 500), sorry = `Please call us on ${OFFICE} instead.`;
    if (!/\p{L}/u.test(name)) throw bad('Please write your name.');
    if (!tel) throw bad('Please check the phone number. For a number outside India, start with + and the country code.');
    // Programs that fill in forms: they fill the hidden box, or send faster than anyone can type
    if (b.more || !(Number(b.took) >= 2000)) throw bad(`That did not go through. Please wait a moment and press the button again, or call us on ${OFFICE}.`);
    const who = from(req), times = (recent.get(who) || []).filter(t => t > Date.now() - HOUR);
    if (times.length >= MAX.visitor) throw bad('We already have a few requests from you. ' + sorry, 429);
    const n = (await q("SELECT count(*)::int AS site, count(*) FILTER (WHERE phone=$2)::int AS number, bool_or(phone=$2 AND note=$3 AND called_at IS NULL) AS same FROM enquiries.calls WHERE env=$1 AND created_at > now() - interval '1 day'", [env, tel, note])).rows[0];
    if (n.same) return res.json({ ok: true, phone: nice(tel) }); // pressed twice
    if (n.number >= MAX.number) throw bad('We already have your request. If it is urgent, please call us on ' + OFFICE + '.', 429);
    if (n.site >= MAX.site) throw bad('We could not take your request just now. ' + sorry, 429);
    await q('INSERT INTO enquiries.calls (env,name,phone,note) VALUES ($1,$2,$3,$4)', [env, name, tel, note]);
    recent.set(who, [...times, Date.now()]);
    announce().catch(e => console.error('call: announcing,', e.message)); // not waited for: the request is in
    res.json({ ok: true, phone: nice(tel) });
  }));

  // ---------------------------------------------------------------- the directors' list
  const page = (title, body) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${title} | Madras Terrace</title><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="${apply.css}"></head><body><main class="rv">${body}</main></body></html>`;
  const director = (req, res, next) => {
    req.user = userOf(req);
    if (!req.user) return res.redirect(303, '/apply/login?to=calls');
    if (isDirector(req.user)) return next();
    res.status(403).type('html').send(page('Call requests', '<h1>Call requests</h1><p>This page is only for the directors. You are signed in with a different account.</p><p><a class="btn" href="/apply/login?to=calls">Use another account</a></p>'));
  };
  const when = d => new Date(d).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
  r.get('/requests', director, wrap(async (req, res) => {
    const env = envOf(req), rows = (await q('SELECT * FROM enquiries.calls WHERE env=$1 ORDER BY id DESC LIMIT 500', [env])).rows, open = rows.filter(x => !x.called_at), done = rows.filter(x => x.called_at);
    const button = (x, what, text, cls, ask) => `<form method="post" action="/call/requests/${x.id}/${what}"${ask ? ` onsubmit="return confirm('${ask}')"` : ''}><button class="${cls}">${text}</button></form>`;
    const item = x => `<div class="qa"><div class="head"><b>${esc(x.name)}</b><span class="dim">${when(x.created_at)}</span></div><p class="ans"><a href="tel:${x.phone}">${nice(x.phone)}</a>${x.note ? '\n' + esc(x.note) : ''}</p>`
      + (x.called_at ? `<p class="dim">Called, marked ${when(x.called_at)} by ${esc(x.called_by)}</p>` : '')
      + `<div class="acts">${x.called_at ? button(x, 'open', 'Not called yet', 'btn alt') : button(x, 'called', 'Mark as called', 'btn')}${button(x, 'delete', 'Delete', 'btn alt', 'Delete this request for good?')}</div></div>`;
    res.type('html').send(page('Call requests', `<div class="bar"><a class="link" href="/apply/review">Applications</a><span class="grow"></span><span class="dim">${esc(req.user.email)}</span></div><h1>Call requests${env === 'live' ? '' : ' (staging, for testing)'}</h1>`
      + (open.length ? open.map(item).join('') : '<p>Nobody is waiting for a call.</p>') + (done.length ? `<details><summary>Called (${done.length})</summary>${done.map(item).join('')}</details>` : '')
      + `<p class="dim">Requests are deleted after 12 months. Google Chat messages: ${chat.state()}.</p>`));
  }));
  const ACTS = { called: 'UPDATE enquiries.calls SET called_at=now(), called_by=$3 WHERE id=$1 AND env=$2', open: 'UPDATE enquiries.calls SET called_at=NULL, called_by=NULL WHERE id=$1 AND env=$2', delete: 'DELETE FROM enquiries.calls WHERE id=$1 AND env=$2' };
  r.post('/requests/:id/:act', director, wrap(async (req, res) => {
    const { id, act } = req.params;
    if (!/^\d{1,9}$/.test(id) || !Object.hasOwn(ACTS, act)) throw bad('Not found.', 404);
    await q(ACTS[act], [Number(id), envOf(req), ...(act === 'called' ? [req.user.email] : [])]);
    res.redirect(303, '/call/requests');
  }));

  r.use((req, res, next) => next(bad('Not found.', 404)));
  r.use((e, req, res, next) => {
    if (res.headersSent) return next(e);
    if (!e.expose) console.error('call:', e.message);
    res.status(e.expose ? e.code || e.status || 400 : 500).json({ error: e.expose && e.code ? e.message : `Something went wrong. Please call us on ${OFFICE}.` });
  });
  return { router: r, phone };
};
