// Our own application form, the directors' review page and the question bank.
// Nothing here is switched on until the database and Google sign-in are set up AND a role has at least one approved
// question in every topic. Until then the page keeps showing the Google Form.
//
// Settings (environment variables): DATABASE_URL, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, DIRECTOR_EMAILS (comma
// separated), ANTHROPIC_API_KEY (without it applications still arrive, only unscored).
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const { ROLES, TOPICS, SHARED } = require('./roles');
const db = require('./db');
const ai = require('./ai');
const texts = require('../edit/texts');
const wording = require('./wording');
const chat = require('./chat');
const office = require('./office');

const E = process.env;
const AUTH_URL = E.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = E.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const DIRECTORS = new Set((E.DIRECTOR_EMAILS || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean));
const GOOGLE = !!(E.GOOGLE_CLIENT_ID && E.GOOGLE_CLIENT_SECRET);
const LIMIT = { portfolio: 15 * 1024 * 1024, sketch: 8 * 1024 * 1024 };
const DAY = 86400000;
const bad = (msg, code = 400) => Object.assign(new Error(msg), { code, expose: true });
const clip = (v, n) => String(v == null ? '' : v).replace(/\u0000/g, '').trim().slice(0, n);
const asset = f => { const b = fs.readFileSync(path.join(__dirname, 'web', f)); return { b, v: crypto.createHash('sha1').update(b).digest('hex').slice(0, 8) }; };
const ASSETS = Object.fromEntries(['apply.css', 'apply.js', 'review.js'].map(f => [f, asset(f)]));
const link = f => `/apply/web/${f}?v=${ASSETS[f].v}`;

module.exports = function apply({ liveHosts }) {
  const r = express.Router();
  let store = null, dbError = '', open = new Set(), everyone = {}, off = new Set(); // open: roles that show our form; off: 'live' or 'staging' when a director went back to the Google Forms
  const q = (sql, args) => store.pool.query(sql, args);
  const hostOf = req => (req.headers.host || '').toLowerCase();
  const envOf = req => liveHosts.has(hostOf(req).split(':')[0]) ? 'live' : 'staging';
  const isLocal = req => /^(localhost|127\.0\.0\.1)(:|$)/.test(hostOf(req));
  const origin = req => (isLocal(req) ? 'http://' : 'https://') + hostOf(req);

  // ---------------------------------------------------------------- start-up and housekeeping
  let worked = false; // Claude has answered at least once for this database
  const openOn = req => off.has(envOf(req)) ? [] : [...open];
  async function refreshOpen() {
    const rows = (await q("SELECT r AS role, COALESCE(role_topics->>r, topic) AS topic, count(*)::int AS n FROM careers.questions, unnest(roles) AS r WHERE status='approved' GROUP BY 1, 2")).rows;
    open = new Set(Object.keys(ROLES).filter(k => GOOGLE && DIRECTORS.size && ROLES[k].topics.every(t => rows.some(x => x.role === k && x.topic === t))));
    off = new Set((await q("SELECT key FROM careers.settings WHERE key LIKE 'off:%' AND value='1'")).rows.map(x => x.key.slice(4)));
    worked = (await q('SELECT EXISTS (SELECT 1 FROM careers.questions WHERE ai_answers IS NOT NULL) OR EXISTS (SELECT 1 FROM careers.applications WHERE review IS NOT NULL OR first_review IS NOT NULL) AS w')).rows[0].w;
    everyone = Object.fromEntries(rows.filter(x => x.topic === 'everyone').map(x => [x.role, x.n]));
  }
  async function start() {
    try { store = await db.open(E.DATABASE_URL); await texts.start(store.pool); await refreshOpen(); console.log('apply: ready, open for', [...open].join(', ') || 'no role yet'); tidy(); }
    catch (e) { store = null; dbError = e.code || 'error'; console.error('apply: database not ready,', e.message); setTimeout(start, 60000).unref(); }
  }
  // Every 6 hours: delete old applications
  async function tidy() {
    try {
      const d = await q("DELETE FROM careers.applications WHERE created_at < now() - interval '12 months' AND decision IS DISTINCT FROM 'shortlist'");
      if (d.rowCount) console.log('apply: deleted', d.rowCount, 'applications older than 12 months');
    } catch (e) { console.error('apply: tidy', e.message); }
  }
  // What an AI would answer, to compare with. Made once for each question, the first time it is needed.
  const preparing = new Map();
  function prepare(id) {
    if (!preparing.has(id)) preparing.set(id, prepareNow(id).finally(() => preparing.delete(id)));
    return preparing.get(id);
  }
  async function prepareNow(id) {
    try {
      const x = (await q('SELECT text FROM careers.questions WHERE id=$1', [id])).rows[0];
      if (x) await q('UPDATE careers.questions SET ai_answers=$2 WHERE id=$1 AND text=$3', [id, JSON.stringify(await ai.reference(plain(x.text))), x.text]);
    } catch (e) { console.error('apply: reference answers', e.message); }
  }
  if (E.DATABASE_URL) { start(); setInterval(() => store && tidy(), DAY / 4).unref(); setInterval(() => store && refreshOpen().catch(e => { open = new Set(); console.error('apply: database,', e.message); }), 60000).unref(); }

  // ---------------------------------------------------------------- sign-in with Google
  const sign = v => crypto.createHmac('sha256', store.secret).update(v).digest('base64url');
  const seal = o => { const b = Buffer.from(JSON.stringify(o)).toString('base64url'); return b + '.' + sign(b); };
  function unseal(s) {
    const [b, m] = String(s || '').split('.');
    if (!b || !m) return null;
    const want = Buffer.from(sign(b)), got = Buffer.from(m);
    if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
    const o = JSON.parse(Buffer.from(b, 'base64url'));
    return o.exp > Date.now() ? o : null;
  }
  const cookie = (req, n) => { const m = (req.headers.cookie || '').match(new RegExp('(?:^|; )' + n + '=([^;]*)')); return m && m[1]; };
  const setCookie = (req, res, n, v, age, at = '/apply') => res.append('Set-Cookie', `${n}=${v}; Path=${at}; HttpOnly; SameSite=Lax; Max-Age=${age}${isLocal(req) ? '' : '; Secure'}`);
  // The sign-in also covers /edit, so its cookie is for the whole site. Earlier ones were for /apply only: those are cleared.
  const setUser = (req, res, v, age) => { setCookie(req, res, 'mt_user', '', 0); setCookie(req, res, 'mt_user', v, age, '/'); };
  const userOf = req => { const u = unseal(cookie(req, 'mt_user')); return u && u.kind === 'user' ? u : null; };
  const isDirector = u => !!u && DIRECTORS.has(u.email);

  const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  r.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' });
    // Which parts are set up, for checking the setup from outside. Yes or no only, never any values.
    if (req.path === '/status') return res.json({ database: store ? 'connected' : !E.DATABASE_URL ? 'not set' : dbError ? 'cannot connect: ' + dbError : 'connecting', googleSignIn: GOOGLE, scoring: ai.ready(), scoringWorked: worked, directors: DIRECTORS.size > 0, chat: chat.state(), office: office.state(), open: openOn(req) });
    if (!store || !GOOGLE) return res.status(503).type('text').send('Applications are not open yet.');
    // Changes are accepted only from our own pages
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers.origin !== origin(req)) return res.status(403).json({ error: 'Please reload the page and try again.' });
    next();
  });
  r.get('/web/:f', (req, res) => {
    const a = ASSETS[req.params.f]; if (!a) return res.status(404).end();
    res.set('Cache-Control', 'public, max-age=31536000, immutable').type(path.extname(req.params.f)).send(a.b);
  });

  const back = (to, id) => to === 'review' ? '/apply/review' + (id ? '?open=' + id : '') : to === 'edit' ? '/edit' : to === 'calls' ? '/call/requests' : '/' + (ROLES[to] ? to : 'internship');
  r.get('/login', (req, res) => {
    const state = seal({ kind: 'state', n: crypto.randomBytes(16).toString('hex'), to: ROLES[req.query.to] || ['review', 'edit', 'calls'].includes(req.query.to) ? req.query.to : 'internship', open: /^\d{1,9}$/.test(req.query.open) ? Number(req.query.open) : undefined, exp: Date.now() + 600000 });
    setCookie(req, res, 'mt_state', state, 600);
    res.redirect(AUTH_URL + '?' + new URLSearchParams({ client_id: E.GOOGLE_CLIENT_ID, redirect_uri: origin(req) + '/apply/callback', response_type: 'code', scope: 'openid email profile', state, prompt: 'select_account' }));
  });
  r.get('/callback', wrap(async (req, res) => {
    const saved = cookie(req, 'mt_state'), st = saved === req.query.state ? unseal(saved) : null;
    setCookie(req, res, 'mt_state', '', 0);
    if (!st || st.kind !== 'state') return res.redirect('/internship?signin=retry');
    if (!req.query.code) return res.redirect(back(st.to) + '?signin=retry');
    const t = await fetch(TOKEN_URL, { method: 'POST', signal: AbortSignal.timeout(15000), body: new URLSearchParams({ code: String(req.query.code), client_id: E.GOOGLE_CLIENT_ID, client_secret: E.GOOGLE_CLIENT_SECRET, redirect_uri: origin(req) + '/apply/callback', grant_type: 'authorization_code' }) });
    if (!t.ok) { console.error('apply: google sign-in', t.status, (await t.text()).slice(0, 200)); return res.redirect(back(st.to) + '?signin=retry'); }
    // The token comes straight from Google over HTTPS, so its contents can be trusted without checking the signature again
    const c = JSON.parse(Buffer.from((await t.json()).id_token.split('.')[1], 'base64url'));
    if (c.aud !== E.GOOGLE_CLIENT_ID || !c.email || c.email_verified !== true) return res.redirect(back(st.to) + '?signin=retry');
    setUser(req, res, seal({ kind: 'user', sub: c.sub, email: c.email.toLowerCase(), name: clip(c.name, 120), exp: Date.now() + 7 * DAY }), 7 * 86400);
    res.redirect(back(st.to, st.open));
  }));
  r.post('/api/logout', (req, res) => { setUser(req, res, '', 0); res.json({ ok: true }); });

  // ---------------------------------------------------------------- the candidate's form
  const json = express.json({ limit: '200kb' });
  const roleOf = v => { if (!ROLES[v]) throw bad('Unknown form.', 404); return v; };
  const plain = t => t.replace(/\{\{([^}]*)\}\}/g, (_, o) => o.split('|')[0].trim());
  // "{{8|9|10}} ft" gives each candidate one of the sizes, so a copied calculation gives the wrong total
  const vary = t => t.replace(/\{\{([^}]*)\}\}/g, (_, o) => { const x = o.split('|'); return x[crypto.randomInt(x.length)].trim(); });
  const candidate = (req, res, next) => { req.user = userOf(req); return req.user ? next() : res.status(401).json({ error: 'Please sign in again.' }); };
  const mine = async (req, role) => (await q('SELECT * FROM careers.applications WHERE env=$1 AND role=$2 AND google_sub=$3', [envOf(req), role, req.user.sub])).rows[0];
  const files = async id => (await q('SELECT kind, length(data) AS size FROM careers.files WHERE application_id=$1', [id])).rows;
  const publicApp = async a => a && { ref: a.ref, status: a.status, details: a.details, questions: a.questions, answers: a.answers, typing: a.typing, situations: a.situations,
    portfolioBy: a.portfolio_by, portfolioLink: a.portfolio_link, portfolioNote: a.portfolio_note, aiUse: a.ai_use, aiNote: a.ai_note, alerted: !!a.alerted_at, portfolioReceived: a.portfolio_received, told: a.told, files: await files(a.id) };
  const form = (env, role, text) => { const { title, portfolio, fields, situations } = wording.role(env, role); return { role, title, portfolio, fields, situations, everyone: everyone[role] || 0, text }; };

  r.get('/api/state', wrap(async (req, res) => {
    const role = roleOf(req.query.role); req.user = userOf(req);
    const a = req.user && await mine(req, role);
    res.json({ user: req.user && { email: req.user.email, name: req.user.name }, form: form(envOf(req), role, wording.visible(envOf(req), a)), app: a ? await publicApp(a) : null, open: openOn(req).includes(role) });
  }));

  async function draw(role) {
    const out = [];
    for (const t of [...ROLES[role].topics, ...SHARED]) {
      if (t === 'everyone') {
        for (const x of (await q("SELECT id, text FROM careers.questions WHERE status='approved' AND $1=ANY(roles) AND topic='everyone' ORDER BY id", [role])).rows) out.push({ id: x.id, topic: t, text: vary(x.text) });
        continue;
      }
      // Random, leaning towards the questions used least
      const x = (await q("SELECT id, text FROM careers.questions WHERE status='approved' AND $1=ANY(roles) AND COALESCE(role_topics->>$1, topic)=$2 ORDER BY uses + random()*2 LIMIT 1", [role, t])).rows[0];
      if (x) out.push({ id: x.id, topic: t, text: vary(x.text) });
      else if (t !== 'sketch') throw bad('Applications are closed at the moment.', 503);
    }
    return out;
  }
  r.post('/api/start', json, candidate, wrap(async (req, res) => {
    const role = roleOf(req.body.role);
    if (!openOn(req).includes(role)) throw bad('Applications are closed at the moment.', 503);
    if (req.body.consent !== true) throw bad('Please tick the box to agree before you start.');
    if (!await mine(req, role)) {
      const qs = await draw(role);
      // The number is given here, not at Submit, because candidates write it on the sketch and in the portfolio email.
      // India date, then a count that restarts each year: 01 to 99, then 100. Counting in the database keeps two people apart.
      const ins = await q(`WITH t AS (SELECT now() AT TIME ZONE 'Asia/Kolkata' AS d),
        c AS (INSERT INTO careers.counters AS k SELECT $1, extract(year FROM d)::int, 1 FROM t ON CONFLICT (env, year) DO UPDATE SET n = k.n + 1 RETURNING n::text AS n)
        INSERT INTO careers.applications (ref,env,role,google_sub,email,google_name,questions)
        SELECT 'MT-' || to_char(d, 'YYMMDD') || lpad(n, greatest(2, length(n)), '0'), $1,$2,$3,$4,$5,$6 FROM t, c ON CONFLICT (env,role,google_sub) DO NOTHING`,
        [envOf(req), role, req.user.sub, req.user.email, req.user.name, JSON.stringify(qs)]);
      if (ins.rowCount) await q('UPDATE careers.questions SET uses=uses+1 WHERE id=ANY($1)', [qs.map(x => x.id)]);
    }
    res.json(await publicApp(await mine(req, role)));
  }));

  async function draft(req, role) {
    const a = await mine(req, role);
    if (!a) throw bad('Please start the application first.');
    if (a.status !== 'draft') throw bad('This application has already been submitted.', 409);
    if (a.checking_at && Date.now() - a.checking_at < 180000) throw bad('Your answers are being checked. Please wait a moment.', 409);
    return a;
  }
  r.put('/api/save', json, candidate, wrap(async (req, res) => {
    const b = req.body, role = roleOf(b.role), a = await draft(req, role), R = ROLES[role];
    const pick = (src, keys, n) => Object.fromEntries(keys.map(k => [k, clip((src || {})[k], n)]));
    const typing = Object.fromEntries(a.questions.map(x => { const t = (b.typing || {})[x.id] || {}, num = v => Math.max(0, Math.min(1e6, Math.round(Number(v) || 0))); return [x.id, { pasted: num(t.pasted), seconds: num(t.seconds) }]; }));
    const sit = Object.fromEntries((R.situations || []).map((_, i) => [i, clip((b.situations || {})[i], 300)]));
    const linkUrl = clip(b.portfolioLink, 500);
    await q(`UPDATE careers.applications SET details=$2, answers=$3, typing=$4, situations=$5, portfolio_link=$6, portfolio_note=$7, ai_use=$8, ai_note=$9, portfolio_by=$10 WHERE id=$1 AND status='draft'`,
      [a.id, JSON.stringify(pick(b.details, R.fields.map(f => f.key), 1500)), JSON.stringify(pick(b.answers, a.questions.map(x => String(x.id)), 4000)), JSON.stringify(typing), JSON.stringify(sit),
        linkUrl, clip(b.portfolioNote, 2000), ['none', 'language', 'more'].includes(b.aiUse) ? b.aiUse : null, clip(b.aiNote, 600),
        ['form', 'email', ...(R.portfolio === 'optional' ? ['none'] : [])].includes(b.portfolioBy) ? b.portfolioBy : null]);
    res.json({ ok: true });
  }));

  const KINDS = {
    portfolio: b => b.subarray(0, 5).toString() === '%PDF-' ? 'application/pdf' : null,
    sketch: b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg' : b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ? 'image/png' : null,
  };
  // The sign-in is checked before the upload is read
  r.put('/api/file/:kind', candidate, express.raw({ type: () => true, limit: LIMIT.portfolio }), wrap(async (req, res) => {
    const kind = req.params.kind, a = await draft(req, roleOf(req.query.role));
    if (!Object.hasOwn(KINDS, kind)) throw bad('Unknown file.');
    const b = req.body, mime = Buffer.isBuffer(b) && KINDS[kind](b);
    if (!mime) throw bad(kind === 'portfolio' ? 'Please choose a PDF file.' : 'Please choose a photo (JPG or PNG).');
    if (b.length > LIMIT[kind]) throw bad('That file is too large.', 413);
    await q('INSERT INTO careers.files (application_id,kind,mime,data) VALUES ($1,$2,$3,$4) ON CONFLICT (application_id,kind) DO UPDATE SET mime=$3, data=$4, created_at=now()', [a.id, kind, mime, b]);
    res.json({ files: await files(a.id) });
  }));

  const words = s => (String(s || '').match(/\S+/g) || []).length;
  const realDate = s => /^20\d\d-\d\d-\d\d$/.test(s) && !isNaN(new Date(s)) && new Date(s).toISOString().slice(0, 10) === s;
  function missing(a, have) {
    const R = wording.role(a.env, a.role), out = [];
    for (const f of R.fields) if (f.required && !a.details[f.key]) out.push(f.label);
    for (const f of R.fields) if (f.type === 'date' && a.details[f.key] && !realDate(a.details[f.key])) out.push(f.label + ', as DD/MM/YYYY');
    if (a.details.mobile && a.details.mobile.replace(/\D/g, '').length < 10) out.push('A mobile number with at least 10 digits');
    if (!a.portfolio_by) out.push('How you will send your portfolio');
    if (a.portfolio_by === 'form' && a.portfolio_link && !/^https?:\/\/\S+\.\S+/i.test(a.portfolio_link)) out.push('A portfolio link that starts with https://');
    if (a.portfolio_by === 'form' && !have.includes('portfolio') && !a.portfolio_link) out.push('Your portfolio, as a PDF or a link');
    a.questions.forEach((x, i) => {
      if (x.topic === 'sketch') { if (!have.includes('sketch')) out.push('A photo of your hand sketch'); }
      else if (words(a.answers[x.id]) < 20) out.push(`Question ${i + 1}: at least 20 words`);
    });
    (R.situations || []).forEach((_, i) => { if (!a.situations[i]) out.push(`Site situation ${i + 1}`); });
    if (!a.ai_use) out.push('Whether you used AI');
    return out;
  }

  // The application's questions with their private guides and the AI answers to compare with
  const withBank = async a => {
    await Promise.all((await q("SELECT id FROM careers.questions WHERE id=ANY($1) AND ai_answers IS NULL AND topic<>'sketch'", [a.questions.map(x => x.id)])).rows.map(x => prepare(x.id)));
    const bank = (await q('SELECT id, guide, ai_answers FROM careers.questions WHERE id=ANY($1)', [a.questions.map(x => x.id)])).rows;
    return { questions: a.questions.map(x => ({ guide: '', ...bank.find(y => y.id === x.id), ...x })), answers: a.answers, typing: a.typing, aiUse: a.ai_use, aiNote: a.ai_note };
  };
  // Full scoring, only when a director asks. Facts we can count ourselves are added to what Claude suggests.
  async function review(a) {
    const work = await withBank(a);
    const sk = (await q("SELECT mime, data FROM careers.files WHERE application_id=$1 AND kind='sketch'", [a.id])).rows[0];
    const out = await ai.assess({ ...work, sketch: sk });
    out.similar = [];
    const others = (await q("SELECT ref, answers FROM careers.applications WHERE id<>$1 AND env=$2 AND status='submitted' AND answers ?| $3", [a.id, a.env, a.questions.map(x => String(x.id))])).rows;
    a.questions.forEach((x, i) => { for (const o of others) if (o.answers[x.id] && ai.overlap(a.answers[x.id] || '', o.answers[x.id]) > 0.25) out.similar.push({ question: i + 1, ref: o.ref }); });
    return out;
  }
  async function score(id) {
    const a = (await q('SELECT * FROM careers.applications WHERE id=$1', [id])).rows[0];
    if (!a) return;
    const out = await review(a);
    await q('UPDATE careers.applications SET review=$2 WHERE id=$1', [id, JSON.stringify(out)]);
  }
  // "Run with AI": works through the chosen applications here, so the director's phone can be locked meanwhile
  const runs = new Map(), queue = [];                            // runs: application id -> 'running' | 'failed'
  let working = 0;
  function work() {
    while (working < 3 && queue.length) {
      const id = queue.shift(); working++;
      score(id).then(() => runs.delete(id), e => { console.error('apply: score', e.message); runs.set(id, 'failed'); }).finally(() => { working--; work(); });
    }
  }

  const alertOn = async () => { const x = (await q("SELECT value FROM careers.settings WHERE key='alert'")).rows[0]; return !x || x.value !== 'off'; };
  r.post('/api/submit', json, candidate, wrap(async (req, res) => {
    const role = roleOf(req.body.role), a = await draft(req, role);
    const gaps = missing(a, (await files(a.id)).map(f => f.kind));
    if (gaps.length) return res.status(422).json({ error: 'Some parts are still missing.', missing: gaps });
    const lock = await q("UPDATE careers.applications SET checking_at=now() WHERE id=$1 AND status='draft' AND (checking_at IS NULL OR checking_at < now() - interval '3 minutes') RETURNING id", [a.id]);
    if (!lock.rowCount) throw bad('Your answers are being checked. Please wait a moment.', 409);
    try {
      let out = null;
      // The alert: one short check. After it, a second submit is accepted as it is.
      if (!a.alerted_at && ai.ready() && await alertOn()) {
        try { out = await ai.estimate(await withBank(a)); } catch (e) { console.error('apply: check failed, accepting the application', e.message); }
        const flagged = out && out.ai.band === 'high' ? out.ai.questions.filter(n => a.questions[n - 1].topic !== 'sketch') : [];
        if (flagged.length) {
          await q('UPDATE careers.applications SET alerted_at=now(), first_answers=answers, first_review=$2 WHERE id=$1', [a.id, JSON.stringify(out)]);
          return res.json({ alert: flagged, text: wording.only(a.env, 'alert.') });
        }
      }
      const sent = await q("UPDATE careers.applications SET status='submitted', submitted_at=now(), first_review=COALESCE($2, first_review) WHERE id=$1 AND status='draft'", [a.id, out && JSON.stringify(out)]);
      // Not waited for: the application is in, whatever happens to the message
      if (sent.rowCount) {
        const news = { test: a.env !== 'live', role: ROLES[role].title.replace('Application for ', ''), name: a.details.name, ref: a.ref, link: origin(req) + '/apply/review?open=' + a.id };
        chat.applied(news).catch(() => {}); office.applied(news).catch(() => {});
      }
      res.json({ done: true, ref: a.ref });
    } finally { await q('UPDATE careers.applications SET checking_at=NULL WHERE id=$1', [a.id]); }
  }));

  // ---------------------------------------------------------------- directors: review page and question bank
  const director = (req, res, next) => { req.user = userOf(req); return isDirector(req.user) ? next() : res.status(req.user ? 403 : 401).json({ error: 'Only the directors can open this.' }); };
  r.get('/review', (req, res) => {
    const u = userOf(req);
    if (!u) return res.redirect('/apply/login?to=review' + (/^\d{1,9}$/.test(req.query.open) ? '&open=' + req.query.open : ''));
    const inner = isDirector(u) ? `<div id="review"></div><script src="${link('review.js')}" defer></script>`
      : '<main class="rv"><h1>Applications</h1><p>This page is only for the directors. You are signed in with a different account.</p><p><a class="btn" href="/apply/login?to=review">Use another account</a></p></main>';
    res.type('html').send(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Applications | Madras Terrace</title><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="${link('apply.css')}"></head><body>${inner}</body></html>`);
  });
  const rv = express.Router(); r.use('/api/review', json, director, rv);
  const intId = v => { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 2147483647) throw bad('Not found.', 404); return n; };

  rv.get('/list', wrap(async (req, res) => {
    const rows = (await q(`SELECT id, ref, role, email, details, status, decision, portfolio_by, portfolio_received, review, first_review, set_aside, told, alerted_at, submitted_at, created_at FROM careers.applications WHERE env=$1
      ORDER BY status='submitted' DESC, (review->>'percent')::int DESC NULLS LAST, submitted_at DESC`, [envOf(req)])).rows;
    res.json({ user: req.user.email, env: envOf(req), ai: ai.ready(), alert: await alertOn(), off: off.has(envOf(req)), chat: chat.state(), office: office.state(), open: openOn(req), roles: Object.fromEntries(Object.entries(ROLES).map(([k, v]) => [k, { title: v.title, topics: v.topics }])), topics: TOPICS,
      list: rows.map(a => ({ id: a.id, ref: a.ref, role: a.role, name: a.details.name || a.email, college: a.details.college, start: a.details.start, days: a.details.days, status: a.status, decision: a.decision,
        percent: a.review ? a.review.percent : null, band: a.review ? a.review.ai.band : a.first_review && !a.alerted_at ? a.first_review.ai.band : null, alerted: !!a.alerted_at, aside: a.set_aside, told: a.told, run: runs.get(a.id), waiting: a.portfolio_by === 'email' && !a.portfolio_received, at: a.submitted_at || a.created_at })) });
  }));
  rv.get('/one/:id', wrap(async (req, res) => {
    const a = (await q('SELECT * FROM careers.applications WHERE id=$1 AND env=$2', [intId(req.params.id), envOf(req)])).rows[0];
    if (!a) throw bad('Not found.', 404);
    const { google_sub, checking_at, ...rest } = a;
    res.json({ ...rest, run: runs.get(a.id), files: await files(a.id), fields: wording.role(a.env, a.role).fields.map(f => [f.key, f.label]), situationList: wording.role(a.env, a.role).situations.map(s => s[0]) });
  }));
  rv.get('/file/:id/:kind', wrap(async (req, res) => {
    const f = (await q('SELECT f.mime, f.data, a.ref FROM careers.files f JOIN careers.applications a ON a.id=f.application_id WHERE a.id=$1 AND a.env=$2 AND f.kind=$3', [intId(req.params.id), envOf(req), req.params.kind])).rows[0];
    if (!f) throw bad('Not found.', 404);
    res.set('Content-Disposition', `inline; filename="${f.ref}-${req.params.kind === 'sketch' ? 'sketch' : 'portfolio'}.${{ 'application/pdf': 'pdf', 'image/png': 'png' }[f.mime] || 'jpg'}"`).type(f.mime).send(f.data);
  }));
  rv.post('/decision/:id', wrap(async (req, res) => {
    const d = req.body.decision; if (![null, 'shortlist', 'hold', 'decline'].includes(d)) throw bad('Unknown decision.');
    await q('UPDATE careers.applications SET decision=$3, decided_by=$4, decided_at=now() WHERE id=$1 AND env=$2', [intId(req.params.id), envOf(req), d, req.user.email]);
    res.json({ ok: true });
  }));
  // The one place that changes what a candidate sees. Decisions, scores and setting aside stay private.
  rv.post('/tell/:id', wrap(async (req, res) => {
    const t = req.body.told; if (![null, 'shortlist', 'decline'].includes(t)) throw bad('Unknown status.');
    await q("UPDATE careers.applications SET told=$3 WHERE id=$1 AND env=$2 AND status='submitted'", [intId(req.params.id), envOf(req), t]);
    res.json({ ok: true });
  }));
  rv.post('/portfolio/:id', wrap(async (req, res) => {
    await q('UPDATE careers.applications SET portfolio_received=$3 WHERE id=$1 AND env=$2', [intId(req.params.id), envOf(req), req.body.received === true]);
    res.json({ ok: true });
  }));
  // The way back to the Google Forms, and forward again, for the site it is pressed on. Applications already in are kept.
  rv.post('/own-form', wrap(async (req, res) => {
    await q('INSERT INTO careers.settings VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=$2', ['off:' + envOf(req), req.body.on === true ? '0' : '1']);
    await refreshOpen(); res.json({ ok: true });
  }));
  rv.post('/chat-test', wrap(async (req, res) => {
    if (!await chat.send((envOf(req) === 'live' ? '' : 'TEST (staging): ') + 'This is a trial message from the applications page. New applications will be announced here.')) throw bad('The message did not go through: ' + chat.state() + '.', 502);
    res.json({ ok: true });
  }));
  rv.post('/office-test', wrap(async (req, res) => {
    if (!await office.applied({ test: true, role: 'Trial', ref: 'TRIAL-' + Date.now(), link: origin(req) + '/apply/review' }, [0])) throw bad('The alert did not go through: ' + office.state() + '.', 502);
    res.json({ ok: true });
  }));
  rv.post('/alert', wrap(async (req, res) => {
    await q("INSERT INTO careers.settings VALUES ('alert',$1) ON CONFLICT (key) DO UPDATE SET value=$1", [req.body.on === true ? 'on' : 'off']);
    res.json({ ok: true });
  }));
  const ids = b => { const l = Array.isArray(b.ids) ? b.ids.slice(0, 100).map(intId) : []; if (!l.length) throw bad('Choose at least one application.'); return l; };
  rv.post('/run', wrap(async (req, res) => {
    if (!ai.ready()) throw bad('The Claude key is not set up yet, so AI cannot run.', 503);
    const rows = (await q("SELECT id FROM careers.applications WHERE id=ANY($1) AND env=$2 AND status='submitted'", [ids(req.body), envOf(req)])).rows.filter(a => runs.get(a.id) !== 'running');
    for (const a of rows) { runs.set(a.id, 'running'); queue.push(a.id); }
    work(); res.json({ started: rows.length });
  }));
  rv.post('/aside', wrap(async (req, res) => {
    await q('UPDATE careers.applications SET set_aside=$3 WHERE id=ANY($1) AND env=$2', [ids(req.body), envOf(req), req.body.aside === true]);
    res.json({ ok: true });
  }));
  rv.delete('/one/:id', wrap(async (req, res) => { await q('DELETE FROM careers.applications WHERE id=$1 AND env=$2', [intId(req.params.id), envOf(req)]); res.json({ ok: true }); }));

  const cleanQ = b => {
    const roles = (Array.isArray(b.roles) ? b.roles : []).filter(x => ROLES[x]), topic = String(b.topic), textQ = clip(b.text, 1500);
    if (!roles.length || !Object.hasOwn(TOPICS, topic) || textQ.length < 10) throw bad('Each question needs a role, a topic and its text.');
    // Roles have different topics, so a shared question may count under another topic for some of them
    const roleTopics = {};
    if (!SHARED.includes(topic)) for (const x of roles.filter(x => !ROLES[x].topics.includes(topic))) {
      const t = (b.roleTopics || {})[x], name = ROLES[x].title.replace('Application for ', '');
      if (!ROLES[x].topics.includes(t)) throw bad(`${name} has no "${TOPICS[topic]}" topic. Please choose which ${name} topic this question belongs under.`);
      roleTopics[x] = t;
    }
    return [roles, topic, textQ, clip(b.guide, 3000), JSON.stringify(roleTopics)];
  };
  rv.get('/questions', wrap(async (req, res) => res.json({ questions: (await q('SELECT id, roles, topic, role_topics AS "roleTopics", text, guide, status, uses FROM careers.questions ORDER BY topic, id')).rows })));
  // New questions always arrive as drafts. Only a director's Approve puts them in front of candidates.
  rv.post('/questions', wrap(async (req, res) => {
    const list = (Array.isArray(req.body.questions) ? req.body.questions : [req.body]).slice(0, 200).map(cleanQ);
    let added = 0;
    for (const x of list) added += (await q('INSERT INTO careers.questions (roles,topic,text,guide,role_topics,updated_by) SELECT $1::text[],$2,$3,$4,$5::jsonb,$6 WHERE NOT EXISTS (SELECT 1 FROM careers.questions WHERE text=$3)', [...x, req.user.email])).rowCount;
    res.json({ added, skipped: list.length - added });
  }));
  rv.put('/questions/:id', wrap(async (req, res) => {
    const id = intId(req.params.id), x = cleanQ(req.body);
    await q('UPDATE careers.questions SET ai_answers=CASE WHEN text=$4 THEN ai_answers END, roles=$2, topic=$3, text=$4, guide=$5, role_topics=$6, updated_by=$7, updated_at=now() WHERE id=$1', [id, ...x, req.user.email]);
    await refreshOpen(); res.json({ ok: true, open: [...open] });
  }));
  rv.post('/questions/:id/status', wrap(async (req, res) => {
    const s = req.body.status, id = intId(req.params.id); if (!['draft', 'approved', 'retired'].includes(s)) throw bad('Unknown status.');
    await q('UPDATE careers.questions SET status=$2, updated_by=$3, updated_at=now() WHERE id=$1', [id, s, req.user.email]);
    await refreshOpen(); res.json({ ok: true, open: [...open] });
  }));

  r.use((req, res) => res.status(404).json({ error: 'Not found.' }));
  r.use((e, req, res, next) => {
    if (res.headersSent) return next(e);
    if (e.type === 'entity.too.large') return res.status(413).json({ error: 'That file is too large. Please keep it under 15 MB, or give a link.' });
    if (!e.expose) console.error('apply:', e.message);
    res.status(e.expose ? e.code || e.status || 400 : 500).json({ error: e.code && e.expose ? e.message : 'Something went wrong. Please try again.' });
  });

  // Swaps the Google Form in the built page for ours
  function formPage(file, role) {
    return fs.readFileSync(file, 'utf8').replace(/<iframe class="gform"[\s\S]*?<\/iframe>/, () => `<div id="apply" class="ap" data-role="${role}"><noscript><p>Please turn on JavaScript in your browser to apply.</p></noscript><p class="ap-load">Loading…</p></div><script src="${link('apply.js')}" defer></script>`)
      .replace('</head>', () => `<link rel="stylesheet" href="${link('apply.css')}">\n</head>`);
  }
  // ... once it is open for that role
  function page(req, file) {
    const m = path.basename(path.dirname(file)), role = Object.hasOwn(ROLES, m) && m;
    return role && store && openOn(req).includes(role) ? formPage(file, role) : null;
  }
  // A made-up candidate, for reading and editing the whole form on /edit
  const sample = role => ({ user: { email: 'candidate@example.com', name: '' }, form: form('staging', role, wording.now('staging')), topics: ROLES[role].topics });
  // The question bank, for copying it from staging to live (edit/copy.js)
  const bank = {
    q, clean: cleanQ, refresh: async () => { await refreshOpen(); return [...open]; },
    async transaction(fn) {
      const c = await store.pool.connect();
      try { await c.query('BEGIN'); await fn(c); await c.query('COMMIT'); } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
    },
  };
  return { router: r, css: link('apply.css'), page, formPage, sample, bank, openOn, auth: { userOf, isDirector, origin, envOf, ready: () => !!store && GOOGLE } };
};
