// The edited wording. Every edit is kept beside the original: "draft" is what staging shows, "live" what the live site
// shows. The two sites have separate databases: edit/copy.js carries the wording across. No row, or no database, means the original wording from the code. '' means the text was removed.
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
  const first = !pool; pool = p; await load();
  // A second copy of the service may be running while a new version starts, so look for changes made there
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
  // On the live site: one text copied from staging. value null puts the original wording back
  async put(c, { page, key, orig, value }, by) {
    if (value == null) return c.query('DELETE FROM site.texts WHERE page=$1 AND key=$2', [page, key]);
    await c.query('INSERT INTO site.texts (page,key,orig,draft,live,draft_by,draft_at,live_by,live_at) VALUES ($1,$2,$3,$4,$4,$5,now(),$5,now()) ON CONFLICT (page,key) DO UPDATE SET orig=$3, draft=$4, live=$4, draft_by=$5, draft_at=now(), live_by=$5, live_at=now()', [page, key, orig, value, by]);
  },
  // On staging: what the live site says it shows now
  async setLive(list) {
    const json = JSON.stringify(list.map(x => ({ page: String(x.page), key: String(x.key), orig: String(x.orig), value: String(x.value) })));
    await pool.query(`WITH l AS (SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(page text, key text, orig text, value text)),
      gone AS (UPDATE site.texts t SET live=NULL WHERE live IS NOT NULL AND NOT EXISTS (SELECT 1 FROM l WHERE l.page=t.page AND l.key=t.key))
      INSERT INTO site.texts AS t (page,key,orig,live,live_at) SELECT page,key,orig,value,now() FROM l ON CONFLICT (page,key) DO UPDATE SET live=excluded.live, live_at=now() WHERE t.live IS DISTINCT FROM excluded.live`, [json]);
    await pool.query('DELETE FROM site.texts WHERE draft IS NULL AND live IS NULL');
    await load();
  },
};
