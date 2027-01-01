// The directors' edit page, /edit on staging: change the wording of a page or of the application forms by tapping it.
// Saving shows the change on staging. /edit on the live site copies the wording and the question bank from staging (copy.js).
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const texts = require('./texts');
const wording = require('../apply/wording');
const { ROLES } = require('../apply/roles');
const { clean, textOf, attr } = require('./html');
const { site } = require('./pages');
const copier = require('./copy');

const NAMES = { '/': 'Home', '/our-story': 'Our Story', '/philosophy': 'Philosophy', '/explore': 'Explore', '/offerings': 'Offerings', '/renovation': 'Renovation', '/contact-us': 'Contact Us', '/your-project': 'For customers', '/privacy': 'Privacy' };
const bad = (msg, code = 400) => Object.assign(new Error(msg), { code, expose: true });
const ASSETS = Object.fromEntries(['edit.css', 'edit.js'].map(f => { const b = fs.readFileSync(path.join(__dirname, 'web', f)); return [f, { b, v: crypto.createHash('sha1').update(b).digest('hex').slice(0, 8) }]; }));
const link = f => `/edit/web/${f}?v=${ASSETS[f].v}`;
const HEAD = `<link rel="stylesheet" href="${link('edit.css')}">\n<script src="${link('edit.js')}" defer></script>\n`;

module.exports = function edit({ live, stage, apply }) {
  const { userOf, isDirector, origin, envOf } = apply.auth, r = express.Router();
  const pages = { live: site(live), staging: site(stage) }, P = pages.staging;
  const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const lists = () => ({ pages: Object.keys(NAMES).filter(P.exists), posts: P.slugs().map(s => '/post/' + s) });
  const known = p => { const l = lists(); if (![...l.pages, ...l.posts].includes(p)) throw bad('That page cannot be edited here.', 404); return p; };
  // One text: a paragraph of a page, or a sentence of the forms (page 'form')
  const all = page => page === 'form' ? wording.list() : P.blocks(known(page));
  const lost = x => { try { return !all(x.page).some(b => b.key === x.key); } catch (e) { return true; } };
  const waiting = () => texts.rows().filter(x => x.draft !== x.live && !lost(x));
  const nameOf = p => p === 'form' ? 'Application forms' : NAMES[p] || (P.exists(p) ? 'Article: ' + P.name(p) : p);
  const allPages = () => { const l = lists(); return [...l.pages, ...l.posts]; };
  const copy = copier({ bank: apply.bank, nameOf, pages: { live: pages.live, staging: { blocks: P.blocks, all: allPages } } });
  const base = b => b.plain ? clean(b.orig, { plain: true }) : b.orig;

  r.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' });
    // Live has only the page that copies from staging. Editing itself happens on staging.
    if (envOf(req) === 'live' && !/^\/($|web\/|copy\/|api\/copy$)/.test(req.path)) return res.redirect(302, copy.STAGING_URL + '/edit');
    if (!apply.auth.ready() || !texts.ready()) return res.status(503).type('text').send('The edit page is not ready yet. Please try again in a minute.');
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers.origin !== origin(req)) return res.status(403).json({ error: 'Please reload the page and try again.' });
    next();
  });
  // One site asking the other, signed. Staging gives its questions and wording, live only the wording it shows.
  r.get('/copy/:side', wrap(async (req, res) => {
    if (req.params.side !== envOf(req) || !copy.signed(req.params.side, req.headers.authorization)) return res.status(404).json({ error: 'Not found.' });
    res.json(await copy.give(req.params.side));
  }));
  r.get('/web/:f', (req, res) => {
    if (!Object.hasOwn(ASSETS, req.params.f)) return res.status(404).end();
    res.set('Cache-Control', 'public, max-age=31536000, immutable').type(path.extname(req.params.f)).send(ASSETS[req.params.f].b);
  });
  // The wording staging shows now, beside the wording in the code. Used to copy settled edits back into the code.
  // Anyone can open this, so messages meant for only some candidates are named without their text. Never copy those into
  // the code either: the repository is public.
  r.get('/changes.json', (req, res) => res.json(texts.rows().filter(x => x.draft != null).map(x => x.page === 'form' && wording.secret(x.key) ? { page: x.page, key: x.key, private: true } : ({ page: x.page, key: x.key, original: x.orig, edited: x.draft, published: x.draft === x.live, lost: lost(x) }))));

  const shell = (title, body) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${title} | Madras Terrace</title><link rel="stylesheet" href="/style.css">${HEAD}</head><body class="mte-home">${body}</body></html>`;
  r.use((req, res, next) => {
    req.user = userOf(req);
    if (isDirector(req.user)) return next();
    if (req.path.startsWith('/api/')) return res.status(req.user ? 403 : 401).json({ error: req.user ? 'Only the directors can edit.' : 'You are signed out. Please open the edit page in another tab, sign in, and save again.' });
    if (!req.user) return res.redirect('/apply/login?to=edit');
    res.status(403).type('html').send(shell('Edit the website', '<main class="wrap"><h1>Edit the website</h1><p>This page is only for the directors. You are signed in with a different account.</p><p><a href="/apply/login?to=edit">Use another account</a></p></main>'));
  });
  r.get('/', (req, res) => res.type('html').send(shell(envOf(req) === 'live' ? 'Copy from staging' : 'Edit the website', `<main class="wrap" id="mte-home" data-site="${envOf(req)}"><p>Loading…</p></main>`)));
  r.get('/page', wrap(async (req, res) => {
    const p = known(String(req.query.p || '/'));
    res.type('html').send(P.render('staging', p, true).replace('</head>', () => HEAD + '</head>').replace('<html lang="en">', () => `<html lang="en" data-edit="${p}" data-name="${attr(NAMES[p] || P.name(p))}">`));
  }));
  r.get('/form/:role', wrap(async (req, res) => {
    const role = req.params.role; if (!Object.hasOwn(ROLES, role)) throw bad('Not found.', 404);
    res.type('html').send(apply.formPage(path.join(stage, role, 'index.html'), role, true).replace('</head>', () => HEAD + '</head>').replace('<html lang="en">', () => `<html lang="en" data-edit="form" data-view="/${role}" data-name="${ROLES[role].title}">`));
  }));

  const api = express.Router(); r.use('/api', express.json({ limit: '100kb' }), api);
  const state = b => ({ plain: !!b.plain, keep: !!b.keep, warn: b.warn });
  api.get('/blocks', wrap(async (req, res) => {
    const page = String(req.query.page), now = texts.get('staging', page), rows = texts.rows().filter(x => x.page === page);
    res.json({ count: waiting().length, blocks: Object.fromEntries(all(page).map(b => [b.key, { ...state(b), was: now.has(b.key) ? now.get(b.key) : null, orig: base(b), waiting: rows.some(x => x.key === b.key && x.draft !== x.live) }])) });
  }));
  api.get('/form', wrap(async (req, res) => { const role = String(req.query.role); if (!Object.hasOwn(ROLES, role)) throw bad('Not found.', 404); res.json(apply.sample(role)); }));

  api.put('/text', wrap(async (req, res) => {
    const { page, key, html, was = null } = req.body, b = all(String(page)).find(x => x.key === key);
    if (!b) throw bad('This text has changed on the website since you opened the page. Please reload.', 409);
    if (html != null && String(html).length > 20000) throw bad('That text is too long.');
    let value = html == null ? null : clean(html, { plain: b.plain });
    if (value != null) {
      if (!textOf(value)) { if (b.keep) throw bad('This text cannot be left empty.'); value = ''; }
      for (const t of b.tokens || []) if (!value.includes(t)) throw bad(`Please keep ${t} in the text, with its brackets. It is filled in for each candidate.`);
      const hrefs = s => [...s.matchAll(/ href="([^"]*)"/g)].map(m => m[1]), before = new Set(hrefs(clean(b.orig)));
      for (const h of hrefs(value)) if (h.startsWith('/') && !before.has(h) && !P.exists(h.replace(/[?#].*$/, ''))) throw bad(`There is no page at ${h} on the website. Please check the link.`);
      if (value === clean(b.orig, { plain: b.plain })) value = null; // back to the original
    }
    if (!await texts.save({ page, key, orig: b.orig, value, was, by: req.user.email })) throw bad('Someone else changed this text after you opened the page. Copy your version, reload, and try again.', 409);
    const row = texts.rows().find(x => x.page === page && x.key === key);
    res.json({ html: value == null ? base(b) : value, was: value, waiting: !!row && row.draft !== row.live, count: waiting().length });
  }));

  api.get('/copy', wrap(async (req, res) => { if (envOf(req) !== 'live') throw bad('Not found.', 404); res.json({ user: req.user.email, staging: copy.STAGING_URL, closed: Object.keys(ROLES).filter(k => !apply.openOn(req).includes(k)).length, ...await copy.plan() }); }));
  api.post('/copy', wrap(async (req, res) => {
    if (envOf(req) !== 'live') throw bad('Not found.', 404);
    const list = (Array.isArray(req.body.list) ? req.body.list : []).slice(0, 2000).map(x => ({ id: String(x.id), hash: String(x.hash) }));
    if (!list.length) throw bad('Choose at least one change.');
    res.json(await copy.take(list, req.user.email));
  }));
  const view = x => ({ page: x.page, key: x.key, name: nameOf(x.page), open: x.page === 'form' ? '/edit/form/' + wording.roleOf(x.key) : '/edit/page?p=' + encodeURIComponent(x.page), before: x.live != null ? x.live : x.orig, after: x.draft != null ? x.draft : x.orig, draft: x.draft, by: x.draft_by, at: x.draft_at });
  api.get('/home', wrap(async (req, res) => {
    const l = lists();
    res.json({ user: req.user.email, live: await copy.look(), liveUrl: copy.LIVE_URL, waiting: waiting().map(view), lost: texts.rows().filter(x => x.draft != null && lost(x)).map(view),
      forms: Object.entries(ROLES).map(([k, v]) => ['/edit/form/' + k, v.title]),
      pages: l.pages.filter(p => P.blocks(p).length).map(p => [p, NAMES[p]]), posts: l.posts.map(p => [p, P.name(p)]).sort((a, b) => a[1].localeCompare(b[1])) });
  }));
  const chosen = b => { const l = (Array.isArray(b.list) ? b.list : []).slice(0, 500).map(x => ({ page: String(x.page), key: String(x.key), draft: x.draft == null ? null : String(x.draft) })); if (!l.length) throw bad('Choose at least one change.'); return l; };
  // Undo: staging goes back to what the live site shows. For a text that lost its place, the edit is dropped.
  api.post('/undo', wrap(async (req, res) => {
    for (const x of chosen(req.body)) {
      const row = texts.rows().find(y => y.page === x.page && y.key === x.key);
      if (row && !await texts.save({ page: x.page, key: x.key, orig: row.orig, value: lost(row) ? null : row.live, was: x.draft, by: req.user.email })) throw bad('Someone else changed this text. Please reload.', 409);
    }
    res.json({ ok: true });
  }));
  r.use((req, res) => res.status(404).json({ error: 'Not found.' }));
  r.use((e, req, res, next) => {
    if (res.headersSent) return next(e);
    if (!e.expose) console.error('edit:', e.message);
    res.status(e.expose ? e.code || e.status || 400 : 500).json({ error: e.expose ? e.message : 'Something went wrong. Please try again.' });
  });
  return { router: r, page: (env, p) => pages[env].render(env, p, false) };
};
