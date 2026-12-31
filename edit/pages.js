// Finds the texts in a built page and puts the edited wording in their place, on the server, so that Google reads it too.
// Everything outside those texts is passed through exactly as build.py made it.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { parse } = require('parse5');
const { esc, attr, textOf } = require('./html');
const texts = require('./texts');

const BLOCK = new Set(['h1', 'h2', 'h3', 'h4', 'p', 'li', 'figcaption', 'td', 'th']), INLINE = new Set(['strong', 'b', 'em', 'i', 'a', 'br']);
const SKIP = new Set(['sr', 'byline', 'meta', 'chips', 'cats', 'related', 'post-card', 'gform', 'ap']);
const get = (n, a) => ((n.attrs || []).find(x => x.name === a) || {}).value;
const classes = n => (get(n, 'class') || '').split(/\s+/);
const text = n => n.nodeName === '#text' ? n.value : n.tagName === 'br' ? ' ' : (n.childNodes || []).map(text).join('');
const squash = s => s.replace(/\s+/g, ' ').trim();
const slugOf = h => { const m = /^\/post\/([^/?#]+)$/.exec(h || ''); return m && m[1]; };
const find = (n, ok, out = []) => { for (const c of n.childNodes || []) { if (ok(c)) out.push(c); find(c, ok, out); } return out; };
const onlyInline = n => (n.childNodes || []).every(c => c.nodeName === '#text' || (INLINE.has(c.tagName) && onlyInline(c)));
const cut = (t, n) => t.length <= n ? t : t.slice(0, n).replace(/\s+\S*$/, '') + '...'; // same as excerpt() in build.py

const models = new Map();
function model(file) {
  if (models.has(file)) return models.get(file);
  const html = fs.readFileSync(file, 'utf8'), doc = parse(html, { sourceCodeLocationInfo: true });
  const main = find(doc, n => n.tagName === 'main')[0], head = find(doc, n => n.tagName === 'head')[0];
  const blocks = [], borrowed = [], seen = {};
  const inside = n => ({ start: n.sourceCodeLocation.startTag.endOffset, end: n.sourceCodeLocation.endTag.startOffset, tagEnd: n.sourceCodeLocation.startTag.startOffset + 1 + n.tagName.length });
  (function walk(n) {
    for (const c of n.childNodes || []) {
      if (!c.tagName) continue;
      // Article titles and first lines repeated on other pages: they follow the article
      if (classes(c).includes('post-card')) {
        const a = find(c, x => x.tagName === 'a')[0], ex = find(c, x => classes(x).includes('ex'))[0], slug = a && slugOf(get(a, 'href'));
        if (slug) { borrowed.push({ slug, what: 'title', ...inside(a) }); if (ex) borrowed.push({ slug, what: 'excerpt', ...inside(ex) }); }
      }
      if (classes(c).includes('related')) for (const a of find(c, x => x.tagName === 'a')) if (slugOf(get(a, 'href'))) borrowed.push({ slug: slugOf(get(a, 'href')), what: 'title', ...inside(a) });
      if (classes(c).some(x => SKIP.has(x)) || get(c, 'aria-hidden') || ['nav', 'aside', 'iframe', 'script'].includes(c.tagName)) continue;
      if (!BLOCK.has(c.tagName) || !onlyInline(c) || !squash(text(c)) || !c.sourceCodeLocation.endTag) { walk(c); continue; }
      const kids = c.childNodes.filter(x => x.nodeName !== '#text' || x.value.trim()), wrapped = kids.length === 1 && kids[0].tagName === 'a' && !/^(mailto|tel):/.test(get(kids[0], 'href')) ? kids[0] : null;
      const at = inside(wrapped || c), inner = html.slice(at.start, at.end).trim(), h = c.tagName + '-' + crypto.createHash('sha1').update(inner).digest('hex').slice(0, 12);
      seen[h] = (seen[h] || 0) + 1;
      blocks.push({ key: seen[h] > 1 ? h + '-' + seen[h] : h, tag: c.tagName, orig: inner, ...at, outer: [c.sourceCodeLocation.startOffset, c.sourceCodeLocation.endOffset],
        cap: classes(c).includes('cap'), plain: !!wrapped || (c.tagName === 'h1' && file.includes(path.sep + 'post' + path.sep)), keep: !!wrapped || c.tagName === 'h1',
        para: !wrapped && (c.tagName === 'p' || c.tagName === 'li') && html.slice(c.sourceCodeLocation.startTag.startOffset, c.sourceCodeLocation.startTag.endOffset) });
    }
  })(main);
  const m = { html, doc, head, blocks, borrowed, h1: blocks.find(b => b.tag === 'h1') };
  const d = find(head, n => n.tagName === 'meta' && get(n, 'name') === 'description')[0];
  m.desc = d ? get(d, 'content') : ''; m.title = squash(text(find(head, n => n.tagName === 'title')[0]));
  models.set(file, m); return m;
}

function site(root) {
  const fileOf = p => path.join(root, p, 'index.html');
  const exists = p => !/\.\.|\\|\0/.test(p) && fs.existsSync(fileOf(p));
  // An article's title and opening lines as they are now, or null where they are unchanged
  function article(env, slug) {
    const page = '/post/' + slug, now = texts.get(env, page);
    if (!now.size || !exists(page)) return {};
    const m = model(fileOf(page)), out = {};
    if (m.h1 && now.has(m.h1.key)) out.title = textOf(now.get(m.h1.key));
    const lead = squash(m.desc).replace(/\.\.\.$/, ''), i = lead ? m.blocks.findIndex(b => b.tag === 'p' && textOf(b.orig).startsWith(lead)) : -1;
    if (i >= 0 && now.has(m.blocks[i].key)) {
      const val = b => textOf((now.has(b.key) ? now.get(b.key) : b.orig).split('<br><br>')[0]);
      const b = m.blocks.slice(i).find(b => b.tag === 'p' && !b.cap && val(b));
      if (b) out.excerpt = val(b);
    }
    return out;
  }
  const cache = new Map(); let cached = -1;
  // The page with its edited wording, or null when nothing on it has changed
  function render(env, page, edit) {
    const file = fileOf(page), id = env + page;
    if (!edit) {
      if (!texts.rows().length) return null;
      if (cached !== texts.version()) { cache.clear(); cached = texts.version(); }
      if (cache.has(id)) return cache.get(id);
    }
    const m = model(file), now = texts.get(env, page), put = [];
    for (const b of m.blocks) {
      const v = now.get(b.key);
      if (edit) put.push([b.tagEnd, b.tagEnd, ` data-k="${b.key}"`]);
      if (v == null) continue;
      if (!edit && v === '' && !['td', 'th'].includes(b.tag)) put.push([...b.outer, '']);
      else if (!edit && b.para) put.push([b.start, b.end, v.split('<br><br>').join(`</${b.tag}>\n${b.para}`)]);
      else put.push([b.start, b.end, v]);
    }
    for (const x of m.borrowed) {
      const a = article(env, x.slug);
      if (edit) put.push([x.tagEnd, x.tagEnd, ` data-from="/post/${attr(x.slug)}"`]);
      if (a[x.what] != null) put.push([x.start, x.end, esc(x.what === 'title' ? a.title : cut(a.excerpt, 170))]);
    }
    const slug = slugOf(page), a = slug ? article(env, slug) : {};
    if (a.title != null || a.excerpt != null) {
      const old = squash(text(m.doc && find(m.doc, n => n.tagName === 'h1')[0])), title = a.title != null && m.title === old + ' | Madras Terrace' ? a.title + ' | Madras Terrace' : null, desc = a.excerpt != null ? cut(a.excerpt, 155) : null;
      for (const n of find(m.head, n => ['title', 'meta', 'script'].includes(n.tagName))) {
        const L = n.sourceCodeLocation, name = get(n, 'name') || get(n, 'property');
        if (n.tagName === 'title' && title) put.push([L.startTag.endOffset, L.endTag.startOffset, esc(title)]);
        const v = name === 'og:title' ? title : name === 'description' || name === 'og:description' ? desc : null;
        if (v) put.push([L.startOffset, L.endOffset, `<meta ${get(n, 'name') ? 'name' : 'property'}="${name}" content="${attr(v)}">`]);
        if (get(n, 'type') === 'application/ld+json') {
          const j = JSON.parse(text(n)); if (a.title != null) j.headline = a.title; if (desc) j.description = desc;
          put.push([L.startTag.endOffset, L.endTag.startOffset, JSON.stringify(j).replace(/</g, '\\u003c')]);
        }
      }
    }
    let out = null;
    if (put.length) { out = ''; let pos = 0; for (const [s, e, r] of put.sort((x, y) => x[0] - y[0] || x[1] - y[1])) { out += m.html.slice(pos, s) + r; pos = e; } out += m.html.slice(pos); }
    if (!edit) cache.set(id, out);
    return out === null && edit ? m.html : out;
  }
  return { exists, render, blocks: page => model(fileOf(page)).blocks, name: page => { const m = model(fileOf(page)); return m.h1 ? textOf(m.h1.orig) : m.title.split(' | ')[0]; }, slugs: () => fs.readdirSync(path.join(root, 'post')), root };
}
module.exports = { site };
