// Cleans what a director types, so that an edit can only ever be words, bold, italic, links and line breaks.
const { parseFragment } = require('parse5');

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const attr = s => esc(s).replace(/"/g, '&quot;');
const DROP = new Set(['script', 'style', 'iframe', 'object', 'svg', 'math', 'template', 'noscript', 'textarea', 'title', 'head', 'select']);
const OWN = /^https?:\/\/(?:(?:www|new|m)\.)?(?:madrasterrace\.com|madrasterrace\.in)(?=[/?#]|$)/i;

// A link address we accept, or null. Full addresses of our own pages become short ones, so staging never leaks into live.
function address(h) {
  h = String(h || '').trim();
  if (/^https?:\/\/(?:www|new)\.madrasterrace\.(?:com|in)(?=[/?#]|$)/i.test(h) || /^https?:\/\/madrasterrace\.com(?=[/?#]|$)/i.test(h)) h = h.replace(OWN, '') || '/';
  return /^(https?:\/\/[^\s"<>]+|mailto:[^\s"<>]+|tel:[+\d][\d\s-]*|\/(?!\/)[^\s"<>]*)$/i.test(h) ? h : null;
}
const textOf = html => { const go = n => n.nodeName === '#text' ? n.value : n.tagName === 'br' ? ' ' : (n.childNodes || []).map(go).join(''); return go(parseFragment(html)).replace(/\s+/g, ' ').trim(); };

function clean(html, { plain = false } = {}) {
  const walk = (n, on) => (n.childNodes || []).map(c => {
    if (c.nodeName === '#text') return esc(c.value.replace(/[\u0000\u200b\ufeff]/g, '').replace(/\s+/g, ' '));
    const t = c.tagName;
    if (!t || DROP.has(t)) return '';
    if (t === 'br') return '<br>';
    if (t === 'div' || t === 'p' || t === 'li') return '<br>' + walk(c, on).replace(/^<br>$/, '');
    const tag = { b: 'strong', strong: 'strong', i: 'em', em: 'em' }[t];
    if (tag) { const x = walk(c, { ...on, [tag]: 1 }); return on[tag] || !x.trim() ? x : `<${tag}>${x}</${tag}>`; }
    if (t === 'a') {
      const x = walk(c, { ...on, a: 1 }), text = textOf(x);
      let h = address((c.attrs.find(a => a.name === 'href') || {}).value);
      if (!h || on.a || !text) return x;
      // A phone number or email address that is itself the link: keep the link the same as what is written
      if (/^tel:/i.test(h) && /^[+\d][\d\s()-]{8,}$/.test(text)) h = 'tel:' + (/^\+/.test(text) ? '+' : '') + text.replace(/\D/g, '');
      if (/^mailto:/i.test(h) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) h = 'mailto:' + text;
      const more = (c.attrs.find(a => a.name === 'class') || {}).value === 'more' ? ' class="more"' : '';
      return `<a${more} href="${attr(h)}"${/^http/i.test(h) ? ' rel="noopener"' : ''}>${x}</a>`;
    }
    return walk(c, on);
  }).join('');
  let s = walk(parseFragment(String(html)), {});
  // Typed symbols: **bold**, *italic*, [words](address)
  s = s.replace(/\[([^\]<]+)\]\(([^\s)<"]+)\)/g, (m, w, h) => { const a = address(h.replace(/&amp;/g, '&')); return a ? `<a href="${attr(a)}"${/^http/i.test(a) ? ' rel="noopener"' : ''}>${w}</a>` : m; })
    .replace(/\*\*(?!\s)([^*<]+?)(?<!\s)\*\*/g, '<strong>$1</strong>').replace(/(?<![\w*])\*(?!\s)([^*<]+?)(?<!\s)\*(?![\w*])/g, '<em>$1</em>');
  if (plain) return esc(textOf(s));
  return s.replace(/<\/(strong|em)>(\s*)<\1>/g, '$2').replace(/\s*<br>\s*/g, '<br>').replace(/(<br>){3,}/g, '<br><br>').replace(/^(<br>|\s)+|(<br>|\s)+$/g, '').replace(/ {2,}/g, ' ');
}
module.exports = { clean, textOf, address, esc, attr };
