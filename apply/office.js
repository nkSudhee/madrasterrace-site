// Tells the office system that an application came in. One way: the key only lets us add an alert there.
// Role and reference number only, never the candidate's name: more people than the directors can see that system.
// OFFICE_ALERT_URL is a secret, https://<office system>/api/website/alerts?key=<key>: read only from the service
// variable, never logged or sent to a page. The key travels in a header, so it stays out of the other side's logs.
let to = null, key = '';
const raw = (process.env.OFFICE_ALERT_URL || '').trim();
try {
  const u = new URL(raw);
  key = u.searchParams.get('key') || ''; u.search = '';
  if (key.length >= 24 && u.pathname === '/api/website/alerts' && (u.protocol === 'https:' || u.hostname === 'localhost')) to = u.href;
} catch (e) { /* not an address */ }
let last = '';
const state = () => !raw ? 'not set' : !to ? 'the address is not complete' : last || 'ready';

async function send(alert, waits = [0, 5000, 30000, 120000]) {
  if (!to) return false;
  // The same alert sent twice counts once there, so trying again is safe
  for (const wait of waits) {
    if (wait) await new Promise(r => setTimeout(r, wait).unref());
    try {
      const r = await fetch(to, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, body: JSON.stringify(alert), signal: AbortSignal.timeout(10000), redirect: 'error' });
      last = r.ok ? 'working' : r.status === 401 ? 'the key is wrong' : r.status === 503 ? 'the key is not set there' : 'refused there (' + r.status + ')';
      if (r.ok) return true;
      console.error('apply: office alert refused', r.status);
      if (r.status < 500 || r.status === 503) return false;
    } catch (e) { last = 'it did not answer'; console.error('apply: office alert not sent,', e.name); }
  }
  return false;
}
const applied = ({ test, role, ref, link }, waits) => send({ kind: 'application', test: !!test, role, ref, link }, waits);
module.exports = { state, applied };
