// A Google Chat message to the directors when an application comes in. The webhook address is a secret: anyone who has
// it can post, so it is read only from the service variable and never logged or sent to a page.
const URL_ = (process.env.GOOGLE_CHAT_WEBHOOK_URL || '').trim();
const ok = /^https:\/\/chat\.googleapis\.com\/v1\/spaces\/[^/]+\/messages\?\S+$/.test(URL_) || /^http:\/\/localhost:\d+\//.test(URL_);
let last = '';
const state = () => !URL_ ? 'not set' : !ok ? 'the address is not a Google Chat webhook' : last || 'ready';
// Names and notes are typed by visitors: no links, mentions or formatting, and one line
const safe = (s, n = 80) => String(s || '').replace(/[<>*_~`|@\u0000-\u001f\u2028\u2029]/g, ' ').replace(/https?:\/\/\S*/gi, '').replace(/\s+/g, ' ').trim().slice(0, n);

async function send(text) {
  if (!ok) return false;
  for (const wait of [0, 5000, 30000]) {
    if (wait) await new Promise(r => setTimeout(r, wait).unref());
    try {
      const r = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8' }, body: JSON.stringify({ text }), signal: AbortSignal.timeout(10000), redirect: 'error' });
      last = r.ok ? 'working' : 'refused by Google Chat (' + r.status + ')';
      if (r.ok) return true;
      console.error('apply: chat message refused', r.status);
      if (r.status !== 429 && r.status < 500) return false;
    } catch (e) { last = 'Google Chat did not answer'; console.error('apply: chat message not sent,', e.name); return false; } // it may have arrived, so no second try
  }
  return false;
}
const applied = ({ test, role, name, ref, link }) => send(`${test ? 'TEST (staging): new' : 'New'} ${role} application: ${safe(name)}, ${ref}\n<${link}|Open the application>`);
module.exports = { state, send, safe, applied };
