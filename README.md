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
Service variables: `DATABASE_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `DIRECTOR_EMAILS` (comma separated), `ANTHROPIC_API_KEY`, and optionally `GOOGLE_CHAT_WEBHOOK_URL` (a message to the directors for each new application; a secret) and `OFFICE_ALERT_URL` (the same for the office system, see `apply/office.js`; a secret).
Claude scores an application only when a director presses "Run with AI". At Submit it makes one short check for AI-written answers, to alert the candidate once; the directors can switch that off on /apply/review.
Google sign-in needs the redirect addresses `https://new.madrasterrace.in/apply/callback` and `https://www.madrasterrace.com/apply/callback`.
This repository is public: questions, scoring guides and applications live only in the database.

## Call requests
"Call me to discuss" on the page for customers (/your-project) is taken by `call/`: name, phone number and an optional note, without sign-in. A request is saved in the database, then announced in Google Chat (`GOOGLE_CHAT_WEBHOOK_URL`); if Chat is down it is tried again every 10 minutes. The directors' list is at /call/requests. State: /call/status.
A hidden box, a minimum time and limits per connection, number and day keep programs out. The form works only on a site that has the page (`page_customer` in `build.py`). Articles show a button to it once they have been read; the browser works that out and sends nothing. The privacy page describes what is kept: change both together.

## Edit page
`edit/` is the directors' page at https://new.madrasterrace.in/edit: tap a text, change it, Save. It uses the sign-in and the database of the application form.
- Saving shows on staging at once. To put it on the live site, a director opens https://www.madrasterrace.com/edit ("Copy to the live website" on the edit page). It fetches the wording and the question bank from staging, lists every difference, and copies only what is ticked. See `edit/copy.js`.
- **Staging and live have separate databases**, so applications on the live site never mix with trial ones. Applications are never copied. Both services must have the same `GOOGLE_CLIENT_SECRET`: the two sites use it to recognise each other.
- New draft questions stay on staging. A question copied once is remembered (`questions.origin`), so a later rewording changes it instead of adding another.
- Edits live in the database (`site.texts`), beside the original wording. `server.js` puts them into the page before sending it, so search engines read them. Without the database, or without an edit, a page is sent exactly as `build.py` made it.
- **Before changing a text in `build.py`, `content/` or `apply/wording.js`, look at https://new.madrasterrace.in/edit/changes.json.** It lists every edited text, except the words of private messages (`status.*`, `alert.*`): those are marked `private`, are readable only by a signed-in director on /edit, and must never be copied into this public repository. An edit is tied to the original text: if you change that text in the code, the edit stops showing (it is listed on /edit under "Edits that no longer show"). So copy the edited wording into the code when you change that part.
- The forms' wording is in `apply/wording.js`; the interview questions are in the question bank.
- Not editable there: the menu, the footer, photos, and the titles and descriptions shown in Google (except an article's own title and first lines, which follow the article).
