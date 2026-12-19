# madrasterrace.com
Static site, same URLs as the old Wix site.
- Content: `content/posts/*.md`, pages in `build.py`
- Build: `python3 build.py` -> `public/` (commit `public/`)
- Run: `npm install && npm start` (Railway: start command `node server.js`)

## Staging vs live
- Staging (review copy): `STAGING=1 python3 build.py` -> noindex on every page, robots.txt blocks all, no sitemap.
- Live: `python3 build.py` (no STAGING). Confirm no "noindex" in the output before go-live.

## Railway
Railway builds from `Dockerfile`: it runs `build.py` and then `node server.js`.
- Staging is the default (`STAGING` build arg defaults to `1`, and the build fails if any page lacks noindex).
- For live, set the service variable `STAGING=0` and redeploy.
