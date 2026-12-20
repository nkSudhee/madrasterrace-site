const express = require('express');
const path = require('path');
const fs = require('fs');
const compression = require('compression');
const PUB = path.join(__dirname, 'public');
const app = express();
app.disable('x-powered-by');
app.use(compression());
app.use((req, res, next) => {
  // canonical host: www
  const h = (req.headers.host || '').toLowerCase();
  if (h === 'madrasterrace.com') return res.redirect(301, 'https://www.madrasterrace.com' + req.originalUrl);
  next();
});
// Browsers ask for /favicon.ico on their own; send them to the same 32px icon the pages link to.
const iconMatch = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8').match(/<link rel="icon"[^>]*href="([^"]+)"/);
const ICON = iconMatch ? iconMatch[1].replace(/&amp;/g, '&') : null;
app.get('/favicon.ico', (req, res) => ICON ? res.redirect(302, ICON) : res.status(404).end());
// Projects page is hidden for now (Sudhee, 2026-12-20); 302 so it can come back later.
app.get(['/projects', '/projects/'], (req, res) => res.redirect(302, '/offerings'));
app.use(express.static(PUB, {
  index: false, redirect: false, maxAge: '1h',
  // style.css is linked with ?v=<hash>, so it can be cached for a year
  setHeaders: (res, f) => { if (f.endsWith('.css') || f.includes(path.sep + 'img' + path.sep)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); },
}));
app.use((req, res) => {
  let p = decodeURIComponent(req.path).replace(/\/+$/, '') || '/';
  const f = path.join(PUB, p, 'index.html');
  if (f.startsWith(PUB) && fs.existsSync(f)) return res.sendFile(f);
  res.status(404).sendFile(path.join(PUB, '404.html'));
});
app.listen(process.env.PORT || 3000, () => console.log('up'));
