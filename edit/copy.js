// Copies the question bank and the edited wording from staging to the live site. The two have separate databases, so that
// candidates' applications stay out of the one used for testing.
// A director opens /edit on the LIVE site. It fetches what staging has, shows every difference, and changes only what the
// director ticks. Applications are never read, sent or changed here. Nothing goes from live to staging except the edited
// wording live shows now, so that staging can list what is not on live yet.
const crypto = require('crypto');
const texts = require('./texts');
const wording = require('../apply/wording');
const { clean, textOf } = require('./html');

const LIVE_URL = process.env.LIVE_SITE_URL || 'https://www.madrasterrace.com', STAGING_URL = process.env.STAGING_SITE_URL || 'https://new.madrasterrace.in';
// Both services hold the same Google client secret, so each can prove to the other who it is without another key to set up
const KEY = process.env.GOOGLE_CLIENT_SECRET ? Buffer.from(crypto.hkdfSync('sha256', process.env.GOOGLE_CLIENT_SECRET, '', 'madras-terrace copy between sites', 32)) : null;
const mac = (side, t) => crypto.createHmac('sha256', KEY).update(side + ':' + t).digest('hex');
const MINUTES = 5 * 60000;
function signed(side, header) {
  const m = /^Copy (\d{13})\.([0-9a-f]{64})$/.exec(header || '');
  return !!KEY && !!m && Math.abs(Date.now() - Number(m[1])) < MINUTES && crypto.timingSafeEqual(Buffer.from(m[2]), Buffer.from(mac(side, m[1])));
}
async function ask(side) {
  const t = String(Date.now());
  const r = await fetch((side === 'live' ? LIVE_URL : STAGING_URL) + '/edit/copy/' + side, { headers: { Authorization: `Copy ${t}.${mac(side, t)}` }, redirect: 'manual', signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('answered ' + r.status);
  return r.json();
}
const hash = x => crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 24);
const FIELDS = 'roles, topic, role_topics AS "roleTopics", text, guide, status';
const sorted = o => Object.fromEntries(Object.entries(o || {}).sort());
const shape = x => ({ roles: [...x.roles].sort(), topic: x.topic, roleTopics: sorted(x.roleTopics), text: x.text, guide: x.guide, status: x.status });

module.exports = ({ bank, pages, nameOf }) => {
  const blocks = (env, page) => { try { return page === 'form' ? wording.list() : pages[env].blocks(page); } catch (e) { return []; } };
  const block = (env, x) => blocks(env, x.page).find(b => b.key === x.key);

  // ---------------------------------------------------------------- what each site tells the other
  async function give(side) {
    await texts.load();
    if (side === 'live') return { texts: texts.rows().filter(x => x.live != null).map(x => ({ page: x.page, key: x.key, orig: x.orig, value: x.live })) };
    const rows = texts.rows().filter(x => x.draft != null && block('staging', x));
    return {
      id: texts.id(),
      questions: (await bank.q(`SELECT id, ${FIELDS} FROM careers.questions ORDER BY id`)).rows,
      texts: rows.map(x => ({ page: x.page, key: x.key, value: x.draft })),
      // Where staging still has the text but no edit, a director put the original wording back
      keys: Object.fromEntries(['form', ...pages.staging.all()].map(p => [p, blocks('staging', p).map(b => b.key)])),
    };
  }
  // On staging: note what live shows, for the list of changes that are not there yet
  async function look() {
    try { await texts.setLive((await ask('live')).texts); return true; } catch (e) { console.error('edit: asking the live site,', e.message); return false; }
  }

  // ---------------------------------------------------------------- on live: the differences
  async function plan() {
    let from;
    try { from = await ask('staging'); } catch (e) {
      console.error('edit: asking staging,', e.message);
      throw Object.assign(new Error('Staging did not answer just now, so nothing was compared or changed. Please try again in a minute.'), { code: 503, expose: true });
    }
    await texts.load();
    const mine = (await bank.q(`SELECT id, origin, ${FIELDS} FROM careers.questions ORDER BY id`)).rows, taken = new Set(), items = [], skipped = [];
    const origin = x => from.id + ':' + x.id, pairs = new Map();
    for (const x of from.questions) { const m = mine.find(y => y.origin === origin(x)); if (m) { pairs.set(x.id, m); taken.add(m.id); } }
    for (const x of from.questions) if (!pairs.has(x.id)) {
      const m = mine.find(y => !taken.has(y.id) && y.text === x.text); if (!m) continue;
      pairs.set(x.id, m); taken.add(m.id);
      await bank.q('UPDATE careers.questions SET origin=$2 WHERE id=$1', [m.id, origin(x)]); // remember the pair, so that a later rewording is a change and not a new question
    }
    for (const x of from.questions) {
      const m = pairs.get(x.id), next = shape(x), now = m ? shape(m) : null;
      if (!m && x.status !== 'approved') continue; // drafts stay on staging
      if (now && JSON.stringify(now) === JSON.stringify(next)) continue;
      try { bank.clean(next); } catch (e) { skipped.push(x.text); continue; } // a role or topic this version of the site does not have
      items.push({ id: 'q' + x.id, kind: 'question', now, next, hash: hash([now, next]), row: m && m.id, origin: origin(x) });
    }
    const want = from.texts.map(x => ({ ...x }));
    for (const x of texts.rows()) if (x.live != null && !want.some(y => y.page === x.page && y.key === x.key) && ((from.keys || {})[x.page] || []).includes(x.key)) want.push({ page: x.page, key: x.key, value: null });
    for (const x of want) {
      const b = block('live', x), had = texts.get('live', x.page);
      if (!b) { skipped.push(nameOf(x.page) + ': ' + textOf(x.value || '')); continue; }
      const value = x.value == null ? null : clean(x.value, { plain: b.plain }), old = had.has(x.key) ? had.get(x.key) : null;
      if (value === old) continue;
      if (value != null && ((!textOf(value) && b.keep) || (b.tokens || []).some(t => !value.includes(t)))) { skipped.push(nameOf(x.page) + ': ' + textOf(value)); continue; }
      const orig = b.plain ? clean(b.orig, { plain: true }) : b.orig;
      items.push({ id: 't' + x.page + '#' + x.key, kind: 'text', name: nameOf(x.page), before: old != null ? old : orig, after: value != null ? value : orig, hash: hash([old, value, b.orig]), page: x.page, key: x.key, orig: b.orig, value });
    }
    return { items, skipped };
  }
  const show = p => ({ skipped: p.skipped, items: p.items.map(({ row, origin, orig, value, page, key, ...x }) => x) });

  // Only what the director saw and ticked: anything that changed since then stops the whole copy
  async function take(list, by) {
    const p = await plan(), chosen = list.map(x => p.items.find(y => y.id === x.id && y.hash === x.hash));
    if (!chosen.length || chosen.includes(undefined)) throw Object.assign(new Error('Something changed since you opened this page, so nothing was copied. Please look at the new list and copy again.'), { code: 409, expose: true });
    await bank.transaction(async c => {
      for (const x of chosen.filter(x => x.kind === 'question')) {
        const v = [...bank.clean(x.next), x.next.status, by];
        if (x.row) await c.query('UPDATE careers.questions SET ai_answers=CASE WHEN text=$4 THEN ai_answers END, roles=$2, topic=$3, text=$4, guide=$5, role_topics=$6, status=$7, updated_by=$8, updated_at=now() WHERE id=$1', [x.row, ...v]);
        else await c.query('INSERT INTO careers.questions (roles,topic,text,guide,role_topics,status,updated_by,origin) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (origin) DO NOTHING', [...v, x.origin]);
      }
      for (const x of chosen.filter(x => x.kind === 'text')) await texts.put(c, x, by);
    });
    await texts.load();
    return { copied: chosen.length, open: await bank.refresh() };
  }
  return { signed, give, look, plan: async () => show(await plan()), take, LIVE_URL, STAGING_URL };
};
