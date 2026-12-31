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

## Application form
`apply/` holds our own form for /internship, /junior-architect and /site-engineer, the directors' page (/apply/review) and the question bank.
Until it is set up, and a role has an approved question in every topic, that role's page keeps showing its Google Form.
Service variables: `DATABASE_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `DIRECTOR_EMAILS` (comma separated), `ANTHROPIC_API_KEY`.
Claude scores an application only when a director presses "Run with AI". At Submit it makes one short check for AI-written answers, to alert the candidate once; the directors can switch that off on /apply/review.
Google sign-in needs the redirect addresses `https://new.madrasterrace.in/apply/callback` and `https://www.madrasterrace.com/apply/callback`.
This repository is public: questions, scoring guides and applications live only in the database.
