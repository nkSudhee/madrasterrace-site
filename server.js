const express = require('express');
const path = require('path');
const fs = require('fs');
const compression = require('compression');
// Live copy only for the real domain; every other host (new.madrasterrace.in,
// *.up.railway.app) gets the noindex staging copy, so staging can never be indexed.
const LIVE_HOSTS = new Set(['www.madrasterrace.com']);
const LIVE = path.join(__dirname, 'public');
const STAGE = fs.existsSync(path.join(__dirname, 'public-staging')) ? path.join(__dirname, 'public-staging') : LIVE;
const host = req => (req.headers.host || '').toLowerCase().split(':')[0];
const app = express();
const apply = require('./apply')({ liveHosts: LIVE_HOSTS });
const edit = require('./edit')({ live: LIVE, stage: STAGE, apply });
const call = require('./call')({ live: LIVE, stage: STAGE, apply });
app.disable('x-powered-by');
app.use(compression());
app.use((req, res, next) => {
  // canonical host: www
  const h = host(req);
  if (h === 'madrasterrace.com' || h === 'm.madrasterrace.com') return res.redirect(301, 'https://www.madrasterrace.com' + req.originalUrl);
  req.pub = LIVE_HOSTS.has(h) ? LIVE : STAGE;
  next();
});
app.use('/apply', apply.router);
app.use('/edit', edit.router);
app.use('/call', call.router);
// Browsers ask for /favicon.ico on their own; send them to the same 32px icon the pages link to.
const iconMatch = fs.readFileSync(path.join(LIVE, 'index.html'), 'utf8').match(/<link rel="icon"[^>]*href="([^"]+)"/);
const ICON = iconMatch ? iconMatch[1].replace(/&amp;/g, '&') : null;
app.get('/favicon.ico', (req, res) => ICON ? res.redirect(302, ICON) : res.status(404).end());
// Projects page is hidden for now (Sudhee, 2026-12-20); 302 so it can come back later.
app.get(['/projects', '/projects/'], (req, res) => res.redirect(302, '/offerings'));
const staticOpts = {
  index: false, redirect: false, maxAge: '1h',
  // style.css is linked with ?v=<hash>, so it can be cached for a year
  setHeaders: (res, f) => { if (f.endsWith('.css') || f.includes(path.sep + 'img' + path.sep)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); },
};
const serveLive = express.static(LIVE, staticOpts), serveStage = express.static(STAGE, staticOpts);
app.use((req, res, next) => (req.pub === LIVE ? serveLive : serveStage)(req, res, next));
// Old Wix addresses that may still be in Google or in links from other sites.
// Send them (301, permanent) to the page that holds the same content now.
const POSTS = fs.readdirSync(path.join(LIVE, 'post'));
const words = s => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(w => w.length > 2);
function closestPost(oldSlug) {
  const want = new Set(words(oldSlug));
  let best = null, score = 0;
  for (const p of POSTS) {
    const have = words(p), hit = have.filter(w => want.has(w)).length;
    const s = hit / Math.max(want.size, have.length);
    if (s > score) { best = p; score = s; }
  }
  return score >= 0.5 ? best : null;
}
function legacyRedirect(p) {
  let m;
  // Wix's older blog address: /single-post/2018/09/28/What-is-Eco-Friendly-Architecture
  if ((m = p.match(/^\/single-post\/(?:\d{4}\/\d{2}\/\d{2}\/)?([^/]+)$/))) {
    const hit = closestPost(m[1]);
    return hit ? '/post/' + hit : '/explore';
  }
  if (/^\/blog(\/.*)?$/.test(p)) return '/explore';
  // Wix list pages: /explore/page/2, /explore/categories/renovation/page/2, /explore/hashtags/x
  if ((m = p.match(/^(\/explore(?:\/(?:categories|tags)\/[^/]+)?)\/page\/\d+$/))) return m[1];
  if ((m = p.match(/^\/explore\/hashtags\/([^/]+)$/))) return '/explore/tags/' + m[1].toLowerCase();
  return null;
}
app.use((req, res) => {
  let p = decodeURIComponent(req.path).replace(/\/+$/, '') || '/';
  const f = path.join(req.pub, p, 'index.html');
  if (f.startsWith(req.pub) && fs.existsSync(f)) {
    const own = apply.page(req, f); // our own application form, where it is switched on
    if (own) return res.set('Cache-Control', 'no-store').type('html').send(own);
    const edited = edit.page(req.pub === LIVE ? 'live' : 'staging', p); // wording changed on /edit
    return edited ? res.set('Cache-Control', 'public, max-age=0').type('html').send(edited) : res.sendFile(f);
  }
  // Wix addresses were not case-sensitive: /Contact-Us -> /contact-us
  const lower = p.toLowerCase();
  if (lower !== p && fs.existsSync(path.join(req.pub, lower, 'index.html'))) return res.redirect(301, lower);
  const to = legacyRedirect(lower);
  if (to && fs.existsSync(path.join(req.pub, to, 'index.html'))) return res.redirect(301, to);
  res.status(404).sendFile(path.join(req.pub, '404.html'));
});
app.listen(process.env.PORT || 3000, () => console.log('up'));
