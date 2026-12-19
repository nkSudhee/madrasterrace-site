const express = require('express');
const path = require('path');
const fs = require('fs');
const PUB = path.join(__dirname, 'public');
const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  // canonical host: www
  const h = (req.headers.host || '').toLowerCase();
  if (h === 'madrasterrace.com') return res.redirect(301, 'https://www.madrasterrace.com' + req.originalUrl);
  next();
});
app.use(express.static(PUB, { index: false, redirect: false, maxAge: '1h' }));
app.use((req, res) => {
  let p = decodeURIComponent(req.path).replace(/\/+$/, '') || '/';
  const f = path.join(PUB, p, 'index.html');
  if (f.startsWith(PUB) && fs.existsSync(f)) return res.sendFile(f);
  res.status(404).sendFile(path.join(PUB, '404.html'));
});
app.listen(process.env.PORT || 3000, () => console.log('up'));
