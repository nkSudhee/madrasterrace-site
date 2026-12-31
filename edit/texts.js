// The edited wording. Every edit is kept beside the original: "draft" is what staging shows, "live" what the live site
// shows. No row, or no database, means the original wording from the code. '' means the text was removed.
const crypto = require('crypto');
const SCHEMA = `
CREATE SCHEMA IF NOT EXISTS site;
CREATE TABLE IF NOT EXISTS site.settings (key text PRIMARY KEY, value text NOT NULL);
CREATE TABLE IF NOT EXISTS site.texts (
  page text NOT NULL, key text NOT NULL, orig text NOT NULL, draft text, live text,
  draft_by text, draft_at timestamptz, live_by text, live_at timestamptz, PRIMARY KEY (page, key));
`;
let pool = null, id = '', rows = [], mark = '', version = 0, maps = {};

async function load() {
  const got = (await pool.query('SELECT * FROM site.texts ORDER BY draft_at DESC NULLS LAST')).rows, m = JSON.stringify(got);
  if (m === mark) return;
  mark = m; rows = got; version++; maps = { staging: new Map(), live: new Map() };
  for (const r of rows) for (const [env, v] of [['staging', r.draft], ['live', r.live]]) if (v != null) {
    if (!maps[env].has(r.page)) maps[env].set(r.page, new Map());
    maps[env].get(r.page).set(r.key, v);
  }
}
async function start(p) {
  await p.query(SCHEMA);
  await p.query("INSERT INTO site.settings VALUES ('id',$1) ON CONFLICT DO NOTHING", [crypto.randomUUID()]);
  id = (await p.query("SELECT value FROM site.settings WHERE key='id'")).rows[0].value;
  // One typing slip, 31 Dec 2026. Can be removed once it has run on staging.
  await p.query("UPDATE site.texts SET draft=replace(draft,'too!.','too!') WHERE page='form' AND key='intro.delete' AND draft LIKE '%too!.'");
  const first = !pool; pool = p; await load();
  // The live site is a separate service on the same database, so look for newly published wording
  if (first) setInterval(() => load().catch(e => console.error('edit: reading texts', e.message)), 20000).unref();
}
const EMPTY = new Map();
module.exports = {
  start, load,
  ready: () => !!pool,
  id: () => id,
  version: () => version,
  rows: () => rows,
  get: (env, page) => (maps[env] && maps[env].get(page)) || EMPTY,
  // was: the draft the director was looking at, so that two people cannot silently overwrite each other
  async save({ page, key, orig, value, was, by }) {
    await pool.query('INSERT INTO site.texts (page,key,orig) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [page, key, orig]);
    const r = await pool.query('UPDATE site.texts SET draft=$3, orig=$4, draft_by=$5, draft_at=now() WHERE page=$1 AND key=$2 AND draft IS NOT DISTINCT FROM $6', [page, key, value, orig, by, was]);
    await pool.query('DELETE FROM site.texts WHERE draft IS NULL AND live IS NULL');
    await load();
    return r.rowCount > 0;
  },
  async publish(list, by) {
    for (const x of list) await pool.query('UPDATE site.texts SET live=draft, live_by=$4, live_at=now() WHERE page=$1 AND key=$2 AND draft IS NOT DISTINCT FROM $3', [x.page, x.key, x.draft, by]);
    await pool.query('DELETE FROM site.texts WHERE draft IS NULL AND live IS NULL');
    await load();
  },
};
