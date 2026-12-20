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
app.disable('x-powered-by');
app.use(compression());
app.use((req, res, next) => {
  // canonical host: www
  const h = host(req);
  if (h === 'madrasterrace.com') return res.redirect(301, 'https://www.madrasterrace.com' + req.originalUrl);
  req.pub = LIVE_HOSTS.has(h) ? LIVE : STAGE;
  next();
});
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
app.use((req, res) => {
  let p = decodeURIComponent(req.path).replace(/\/+$/, '') || '/';
  const f = path.join(req.pub, p, 'index.html');
  if (f.startsWith(req.pub) && fs.existsSync(f)) return res.sendFile(f);
  res.status(404).sendFile(path.join(req.pub, '404.html'));
});
app.listen(process.env.PORT || 3000, () => console.log('up'));
